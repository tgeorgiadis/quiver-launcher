import type { ConvexReactClient } from "convex/react";

type SetAuth = ConvexReactClient["setAuth"];

/**
 * Makes a failed sign-in refresh read as signed out, for this run, instead of
 * stopping the account for good.
 *
 * Convex asks Convex Auth for a new token once the saved one has expired. When
 * the website's refresh fails (a server error, or no connection after its
 * retries), that request throws, and Convex doesn't catch it: it had already
 * stopped its connection to ask, so it never reconnects and never says whether
 * the player is signed in. The account then never loads, the top bar has
 * neither the player's name nor Sign in, and cloud saves ask them to sign in.
 *
 * With no token instead, Convex reports the player signed out and reconnects,
 * so Sign in works. The saved session is kept: the next start tries it again,
 * and signing in replaces it. `failed` hears why, for the log.
 *
 * Convex Auth still holds the expired token after such a failure, so it keeps
 * calling the player signed in, and a new sign-in doesn't hand Convex the new
 * token by itself. Call `afterSignIn` once a sign-in completes to do that.
 */
export function signedOutWhenRefreshFails(
  client: ConvexReactClient,
  failed: (error: unknown) => void,
): { client: ConvexReactClient; afterSignIn: () => void } {
  const setAuth: SetAuth = client.setAuth.bind(client);
  let last: Parameters<SetAuth> | undefined;
  let refreshFailed = false;
  client.setAuth = (fetchToken, ...rest) => {
    last = [fetchToken, ...rest];
    return setAuth(async (args) => {
      try {
        return await fetchToken(args);
      } catch (e) {
        refreshFailed = true;
        failed(e);
        return null;
      }
    }, ...rest);
  };
  const afterSignIn = () => {
    if (!refreshFailed || !last) return;
    refreshFailed = false;
    client.setAuth(...last);
  };
  return { client, afterSignIn };
}
