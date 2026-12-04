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

/// Chromium's `--proxy-server` and `--proxy-bypass-list` for the Linux CEF build, from the HTTP(S)_PROXY, ALL_PROXY
/// and NO_PROXY variables (`var` looks one up): empty when none is set. reqwest reads the variables itself, but on a
/// GNOME-type desktop Chromium takes the desktop's proxy settings instead, so the window couldn't reach
/// quiverlauncher.com through a proxy set only in the variables (issue 637). Given here, the variables win for the
/// window as they do for the downloads. An address Chromium can't use (a user and password in it, an unknown scheme)
/// is left out, which leaves Chromium to its own settings.
#[cfg_attr(not(all(feature = "cef", target_os = "linux")), allow(dead_code))]
pub fn chromium_proxy_args(var: impl Fn(&str) -> Option<String>) -> Vec<(&'static str, String)> {
    let first = |names: &[&str]| names.iter().find_map(|n| var(n).map(|v| v.trim().to_string()).filter(|v| !v.is_empty()));
    let all = first(&["ALL_PROXY", "all_proxy"]);
    let http = first(&["HTTP_PROXY", "http_proxy"]).or_else(|| all.clone()).and_then(|v| chromium_proxy(&v));
    let https = first(&["HTTPS_PROXY", "https_proxy"]).or(all).and_then(|v| chromium_proxy(&v));
    let no_proxy = first(&["NO_PROXY", "no_proxy"]).unwrap_or_default();
    if no_proxy == "*" {
        return Vec::new();
    }
    let server = match (http, https) {
        (None, None) => return Vec::new(),
        (Some(a), Some(b)) if a == b => a,
        (http, https) => [http.map(|v| format!("http={v}")), https.map(|v| format!("https={v}"))].into_iter().flatten().collect::<Vec<_>>().join(";"),
    };
    let mut args = vec![("--proxy-server", server)];
    let bypass = no_proxy
        .split(',')
        .map(str::trim)
        .filter(|e| !e.is_empty())
        .flat_map(|e| match e.strip_prefix("*.").or_else(|| e.strip_prefix('.')) {
            // ".example.com" and "*.example.com" cover the subdomains, as curl and reqwest read them; Chromium wants "*.".
            Some(domain) => vec![format!("*.{domain}"), domain.to_string()],
            // A bare name covers its subdomains too there, but only itself in Chromium. Addresses and ranges stay as they are.
            None if e.parse::<std::net::IpAddr>().is_err() && !e.contains('/') && !e.contains(':') => vec![e.to_string(), format!("*.{e}")],
            None => vec![e.to_string()],
        })
        .collect::<Vec<_>>();
    if !bypass.is_empty() {
        args.push(("--proxy-bypass-list", bypass.join(",")));
    }
    args
}

/// A proxy variable's address as Chromium writes one ("http://host:port", "socks5://host:port"), or None when it
/// can't use it.
fn chromium_proxy(value: &str) -> Option<String> {
    let (scheme, rest) = value.split_once("://").unwrap_or(("http", value));
    let scheme = match scheme.to_ascii_lowercase().as_str() {
        "http" => "http",
        "https" => "https",
        "socks5" | "socks5h" | "socks" => "socks5",
        "socks4" | "socks4a" => "socks4",
        _ => return None,
    };
    let host = rest.split('/').next().unwrap_or_default();
    // Chromium takes no user and password from the address: it would ask for them and get nothing.
    if host.is_empty() || host.contains('@') {
        return None;
    }
    Some(format!("{scheme}://{host}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let pairs: Vec<(String, String)> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |name| pairs.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone())
    }

    #[test]
    fn chromium_proxy_from_variables() {
        assert!(chromium_proxy_args(vars(&[])).is_empty());
        // Issue 637: all four set to one local proxy.
        let same = "http://127.0.0.1:2080";
        let set = [("http_proxy", same), ("https_proxy", same), ("HTTP_PROXY", same), ("HTTPS_PROXY", same)];
        assert_eq!(chromium_proxy_args(vars(&set)), vec![("--proxy-server", "http://127.0.0.1:2080".to_string())]);
        assert_eq!(chromium_proxy_args(vars(&[("https_proxy", "127.0.0.1:2080/")])), vec![("--proxy-server", "https=http://127.0.0.1:2080".to_string())]);
        assert_eq!(
            chromium_proxy_args(vars(&[("http_proxy", "http://h:1"), ("ALL_PROXY", "socks5h://s:2")])),
            vec![("--proxy-server", "http=http://h:1;https=socks5://s:2".to_string())]
        );
        assert!(chromium_proxy_args(vars(&[("https_proxy", "http://me:secret@h:1")])).is_empty());
        assert!(chromium_proxy_args(vars(&[("https_proxy", "ftp://h:1")])).is_empty());
        assert!(chromium_proxy_args(vars(&[("https_proxy", "http://h:1"), ("no_proxy", "*")])).is_empty());
    }

    #[test]
    fn chromium_bypass_list() {
        let args = chromium_proxy_args(vars(&[("https_proxy", "http://h:1"), ("NO_PROXY", "localhost, .lan,*.corp.example,10.0.0.0/8,::1,192.168.1.2")]));
        assert_eq!(args[1], ("--proxy-bypass-list", "localhost,*.localhost,*.lan,lan,*.corp.example,corp.example,10.0.0.0/8,::1,192.168.1.2".to_string()));
    }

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
