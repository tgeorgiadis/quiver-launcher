import { describe, expect, it, vi } from "vitest";
import type { ConvexReactClient } from "convex/react";
import { signedOutWhenRefreshFails } from "./auth-client";

type FetchToken = Parameters<ConvexReactClient["setAuth"]>[0];

/** A client that keeps the token fetcher Convex was handed, each time. */
function fakeClient() {
  const handed: { fetchToken?: FetchToken; rest?: unknown[]; calls: number } = { calls: 0 };
  const client = {
    setAuth(fetchToken: FetchToken, ...rest: unknown[]) {
      handed.fetchToken = fetchToken;
      handed.rest = rest;
      handed.calls++;
    },
  } as unknown as ConvexReactClient;
  return { client, handed };
}

describe("signedOutWhenRefreshFails", () => {
  it("gives Convex no token, not the error, when the refresh fails", async () => {
    const { client, handed } = fakeClient();
    const failed = vi.fn();
    const error = new Error("[Request ID: 1] Server Error");
    signedOutWhenRefreshFails(client, failed).client.setAuth(() => Promise.reject(error));
    await expect(handed.fetchToken!({ forceRefreshToken: true })).resolves.toBeNull();
    expect(failed).toHaveBeenCalledWith(error);
  });

  it("passes tokens, signed-out answers and the other arguments through", async () => {
    const { client, handed } = fakeClient();
    const failed = vi.fn();
    const onChange = () => {};
    let token: string | null = "jwt";
    signedOutWhenRefreshFails(client, failed).client.setAuth(async () => token, onChange);
    await expect(handed.fetchToken!({ forceRefreshToken: false })).resolves.toBe("jwt");
    token = null;
    await expect(handed.fetchToken!({ forceRefreshToken: true })).resolves.toBeNull();
    expect(handed.rest).toEqual([onChange]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("hands Convex the new token after a sign-in that follows a failed refresh", async () => {
    const { client, handed } = fakeClient();
    const onChange = () => {};
    let fails = true;
    const wrapped = signedOutWhenRefreshFails(client, () => {});
    wrapped.client.setAuth(async () => {
      if (fails) throw new Error("Server Error");
      return "new-jwt";
    }, onChange);
    await handed.fetchToken!({ forceRefreshToken: true });
    expect(handed.calls).toBe(1);

    // The player signs in: Convex is asked again, with the same fetcher and callbacks.
    fails = false;
    wrapped.afterSignIn();
    expect(handed.calls).toBe(2);
    expect(handed.rest).toEqual([onChange]);
    await expect(handed.fetchToken!({ forceRefreshToken: false })).resolves.toBe("new-jwt");

    // Only once per failure.
    wrapped.afterSignIn();
    expect(handed.calls).toBe(2);
  });

  it("leaves Convex alone after a sign-in when no refresh failed", () => {
    const { client, handed } = fakeClient();
    const wrapped = signedOutWhenRefreshFails(client, () => {});
    wrapped.client.setAuth(async () => "jwt");
    wrapped.afterSignIn();
    expect(handed.calls).toBe(1);
  });
});
