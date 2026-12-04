import { describe, expect, it, vi } from "vitest";
import type { ConvexReactClient } from "convex/react";
import { signedOutWhenRefreshFails } from "./auth-client";

type FetchToken = Parameters<ConvexReactClient["setAuth"]>[0];

/** A client that keeps the token fetcher Convex was handed. */
function fakeClient() {
  const handed: { fetchToken?: FetchToken; rest?: unknown[] } = {};
  const client = {
    setAuth(fetchToken: FetchToken, ...rest: unknown[]) {
      handed.fetchToken = fetchToken;
      handed.rest = rest;
    },
  } as unknown as ConvexReactClient;
  return { client, handed };
}

describe("signedOutWhenRefreshFails", () => {
  it("gives Convex no token, not the error, when the refresh fails", async () => {
    const { client, handed } = fakeClient();
    const failed = vi.fn();
    const error = new Error("[Request ID: 1] Server Error");
    signedOutWhenRefreshFails(client, failed).setAuth(() => Promise.reject(error));
    await expect(handed.fetchToken!({ forceRefreshToken: true })).resolves.toBeNull();
    expect(failed).toHaveBeenCalledWith(error);
  });

  it("passes tokens, signed-out answers and the other arguments through", async () => {
    const { client, handed } = fakeClient();
    const failed = vi.fn();
    const onChange = () => {};
    let token: string | null = "jwt";
    signedOutWhenRefreshFails(client, failed).setAuth(async () => token, onChange);
    await expect(handed.fetchToken!({ forceRefreshToken: false })).resolves.toBe("jwt");
    token = null;
    await expect(handed.fetchToken!({ forceRefreshToken: true })).resolves.toBeNull();
    expect(handed.rest).toEqual([onChange]);
    expect(failed).not.toHaveBeenCalled();
  });
});
