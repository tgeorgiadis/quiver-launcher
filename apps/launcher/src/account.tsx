/**
 * Optional sign-in through quiverlauncher.com (Convex Auth, the same backend
 * as the website). Signed in, the library syncs and reviews can be left.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ConvexReactClient, useConvexAuth, useMutation, useQuery } from "convex/react";
import { makeFunctionReference, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { ConvexAuthProvider, useAuthActions, type TokenStorage } from "@convex-dev/auth/react";
import { useSignInWithUsernamePassword, useSignUpWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { useSignInWithEmailPassword } from "@convex-dev/auth/methods/email-password/react";
import { msg, t } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import type { Feedback, FeedbackSpecs, FeedbackTier, Os } from "@quiverlauncher/api";
import { native, type Config } from "./native";
import { signedOutWhenRefreshFails } from "./auth-client";
import { errorText } from "./boundary";
import type { Change, Collection, ServerCollection, ServerItem } from "./sync";
import type { CorrectionTopic } from "./corrections";
import type { OwnSetup, SharedSetup } from "./share-setup";
import type { CloudApi, CloudBegun, CloudMine, CloudUsage } from "./cloud-saves";

export type ReviewInput = {
  entryId: string;
  /** Sites from before minor and major issues were told apart refuse those two. */
  result: FeedbackTier;
  body?: string;
  /** Saving replaces the player's feedback for this platform only. */
  platform: Exclude<Os, "unknown">;
  entryReleaseId?: string;
  /** This computer's PC specs, when it's the platform tried. Left out, the site keeps the ones sent before. */
  specs?: FeedbackSpecs;
  /** Whether other players see the specs; the app's developer does either way. Left out, the earlier choice stays. */
  specsPublic?: boolean;
};

export type CorrectionInput = {
  entryId: string;
  topic?: CorrectionTopic;
  body: string;
  /** This launcher and the release of the app installed, for maintainers to check it against. */
  client: { version: string; os: string; installed?: string };
};

/** A player's own correction, as the website's corrections.mine has it: never who decided it. */
export type OwnCorrection = {
  id: string;
  entryId: string;
  entryName: string;
  /** Only while the app is published. */
  entrySlug?: string;
  topic?: CorrectionTopic;
  body: string;
  status: "open" | "done" | "dismissed";
  /** What the maintainer said back, if anything. */
  reply?: string;
  createdAt: number;
  resolvedAt?: number;
  /** Decided since the player last saw it. */
  unseen: boolean;
};

export type Provider = "github" | "discord";

export type Account = {
  /** False until the saved session, and the account it's for, have been checked. */
  ready: boolean;
  user: AccountUser | null;
  /** The account's library, live; undefined while signed out or loading. */
  items: ServerItem[] | undefined;
  /**
   * The site signs accounts up with an email, so creating one and resetting a
   * password happen there, in the browser (the emailed link only works in the
   * browser that asked for it). False for older sites: accounts are created here.
   */
  emailLogin: boolean;
  /** Resolves to an error message, or null when signed in. Signs in with an email or a username. */
  signIn: (username: string, password: string, create: boolean) => Promise<string | null>;
  /** Signs in with GitHub or Discord in the system browser; same result as signIn. */
  signInWith: (provider: Provider) => Promise<string | null>;
  signOut: () => Promise<void>;
  /** The account's library collections, live; undefined while signed out, loading or not on the site yet. */
  collections: ServerCollection[] | undefined;
  /** Saves whole collections; the ones refused come back. */
  saveCollections: (collections: Collection[]) => Promise<{ key: string; error: string }[]>;
  /** Saves changes; the ones refused come back. */
  save: (changes: Change[]) => Promise<{ key: string; error: string }[]>;
  /** Saves the player's feedback on an app for a platform, replacing what they said for it before; rejects with a message to show. */
  review: (review: ReviewInput) => Promise<void>;
  /** Tells maintainers something on an app's page is wrong or missing (the website's corrections.submit); rejects with a message to show. */
  suggestCorrection: (input: CorrectionInput) => Promise<void>;
  /** The player's corrections decided since they last saw them, newest first, live; undefined signed out or on an older site. */
  correctionNotices: OwnCorrection[] | undefined;
  /** The player's latest correction to an app, null signed out, with none, or from an older site. */
  ownCorrection: (entryId: string) => Promise<OwnCorrection | null>;
  /** Says the player has seen how these were decided, here and on the website. */
  markCorrectionsSeen: (ids: string[]) => Promise<void>;
  /** The player's own feedback on an app, one for each platform they said how it ran on, newest first; none signed out. Older sites give only the newest. */
  ownReviews: (entryId: string) => Promise<Feedback[]>;
  /** Shares how the player set an app up (the website's playerSetups.send): "known" when the catalog has it already. Rejects with a message to show. */
  shareSetup: (setup: SharedSetup) => Promise<"shared" | "known">;
  /** What became of the setup the player shared for an app, null signed out, with none, or from an older site. */
  ownSetup: (slug: string) => Promise<OwnSetup | null>;
  /** Shares a playlist publicly (again: updates it); resolves to its slug. Rejects with a message to show. */
  shareList: (list: ShareInput) => Promise<string>;
  /** Stops sharing a playlist. */
  unshareList: (slug: string) => Promise<void>;
  /** Turns anonymous usage data on or off for the account, wherever they sign in (the website's users.setAnalytics). */
  setAnalytics: (enabled: boolean) => Promise<void>;
  /** The account's cloud saves (cloud-saves.ts, the website's cloudSaves); null signed out. */
  cloudSaves: CloudApi | null;
};

/** The signed-in account, as the website's users.me has it. */
export type AccountUser = {
  id: string;
  name: string;
  role?: string;
  provider?: string;
  createdAt?: number;
  /** Usage data turned off for the account (telemetry.ts follows it while signed in). */
  analyticsOptOut?: boolean;
  /** The catalog filters saved on the website ("Save as my default"); Browse opens with them. */
  catalogDefaults?: CatalogDefaults;
  /** A username account without an email, which the site asks to add one so its password can be reset. */
  addEmail?: boolean;
};

/**
 * Maintainers, admins and the owner, who look after the catalog on the website's admin pages (its
 * authPolicy.ts canManageCatalog): they get a way from an app's page to its entry there.
 */
export const managesCatalog = (user: AccountUser | null | undefined) => ["maintainer", "admin", "owner"].includes(user?.role ?? "");

/** Saved catalog filters, as the website's catalogFilters.ts keeps them; older sites have none. */
export type CatalogDefaults = {
  projectTypes?: string[];
  platforms?: string[];
  console?: string;
  ai?: string;
  setup?: string;
  sort?: string;
};

/** A playlist to share: the catalog apps on it, by entry id. */
export type ShareInput = { collectionKey: string; name: string; description?: string; apps: { entryId: string }[] };

// Messages are put in the language when they're shown (i18n._), not here, where the module loads before any is picked.
const SHARE_FAILED = msg`Couldn't share this playlist. Try again.`;

const REVIEW_FAILED = msg`Couldn't save your feedback. Try again.`;

const CORRECTION_FAILED = msg`Couldn't send it. Try again.`;
const SETUP_FAILED = msg`Couldn't share it. Try again.`;

const AccountContext = createContext<Account | null>(null);
export const useAccount = () => useContext(AccountContext)!;

/**
 * Whether the site's backend is connected live, for screens that read it
 * directly with Convex's hooks (discussions.tsx). False in end-to-end tests,
 * which stand in for it over plain HTTP (TestAccount).
 */
const LiveContext = createContext(false);
export const useLive = () => useContext(LiveContext);

/** Tokens live on the Rust side (secrets.rs), in the OS keychain or the data folder, not the webview's storage. */
const keychain: TokenStorage = {
  getItem: (key) => native.secretGet(key),
  setItem: (key, value) => native.secretSet(key, value),
  removeItem: (key) => native.secretSet(key, null),
};

export function AccountProvider({ config, children }: { config: Config; children: ReactNode }) {
  if (config.accountApi) return <TestAccount base={config.accountApi} returnTo={config.returnTo}>{children}</TestAccount>;
  return <ConvexAccount url={config.convex} returnTo={config.returnTo}>{children}</ConvexAccount>;
}

const ref = <T extends "query" | "mutation" | "action">(type: T, name: string) =>
  makeFunctionReference<T>(name) as unknown as FunctionReference<T>;
const fns = {
  refreshSession: ref("mutation", "auth:refreshSession"),
  signOut: ref("mutation", "auth:signOut"),
  // Watched by Convex Auth so a revoked session signs out straight away.
  isAuthenticated: ref("query", "auth:isAuthenticated"),
  signIn: ref("mutation", "auth:signInWithPassword"),
  signUp: ref("mutation", "auth:signUpWithPassword"),
  signInWithEmail: ref("mutation", "auth:signInWithEmailPassword"),
  authProviders: ref("query", "users:authProviders"),
  myEmail: ref("query", "users:myEmail"),
  me: ref("query", "users:me"),
  list: ref("query", "library:list"),
  save: ref("mutation", "library:save"),
  collections: ref("query", "libraryCollections:list"),
  saveCollections: ref("mutation", "libraryCollections:save"),
  review: ref("mutation", "reviews:save"),
  suggestCorrection: ref("mutation", "corrections:submit"),
  correctionNotices: ref("query", "corrections:unseen"),
  ownCorrection: ref("query", "corrections:mineFor"),
  markCorrectionsSeen: ref("mutation", "corrections:markSeen"),
  ownReview: ref("query", "reviews:own"),
  ownReviews: ref("query", "reviews:ownAll"),
  shareSetup: ref("mutation", "playerSetups:send"),
  ownSetup: ref("query", "playerSetups:mine"),
  shareList: ref("mutation", "sharedLists:share"),
  unshareList: ref("mutation", "sharedLists:unshare"),
  setAnalytics: ref("mutation", "users:setAnalytics"),
  cloudMine: ref("query", "cloudSaves:mine"),
  cloudUsage: ref("query", "cloudSaves:usage"),
  cloudBegin: ref("action", "cloudSaves:beginUpload"),
  cloudFinish: ref("action", "cloudSaves:finishUpload"),
  cloudDownload: ref("action", "cloudSaves:download"),
  cloudRemove: ref("mutation", "cloudSaves:remove"),
  github: [ref("mutation", "auth:startSignInGithub"), ref("mutation", "auth:completeSignInGithub")],
  discord: [ref("mutation", "auth:startSignInDiscord"), ref("mutation", "auth:completeSignInDiscord")],
};

/**
 * Starts a sign-in in the system browser, waits for it to return to the
 * launcher's loopback address, and redeems the code.
 */
async function browserSignIn<T>(
  start: (redirectTo: string) => Promise<{ redirect: string; state: string }>,
  complete: (code: string, state: string) => Promise<T | null>,
  returnTo: string,
): Promise<{ error: string } | { session: T }> {
  try {
    const { redirect, state } = await start(returnTo);
    const back = await native.browserSignIn(redirect);
    if ("error" in back) return { error: i18n._(OAUTH_ERRORS[back.error] ?? OAUTH_ERRORS.oauth_error) };
    const session = await complete(back.code, state);
    return session ? { session } : { error: i18n._(OAUTH_ERRORS.expired) };
  } catch (e) {
    const message = e instanceof ConvexError && typeof e.data === "string" ? e.data : typeof e === "string" ? e : null;
    return { error: message ?? i18n._(OAUTH_ERRORS.oauth_error) };
  }
}

const OAUTH_ERRORS: Record<string, MessageDescriptor> = {
  access_denied: msg`Sign-in was cancelled.`,
  expired: msg`That sign-in took too long. Try again.`,
  oauth_error: msg`Couldn't sign in. Check your connection and try again.`,
};

function ConvexAccount({ url, returnTo, children }: { url: string; returnTo: string; children: ReactNode }) {
  // A refresh the website fails leaves the player signed out for the run, not the account stuck loading (auth-client.ts).
  const { client, afterSignIn } = useMemo(
    () => signedOutWhenRefreshFails(new ConvexReactClient(url), (e) => void native.logError(`account: couldn't renew the sign-in: ${errorText(e)}`).catch(() => {})),
    [url],
  );
  return (
    // The website's auth functions, without its generated API types (the site is private).
    // GitHub and Discord come back through browserSignIn, so none of the library's own OAuth handling.
    <ConvexAuthProvider client={client} api={fns as never} storage={keychain} ambientSignIns={[]}>
      <ConvexAccountState client={client} afterSignIn={afterSignIn} returnTo={returnTo}>
        {children}
      </ConvexAccountState>
    </ConvexAuthProvider>
  );
}

type Tokens = Parameters<ReturnType<typeof useAuthActions>["setSession"]>[0];

function ConvexAccountState({
  client,
  afterSignIn,
  returnTo,
  children,
}: {
  client: ConvexReactClient;
  // Hands Convex the new token when an earlier refresh failed this run (auth-client.ts).
  afterSignIn: () => void;
  returnTo: string;
  children: ReactNode;
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(fns.me, isAuthenticated ? {} : "skip") as
    | {
        _id: string;
        _creationTime: number;
        displayName: string;
        role?: string;
        provider?: string;
        analyticsOptOut?: boolean;
        catalogDefaults?: CatalogDefaults;
        emailPromptDismissedAt?: number;
      }
    | null
    | undefined;
  const items = useQuery(fns.list, isAuthenticated ? {} : "skip") as ServerItem[] | undefined;
  const collections = useOptionalQuery<ServerCollection[]>(client, fns.collections, isAuthenticated);
  // New on the site: an older one has none.
  const correctionNotices = useOptionalQuery<OwnCorrection[]>(client, fns.correctionNotices, isAuthenticated);
  // Both are new on the site; an older one has neither, and no email login.
  const providers = useOptionalQuery<{ email?: boolean }>(client, fns.authProviders, true);
  const emailLogin = providers?.email === true;
  const myEmail = useOptionalQuery<string | null>(client, fns.myEmail, isAuthenticated && emailLogin && me?.provider === "password");
  const save = useMutation(fns.save);
  const saveCollections = useMutation(fns.saveCollections);
  const review = useMutation(fns.review);
  const suggestCorrection = useMutation(fns.suggestCorrection);
  const setAnalytics = useMutation(fns.setAnalytics);
  const login = useSignInWithUsernamePassword({ signInWithUsernamePassword: fns.signIn as never });
  const register = useSignUpWithUsernamePassword({ signUpWithUsernamePassword: fns.signUp as never });
  const emailSignIn = useSignInWithEmailPassword({ signInWithEmailPassword: fns.signInWithEmail as never });
  const { signOut, setSession } = useAuthActions();
  // At the start, signed in, ready once the account itself has loaded, so its settings (such as usage data) are known; then it stays ready.
  const settled = useRef(false);
  const ready = settled.current || (!isLoading && (!isAuthenticated || me !== undefined));
  settled.current = ready;
  const account: Account = {
    ready,
    user: me
      ? {
          id: me._id,
          name: me.displayName,
          role: me.role,
          provider: me.provider,
          createdAt: me._creationTime,
          analyticsOptOut: me.analyticsOptOut,
          catalogDefaults: me.catalogDefaults,
          // As the site's prompt: put off for 30 days by its "Remind me later".
          addEmail: myEmail === null && (me.emailPromptDismissedAt ?? 0) + EMAIL_PROMPT_PAUSE < Date.now(),
        }
      : null,
    emailLogin,
    items: me ? items : undefined,
    collections: me ? collections : undefined,
    saveCollections: (list) => saveCollections({ collections: list.map(toServer) }),
    async signIn(username, password, create) {
      // Usernames may contain "@", so one that looks like an email is tried as a username too when no account has that email.
      if (!create && emailLogin && username.includes("@")) {
        const result = await emailSignIn.signIn({ email: username, password });
        if (result.status === "complete") {
          afterSignIn();
          return null;
        }
        if (result.userError.error !== "USER_NOT_FOUND") return messageOf(result);
      }
      const result = await (create ? register.signUp : login.signIn)({ username, password });
      if (result.status !== "complete") return messageOf(result);
      afterSignIn();
      return null;
    },
    async signInWith(provider) {
      const [start, complete] = fns[provider];
      const result = await browserSignIn(
        (redirectTo) => client.mutation(start, { redirectTo }),
        async (code, state) => {
          const r = await client.mutation(complete, { code, state });
          return r.status === "complete" ? (r.tokens as Tokens) : null;
        },
        returnTo,
      );
      if ("error" in result) return result.error;
      await setSession(result.session);
      afterSignIn();
      return null;
    },
    signOut: async () => void (await signOut()),
    save: (changes) => save({ changes }),
    async review(r) {
      try {
        await review(r);
      } catch (e) {
        // The site's reasons ("Note must be 1024 characters or fewer") come as the error's data.
        throw new Error(e instanceof ConvexError && typeof e.data === "string" ? e.data : i18n._(REVIEW_FAILED));
      }
    },
    async suggestCorrection(c) {
      try {
        await suggestCorrection({ ...c, source: "launcher" });
      } catch (e) {
        // The site's reasons (too many sent lately, language it doesn't allow) come as the error's data.
        throw new Error(e instanceof ConvexError && typeof e.data === "string" ? e.data : i18n._(CORRECTION_FAILED));
      }
    },
    correctionNotices,
    ownCorrection: (entryId) => (me ? (client.query(fns.ownCorrection, { entryId }) as Promise<OwnCorrection | null>).catch(() => null) : Promise.resolve(null)),
    markCorrectionsSeen: async (ids) => void (await client.mutation(fns.markCorrectionsSeen, { ids }).catch(() => {})),
    ownReviews: async (entryId) => {
      if (!me) return [];
      try {
        return (await client.query(fns.ownReviews, { entryId })) as Feedback[];
      } catch {
        // An older site: only the newest.
        const own = (await client.query(fns.ownReview, { entryId })) as Feedback | null;
        return own ? [own] : [];
      }
    },
    async shareSetup(setup) {
      try {
        return (await client.mutation(fns.shareSetup, setup)) as "shared" | "known";
      } catch (e) {
        // The site's reasons (a path it doesn't take, too many shared today) come as the error's data.
        throw new Error(e instanceof ConvexError && typeof e.data === "string" ? e.data : i18n._(SETUP_FAILED));
      }
    },
    ownSetup: (slug) => (me ? (client.query(fns.ownSetup, { slug }) as Promise<OwnSetup | null>).catch(() => null) : Promise.resolve(null)),
    async shareList(list) {
      try {
        return ((await client.mutation(fns.shareList, list)) as { slug: string }).slug;
      } catch (e) {
        throw new Error(e instanceof ConvexError && typeof e.data === "string" ? e.data : i18n._(SHARE_FAILED));
      }
    },
    unshareList: async (slug) => void (await client.mutation(fns.unshareList, { slug })),
    setAnalytics: async (enabled) => void (await setAnalytics({ enabled })),
    // An older site has none of these: each call fails, which cloud saves takes as "not now".
    cloudSaves: me
      ? {
          mine: (entryId) => client.query(fns.cloudMine, { entryId }) as Promise<CloudMine | null>,
          usage: () => client.query(fns.cloudUsage, {}) as Promise<CloudUsage | null>,
          begin: (backup) => client.action(fns.cloudBegin, backup) as Promise<CloudBegun>,
          finish: (id) => client.action(fns.cloudFinish, { id }) as Promise<boolean>,
          download: (id) => client.action(fns.cloudDownload, { id }) as Promise<{ url: string; size: number } | null>,
          remove: async (what) => void (await client.mutation(fns.cloudRemove, what)),
        }
      : null,
  };
  return (
    <AccountContext.Provider value={account}>
      <LiveContext.Provider value={true}>{children}</LiveContext.Provider>
    </AccountContext.Provider>
  );
}

/** What the site stores of a collection; apps on this computer only never leave it. null clears a field there. */
const toServer = ({ key, name, tags, consoles, installed, order, removed, apps, projectTypes, ai, managed, platforms, follows }: Collection) => ({
  key, name, tags, consoles, ...(installed ? { installed } : {}), order, removed: Boolean(removed),
  apps: (apps ?? []).filter((id) => !id.startsWith("local:")),
  projectTypes: projectTypes?.length ? projectTypes : null,
  ai: ai ?? null,
  managed: managed ?? null,
  platforms: platforms?.length ? platforms : null,
  follows: follows ?? null,
});

/**
 * A live query that may not exist on the site yet (a newer launcher against
 * an older site): undefined instead of an error.
 */
function useOptionalQuery<T>(client: ConvexReactClient, query: FunctionReference<"query">, on: boolean): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    if (!on) return setValue(undefined);
    const watch = client.watchQuery(query, {});
    const read = () => {
      try {
        setValue(watch.localQueryResult() as T | undefined);
      } catch {
        setValue(undefined);
      }
    };
    read();
    return watch.onUpdate(read);
  }, [client, query, on]);
  return value;
}

const EMAIL_PROMPT_PAUSE = 30 * 24 * 60 * 60 * 1000;

/** The website's wording for sign-in errors (AuthPage.tsx there). */
const AUTH_ERRORS: Record<string, MessageDescriptor> = {
  INVALID_CREDENTIALS: msg`Email, username or password is incorrect.`,
  USER_NOT_FOUND: msg`Email, username or password is incorrect.`,
  USERNAME_TAKEN: msg`That username is already in use.`,
  PASSWORD_TOO_SHORT: msg`Use at least 10 characters.`,
  PASSWORD_TOO_LONG: msg`Use no more than 100 characters.`,
  PASSWORD_TOO_COMMON: msg`Choose a less common password.`,
  PASSWORD_HAS_SURROUNDING_WHITESPACE: msg`Password cannot begin or end with whitespace.`,
  RATE_LIMITED: msg`Too many attempts. Wait a moment and try again.`,
  ACCOUNT_SUSPENDED: msg`This account is suspended.`,
  SIGN_UPS_BUSY: msg`We're getting a lot of new accounts right now. Try again in a few minutes.`,
};

function messageOf(result: unknown) {
  const error = (result as { userError?: { error: string; cause?: unknown } }).userError;
  // Errors the site's own callbacks throw arrive as OTHER_ERROR with the ConvexError as `cause`.
  const cause = error?.cause instanceof ConvexError && typeof error.cause.data === "string" ? error.cause.data : null;
  return cause ?? i18n._(AUTH_ERRORS[error?.error ?? ""] ?? OAUTH_ERRORS.oauth_error);
}

/**
 * A stand-in with the same contract over plain HTTP, for end-to-end tests
 * (QUIVER_ACCOUNT_API), since the site's backend is private.
 */
function TestAccount({ base, returnTo, children }: { base: string; returnTo: string; children: ReactNode }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [user, setUser] = useState<Account["user"]>(null);
  const [items, setItems] = useState<ServerItem[] | undefined>();
  const [collections, setCollections] = useState<ServerCollection[] | undefined>();
  const [correctionNotices, setCorrectionNotices] = useState<OwnCorrection[] | undefined>();
  // The saved session's account has been asked for once.
  const [polled, setPolled] = useState(false);
  // A poll that started before a write, or while it went, may answer with what the write replaced: it's dropped.
  const changes = useRef(0);
  const call = (path: string, body?: unknown) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => null))?.error ?? String(r.status)))));
  /** A change to what the poll reads (the library, playlists and their sharing, usage data setting, correction notices), on its way. */
  const write = <T,>(sent: Promise<T>) => (changes.current++, sent.finally(() => changes.current++));
  const adopt = async (token: string) => {
    await native.secretSet("testToken", token);
    setToken(token);
  };
  useEffect(() => void native.secretGet("testToken").then((t) => setToken(t ?? null)), []);
  useEffect(() => {
    if (!token) return setUser(null), setItems(undefined), setCollections(undefined), setCorrectionNotices(undefined);
    let live = true;
    const poll = () => {
      const at = changes.current;
      return call("/library")
        .then((r) => live && at === changes.current && (setUser(r.user), setItems(r.items), setCollections(r.collections), setCorrectionNotices(r.correctionNotices)))
        .catch(() => {})
        .finally(() => live && (setPolled(true), setTimeout(poll, 400)));
    };
    poll();
    return () => void (live = false);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const account: Account = {
    ready: token !== undefined && (token === null || polled),
    user,
    items,
    emailLogin: false,
    async signIn(username, password, create) {
      const r = await fetch(base + "/signin", { method: "POST", body: JSON.stringify({ username, password, create }) });
      if (!r.ok) return t`That username and password don't match.`;
      await adopt((await r.json()).token);
      return null;
    },
    async signInWith(provider) {
      const post = (path: string, body: unknown) =>
        fetch(base + path, { method: "POST", body: JSON.stringify(body) }).then((r) => (r.ok ? r.json() : null));
      const result = await browserSignIn<string>(
        (redirectTo) => post("/oauth/start", { provider, redirectTo }),
        async (code, state) => (await post("/oauth/complete", { code, state }))?.token ?? null,
        returnTo,
      );
      if ("error" in result) return result.error;
      await adopt(result.session);
      return null;
    },
    async signOut() {
      await native.secretSet("testToken", null);
      setToken(null);
    },
    save: (changes) => write(call("/library/save", { changes })),
    collections,
    saveCollections: (list) => write(call("/collections/save", { collections: list.map(toServer) })),
    async review(r) {
      const response = await fetch(base + "/reviews", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(r),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? i18n._(REVIEW_FAILED));
    },
    async suggestCorrection(c) {
      const response = await fetch(base + "/corrections", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...c, source: "launcher" }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? i18n._(CORRECTION_FAILED));
    },
    correctionNotices,
    ownCorrection: (entryId) => (token ? call("/corrections/own", { entryId }).catch(() => null) : Promise.resolve(null)),
    async markCorrectionsSeen(ids) {
      setCorrectionNotices((list) => list?.filter((c) => !ids.includes(c.id)));
      await write(call("/corrections/seen", { ids })).catch(() => {});
    },
    ownReviews: (entryId) => (token ? call("/reviews/mine", { entryId }) : Promise.resolve([])),
    async shareSetup(setup) {
      const response = await fetch(base + "/setups", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(setup),
      });
      const answer = await response.json().catch(() => null);
      if (!response.ok) throw new Error(answer?.error ?? i18n._(SETUP_FAILED));
      return answer;
    },
    ownSetup: (slug) => (token ? call("/setups/own", { slug }).catch(() => null) : Promise.resolve(null)),
    async shareList(list) {
      const response = await write(
        fetch(base + "/lists/share", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(list),
        }),
      );
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? i18n._(SHARE_FAILED));
      return (await response.json()).slug;
    },
    unshareList: (slug) => write(call("/lists/unshare", { slug })),
    async setAnalytics(enabled) {
      setUser((u) => u && { ...u, analyticsOptOut: enabled ? undefined : true });
      await write(call("/analytics", { enabled }));
    },
    cloudSaves: user
      ? {
          mine: (entryId) => call("/cloud-saves/mine", { entryId }),
          usage: () => call("/cloud-saves/usage", {}),
          begin: (backup) => call("/cloud-saves/begin", backup),
          finish: (id) => call("/cloud-saves/finish", { id }),
          download: (id) => call("/cloud-saves/download", { id }),
          remove: async (what) => void (await call("/cloud-saves/remove", what)),
        }
      : null,
  };
  return <AccountContext.Provider value={account}>{children}</AccountContext.Provider>;
}
