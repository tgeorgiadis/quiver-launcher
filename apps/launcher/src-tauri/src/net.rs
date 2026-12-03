//! The launcher's HTTP clients, which go through the proxy the player set for the system (Clash Verge and v2rayN set
//! Windows' one).
//!
//! reqwest reads the HTTP(S)_PROXY variables itself. On macOS its system-proxy feature reads the system's proxy too.
//! On Windows the proxy comes from WinHTTP (`WinHttpGetIEProxyConfigForCurrentUser`) rather than from that feature,
//! which reads Internet Settings out of the registry: those registry reads in the program are what antivirus
//! machine-learning scores count against it (beta.10's portable zip was quarantined by Defender, issue 577).
//! The variables, when set, still win, as they do with the feature.

/// A reqwest client builder with the system's proxy, when there is one.
pub fn client_builder() -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder();
    #[cfg(windows)]
    let builder = with_windows_proxy(builder);
    builder
}

#[cfg(windows)]
fn with_windows_proxy(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    // Set variables are left to reqwest, which reads them when no proxy is given.
    let set = |name: &str| std::env::var_os(name).is_some_and(|v| !v.is_empty());
    if ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"].iter().any(|n| set(n)) {
        return builder;
    }
    let Some((server, bypass)) = windows_proxy_setting() else { return builder };
    let Some((http, https)) = proxy_servers(&server) else { return builder };
    let no_proxy = reqwest::NoProxy::from_string(&bypass.map(|b| normalize_bypass(&b)).unwrap_or_default());
    let mut builder = builder;
    if let Ok(proxy) = reqwest::Proxy::http(&http) {
        builder = builder.proxy(proxy.no_proxy(no_proxy.clone()));
    }
    if let Ok(proxy) = reqwest::Proxy::https(&https) {
        builder = builder.proxy(proxy.no_proxy(no_proxy));
    }
    builder
}

/// The manual proxy set in Windows' settings for this user, and its bypass list: None when no proxy is set.
#[cfg(windows)]
fn windows_proxy_setting() -> Option<(String, Option<String>)> {
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::Networking::WinHttp::{WinHttpGetIEProxyConfigForCurrentUser, WINHTTP_CURRENT_USER_IE_PROXY_CONFIG};
    // SAFETY: WinHTTP fills the struct, and the strings it gives are ours to free with GlobalFree, once each.
    unsafe {
        let mut config: WINHTTP_CURRENT_USER_IE_PROXY_CONFIG = std::mem::zeroed();
        if WinHttpGetIEProxyConfigForCurrentUser(&mut config) == 0 {
            return None;
        }
        let take = |p: *mut u16| -> Option<String> {
            if p.is_null() {
                return None;
            }
            let len = (0..).take_while(|&i| *p.add(i) != 0).count();
            let text = String::from_utf16_lossy(std::slice::from_raw_parts(p, len));
            GlobalFree(p.cast());
            Some(text)
        };
        let server = take(config.lpszProxy);
        let bypass = take(config.lpszProxyBypass);
        let _ = take(config.lpszAutoConfigUrl);
        let server = server.filter(|s| !s.trim().is_empty())?;
        Some((server, bypass))
    }
}

/// The proxies for http and https URLs in a Windows proxy setting: "host:port" for both, or per scheme as
/// "http=host:port;https=host:port" (a scheme without its own entry uses the other's, and None when neither has one).
#[cfg_attr(not(windows), allow(dead_code))]
fn proxy_servers(setting: &str) -> Option<(String, String)> {
    let setting = setting.trim();
    if !setting.contains('=') {
        return Some((setting.to_string(), setting.to_string()));
    }
    let mut http = None;
    let mut https = None;
    for entry in setting.split(';') {
        let Some((scheme, server)) = entry.split_once('=') else { continue };
        let server = server.trim();
        if server.is_empty() {
            continue;
        }
        match scheme.trim().to_ascii_lowercase().as_str() {
            "http" => http = Some(server.to_string()),
            "https" => https = Some(server.to_string()),
            _ => {}
        }
    }
    match (http, https) {
        (None, None) => None,
        (Some(h), None) => Some((h.clone(), h)),
        (None, Some(s)) => Some((s.clone(), s)),
        (Some(h), Some(s)) => Some((h, s)),
    }
}

/// A Windows bypass list ("localhost;*.lan;192.168.*;<local>") as a NO_PROXY list, the way hyper-util read it: "*."
/// dropped and an IPv4 wildcard made a CIDR range.
#[cfg_attr(not(windows), allow(dead_code))]
fn normalize_bypass(value: &str) -> String {
    value
        .split(';')
        .map(|entry| {
            let entry = entry.trim();
            ipv4_wildcard_to_cidr(entry).unwrap_or_else(|| entry.to_string())
        })
        .collect::<Vec<_>>()
        .join(",")
        .replace("*.", "")
}

fn ipv4_wildcard_to_cidr(entry: &str) -> Option<String> {
    let parts: Vec<&str> = entry.split('.').collect();
    let fixed = parts.iter().position(|p| *p == "*")?;
    if fixed == 0 || fixed > 3 || parts.len() > 4 || parts[fixed..].iter().any(|p| *p != "*") {
        return None;
    }
    let mut octets = [0u8; 4];
    for (i, part) in parts[..fixed].iter().enumerate() {
        octets[i] = part.parse().ok()?;
    }
    Some(format!("{}.{}.{}.{}/{}", octets[0], octets[1], octets[2], octets[3], fixed * 8))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_server_for_both() {
        assert_eq!(proxy_servers("127.0.0.1:7890"), Some(("127.0.0.1:7890".into(), "127.0.0.1:7890".into())));
    }

    #[test]
    fn per_scheme_servers() {
        assert_eq!(
            proxy_servers("http=127.0.0.1:1080;https=127.0.0.1:1081;socks=127.0.0.1:1082"),
            Some(("127.0.0.1:1080".into(), "127.0.0.1:1081".into()))
        );
        assert_eq!(proxy_servers("https=h:1"), Some(("h:1".into(), "h:1".into())));
        assert_eq!(proxy_servers("socks=h:1"), None);
    }

    #[test]
    fn bypass_list() {
        assert_eq!(normalize_bypass("localhost;*.lan;192.168.*;10.*.*.*;<local>"), "localhost,lan,192.168.0.0/16,10.0.0.0/8,<local>");
    }

    /// WinHTTP gives the proxy that's set in Internet Settings (read here from the registry, which the program itself
    /// no longer does), or none when it's off.
    #[cfg(windows)]
    #[test]
    fn winhttp_matches_internet_settings() {
        let settings = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings")
            .unwrap();
        let enabled = settings.get_value::<u32, _>("ProxyEnable").unwrap_or(0) != 0;
        let server: Option<String> = settings.get_value("ProxyServer").ok().filter(|s: &String| !s.is_empty());
        let expected = if enabled { server } else { None };
        assert_eq!(windows_proxy_setting().map(|(server, _)| server), expected);
    }
}
