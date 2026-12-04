/**
 * What players say about how an app runs, as on the website's Player feedback
 * tab: the list, and sharing your own (signed in; anyone can start, and
 * signing in comes first).
 */
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, ChevronDown, CircleCheck, CircleX, Cpu, MessageSquare, MessageSquarePlus, Pencil, TriangleAlert } from "lucide-react";
import { msg, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import { tierOf, type Entry, type Feedback, type FeedbackSpecs, type FeedbackTier, type Page, type Release } from "@quiverlauncher/api";
import { OS_NAMES, Score, fullDate } from "@quiverlauncher/ui";
import { useLauncher } from "./store";
import { useAccount } from "./account";
import { NOTE_LIMIT, NOT_SURE, clearDraft, missing, readDraft, saveDraft } from "./reviewDraft";
import { moveFocus } from "./spatial";
import { pcSpecs } from "./specs";
import { FIRST_REVIEWS, answer, appKey, keptAnswer } from "./app-memory";

export type Result = FeedbackTier;
/** What the player asked to do: give feedback with this answer, or edit what they gave. */
export type Intent = Result | "edit";

// The labels put in the language when shown, not here, where the module loads before any is picked.
const RESULTS: Record<Result, { label: MessageDescriptor; tone: string; Icon: typeof CircleCheck }> = {
  runs: { label: msg`Runs great`, tone: "positive", Icon: CircleCheck },
  minor: { label: msg`Runs well, minor issues`, tone: "minor", Icon: CircleCheck },
  major: { label: msg`Runs poorly, major issues`, tone: "caution", Icon: TriangleAlert },
  broken: { label: msg`Doesn't run`, tone: "negative", Icon: CircleX },
};
/** The answers, best first. */
const TIERS: readonly Result[] = ["runs", "minor", "major", "broken"];

export function ResultBadge({ result }: { result: Result }) {
  const { label, tone, Icon } = RESULTS[result];
  return (
    <span className={`result-badge ${tone}`}>
      <Icon size={15} /> {i18n._(label)}
    </span>
  );
}

/** Why others can't see the player's own feedback, if they can't. */
const ownStatus = (own: Feedback) =>
  own.moderatorHidden
    ? t`A moderator hid your feedback, so others can't see it.`
    : own.underReview
      ? t`Your feedback is waiting for a moderator to review it before others can see it.`
      : null;

/** The release a player tried, among the facts under their name. */
const testedOn = (version: string) => t({ message: `tested on ${version}`, comment: "Under a player's name on their feedback, after the date and platform" });

/**
 * The computer a piece of feedback was tried on, in one line: system, processor, graphics card, memory. Specs its
 * author kept from other players (only they, the developer and Quiver staff get them) say so.
 */
export function SpecsLine({ specs, specsPublic }: { specs?: FeedbackSpecs; specsPublic?: boolean }) {
  if (!specs) return null;
  const ram = specs.ramGb === undefined ? undefined : i18n.number(specs.ramGb);
  const parts = [
    specs.osVersion,
    specs.cpu,
    specs.gpu,
    ram !== undefined && t({ message: `${ram} GB RAM`, comment: "The memory of the computer a player tried an app on" }),
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <p className="review-specs">
      <Cpu size={13} aria-hidden />
      <span>
        <span className="sr-only">
          <Trans comment="Before the computer a player tried an app on">PC specs:</Trans>
        </span>
        {parts.join(" · ")}
        {specsPublic === false && (
          <span className="chip">
            <Trans comment="On PC specs only the app's developer and the player who shared them can see">Not shown to other players</Trans>
          </span>
        )}
      </span>
    </p>
  );
}

/**
 * The player's own feedback on an app, one for each platform they said how it ran on, newest first (`mine`), and the
 * newest (`own`): undefined while loading, none signed out.
 */
export function useOwnFeedback(entry: Entry, on: boolean) {
  const { user, ownReviews } = useAccount();
  const [mine, setMine] = useState<Feedback[] | undefined>();
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!on || !user) {
      setMine([]);
      return;
    }
    let live = true;
    ownReviews(entry.id).then(
      (r) => live && setMine(r),
      () => live && setMine([]),
    );
    return () => void (live = false);
  }, [entry.id, user?.id, on, round]); // eslint-disable-line react-hooks/exhaustive-deps
  return { own: mine && (mine[0] ?? null), mine, refresh: () => setRound((r) => r + 1) };
}

/** Thanks for their feedback, naming the platforms it's for ("Windows and Linux"). */
function sharedOn(mine: Feedback[]) {
  const names = mine.flatMap((r) => (r.platform && r.platform in OS_NAMES ? [OS_NAMES[r.platform]] : []));
  if (!names.length) return t`You've shared how it ran. Has anything changed since?`;
  const list = new Intl.ListFormat(i18n.locale, { type: "conjunction" }).format(names);
  return t({ message: `You've shared how it ran on ${list}. Has anything changed since?`, comment: "On an app's feedback tab; the platforms are like 'Windows and Linux'" });
}

/** Beside the other tabs, as on the website: one tap to say how it ran. */
export function ReportPrompt({ entry, count, own, onShare }: { entry: Entry; count: number; own: Feedback | null | undefined; onShare: (intent: Intent) => void }) {
  const { user } = useAccount();
  if (user && readDraft(user.id, entry.id))
    return (
      <section className="panel report-prompt done draft">
        <p>
          <Pencil size={16} aria-hidden /> <Trans>Your feedback isn't shared yet. What you wrote is still here.</Trans>
        </p>
        <button type="button" className="text-button" onClick={() => onShare("edit")}>
          <Trans>Finish your feedback</Trans>
        </button>
      </section>
    );
  if (own)
    return (
      <section className="panel report-prompt done">
        <p>
          <CircleCheck size={16} aria-hidden /> {ownStatus(own) ?? t`Thanks for sharing how it ran.`}
        </p>
        <button type="button" className="text-button" onClick={() => onShare("edit")}>
          <Trans>Update your feedback</Trans>
        </button>
      </section>
    );
  return (
    <section className="panel report-prompt" aria-label={t`How did it run`}>
      <h2>
        <Trans>Played it? How did it run?</Trans>
      </h2>
      <p className="muted">{count ? t`Your feedback helps the next player know what to expect.` : t`Nobody has said yet. Be the first.`}</p>
      <div className="report-prompt-answers">
        {TIERS.map((result) => (
          <button key={result} type="button" className={`report-answer ${RESULTS[result].tone}`} onClick={() => onShare(result)}>
            {
              {
                runs: t`Runs great`,
                minor: t({ message: "Minor issues", comment: "Answer to “How did it run?”: it runs well, with minor issues" }),
                major: t({ message: "Major issues", comment: "Answer to “How did it run?”: it runs poorly, with major issues" }),
                broken: t`Doesn't run`,
              }[result]
            }
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * Beside a wide page's tabs: what players said of how it runs, the four answers as one bar, and the way to all they
 * said (the Player feedback tab), or to be the first to say. On that tab (no `onOpen`), just what they said.
 */
export function HowItRuns({ entry, onOpen }: { entry: Entry; onOpen?: () => void }) {
  // `reportIssues` counts minor and major issues; older sites don't tell them apart, so theirs read as major.
  const issues = entry.reportIssues ?? 0;
  const minor = entry.reportMinor ?? 0;
  const said: Record<Result, number> = { runs: entry.recommended ?? 0, minor, major: issues - minor, broken: entry.reportBroken ?? 0 };
  const total = said.runs + issues + said.broken;
  return (
    <section className="panel content-panel how-it-runs" aria-labelledby="how-it-runs-title">
      <h2 id="how-it-runs-title" className="eyebrow">
        <Trans comment="Heading beside an app's README: what players said of how it runs">HOW IT RUNS</Trans>
      </h2>
      <Score runs={said.runs} issues={issues} minor={minor} broken={said.broken} />
      {/* The split the words beside it give, drawn. */}
      {total > 0 && (
        <div className="runs-bar" aria-hidden="true">
          {TIERS.map((result) => said[result] > 0 && <span key={result} className={`runs-${RESULTS[result].tone}`} style={{ flexGrow: said[result] }} />)}
        </div>
      )}
      {onOpen && (
        <button type="button" className="text-button" onClick={onOpen}>
          {total ? <Trans>See what players said</Trans> : <Trans>Be the first to say how it runs</Trans>}
        </button>
      )}
    </section>
  );
}

/**
 * Beside an app's page, on every tab: what players said of how it runs (all of it is on the Player feedback tab under
 * it); opened, the player's own say (ReportPrompt), which closes again once they've answered, the tab's form taking it from there.
 * Closed to start with, so the page's top stays simple, unless the player left feedback unfinished, which it shows to
 * come back to.
 */
export function FeedbackBox({
  entry,
  count,
  own,
  onShare,
}: {
  entry: Entry;
  count: number;
  own: Feedback | null | undefined;
  onShare: (intent: Intent) => void;
}) {
  const { user } = useAccount();
  const [open, setOpen] = useState(() => Boolean(user && readDraft(user.id, entry.id)));
  const box = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // Escape or Back closes it, ahead of the page going back. Not from under a dialog or menu, or on a page covered by another.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !box.current?.getClientRects().length || document.querySelector('[role="dialog"], [role="menu"], .menu.floating')) return;
      e.stopImmediatePropagation();
      if (box.current.contains(document.activeElement)) toggle.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);
  const name = entry.projectName;
  return (
    <section ref={box} className="panel feedback-box" data-open={open || undefined} aria-label={t`What players said`}>
      <div className="feedback-box-head">
        <Score runs={entry.recommended} issues={entry.reportIssues} minor={entry.reportMinor} broken={entry.reportBroken} />
        <button
          ref={toggle}
          type="button"
          className="feedback-box-toggle"
          aria-expanded={open}
          aria-label={open ? t`Hide your feedback for ${name}` : t`Say how ${name} ran for you`}
          title={open ? t`Hide` : t`Say how it ran for you`}
          onClick={() => setOpen(!open)}
        >
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      </div>
      {open && <ReportPrompt entry={entry} count={count} own={own} onShare={(intent) => (setOpen(false), onShare(intent))} />}
    </section>
  );
}

export function FeedbackTab({
  entry,
  releases,
  own,
  mine,
  onSaved,
  intent,
  onIntentDone,
  onShare,
}: {
  entry: Entry;
  /** The releases loaded so far, to say which one was tested. */
  releases: Release[] | undefined;
  own: Feedback | null | undefined;
  /** All the player's feedback on it, one for each platform, newest first (useOwnFeedback). */
  mine: Feedback[] | undefined;
  onSaved: () => void;
  intent: Intent | null;
  onIntentDone: () => void;
  onShare: (intent: Intent) => void;
}) {
  const { client } = useLauncher();
  const { user } = useAccount();
  // The first page, when it was asked ahead (app-memory.ts's prefetchReviews), drawn as the tab opens.
  const kept = keptAnswer<Page<Feedback>>(appKey.reviews(entry.slug));
  const [list, setList] = useState<Feedback[] | undefined>(() => kept?.items);
  const [next, setNext] = useState<string | null>(() => (kept && !kept.isDone ? kept.nextCursor : null));
  const [round, setRound] = useState(0);
  // The form, with the answer picked to open it, if any; `asked` counts the presses that asked for it (an answer in the
  // box at the page's top, a button here), each taking the focus to its answer.
  // `platform` is "" for feedback on another platform than those they've said how it ran on.
  const [form, setForm] = useState<{ picked?: Result; platform?: ""; asked: number } | null>(null);
  const ask = (picked?: Result, platform?: "") => setForm((f) => ({ picked, platform, asked: (f?.asked ?? 0) + 1 }));
  function load(cursor: string | null) {
    // Ten at a time: the first page is the one address the site keeps for
    // every launcher, so it rarely reaches the site's database.
    // The first page shared with one asked ahead; after a change (`round`), asked anew.
    const asked = cursor || round ? client.reviews(entry.slug, cursor, FIRST_REVIEWS) : answer(appKey.reviews(entry.slug), () => client.reviews(entry.slug, null, FIRST_REVIEWS));
    asked.then(
      (page) => {
        setList((l) => (cursor ? [...(l ?? []), ...page.items] : page.items));
        setNext(page.isDone ? null : page.nextCursor);
      },
      () => setList((l) => l ?? []),
    );
  }
  useEffect(() => {
    load(null);
  }, [client, entry.slug, round]); // eslint-disable-line react-hooks/exhaustive-deps
  // Asked for before signing in, or from elsewhere on the page: the form opens once signed in.
  useEffect(() => {
    if (!user || !intent) return;
    ask(intent === "edit" ? undefined : intent);
    onIntentDone();
  }, [user, intent]); // eslint-disable-line react-hooks/exhaustive-deps
  // Unsent feedback from before (another tab, or a restart) opens the form again, leaving the focus be.
  useEffect(() => {
    if (user && readDraft(user.id, entry.id)) setForm((f) => f ?? { asked: 0 });
  }, [user?.id, entry.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const empty = list !== undefined && list.length === 0 && !next;
  return (
    <section className="feedback" aria-label={t`Player feedback`}>
      {user && form ? (
        <ReviewEditor
          userId={user.id}
          entry={entry}
          mine={mine}
          picked={form.picked}
          startPlatform={form.platform}
          asked={form.asked}
          releases={releases ?? []}
          onCancel={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            onSaved();
            setRound((r) => r + 1);
          }}
        />
      ) : user && own && mine ? (
        <div className="share-prompt compact panel">
          <p>
            <CircleCheck size={16} /> {mine.map(ownStatus).find(Boolean) ?? sharedOn(mine)}
          </p>
          <div className="share-prompt-actions">
            <button type="button" className="button small secondary" onClick={() => ask()}>
              <Pencil size={13} /> <Trans>Update your notes</Trans>
            </button>
            {mine.length < Object.keys(OS_NAMES).length && (
              <button type="button" className="button small secondary" onClick={() => ask(undefined, "")}>
                <MessageSquarePlus size={13} /> <Trans comment="Button: share feedback on how an app ran on another platform than the ones already done">Add another platform</Trans>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="share-prompt panel">
          <MessageSquare size={24} />
          <h3>{empty ? t`Nobody has shared how it runs yet` : t`Your experience helps the next person`}</h3>
          <p>{!user ? t`Sign in to share how it runs for you.` : empty ? t`Be the first to say how it went.` : t`Tell others how it ran after following the setup.`}</p>
          <button type="button" className="button" onClick={() => onShare("edit")}>
            <MessageSquare size={15} /> <Trans>Share how it ran</Trans>
          </button>
        </div>
      )}
      {list === undefined ? (
        <div className="more" role="status" aria-label={t`Loading player notes`}>
          <span className="spinner" />
        </div>
      ) : (
        <>
          {list.filter((r) => !r.fixed).map(card)}
          {list.some((r) => r.fixed) && (
            <details className="fixed-reviews">
              <summary>{t`Fixed in an update (${list.filter((r) => r.fixed).length})`}</summary>
              {list.filter((r) => r.fixed).map(card)}
            </details>
          )}
        </>
      )}
      {next && (
        <button type="button" className="button secondary" onClick={() => load(next)}>
          <Trans>Load more</Trans>
        </button>
      )}
    </section>
  );
  function card(review: Feedback) {
    return (
          // A stop of its own, for a controller's d-pad (and Tab) to read down the list, which has no buttons.
          <article key={review.id} className="review panel" tabIndex={0}>
            <div className="review-header">
              <div className="review-author">
                <span className="avatar">{review.author.slice(0, 1).toUpperCase()}</span>
                <div>
                  <strong>
                    {review.author}
                    {user?.id === review.userId && <span className="you-tag">
                        <Trans comment="Tag by the player's own name on their feedback">You</Trans>
                      </span>}
                  </strong>
                  <small>
                    {[fullDate(review.createdAt), review.platform && OS_NAMES[review.platform], review.version && testedOn(review.version)]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </div>
              </div>
              <ResultBadge result={tierOf(review)} />
            </div>
            {review.body && <p className="review-body">{review.body}</p>}
            <SpecsLine specs={review.specs} specsPublic={review.specsPublic} />
            {review.fixed && (
              <p className="fixed-note">
                <CircleCheck size={13} aria-hidden /> {t`The developer says ${review.fixed.version} fixed this.`}
              </p>
            )}
            {!review.fixed && review.disputed && (
              <p className="fixed-note disputed">
                <TriangleAlert size={13} aria-hidden /> <Trans>Its author says it's still broken after the last fix.</Trans>
              </p>
            )}
            {!!review.replies?.length && (
              <div className="review-replies">
                {review.replies.map((reply) => (
                  <div key={reply.id} className="review-reply">
                    <div className="review-reply-head">
                      <strong>{reply.author}</strong>
                      <span className="developer-tag">
                        <BadgeCheck size={11} aria-hidden /> <Trans comment="Tag on a reply from the app's verified developer">Developer</Trans>
                      </span>
                      <small>{fullDate(reply.createdAt)}</small>
                    </div>
                    <p>{reply.body}</p>
                  </div>
                ))}
              </div>
            )}
          </article>
    );
  }
}

// Put in the language when shown, as RESULTS are.
const CHOICES: [Result, MessageDescriptor][] = [
  ["runs", msg`A nearly flawless experience after following the setup on this page.`],
  ["minor", msg`Mostly enjoyable, with infrequent or minor issues, or I had to do some setup this page didn't mention.`],
  ["major", msg`It runs, but has frequent or severe problems, such as crashes, broken controls or features, or very poor performance, which make it unpleasant to play.`],
  ["broken", msg`It wouldn't install, open, or start.`],
];

/**
 * The website's form: how it went, where, which release, and a note. Saving
 * again replaces what the player said before for that platform; what they
 * said for other platforms stays. It starts on their feedback for this
 * computer's platform, or else their newest. The app needn't be installed.
 * The release starts on the installed one; otherwise the player picks one, or
 * Not sure, so a report never lacks it only because nobody looked. Anything
 * but "Runs great" needs a note saying what went wrong. Tried on this
 * computer's platform, its PC specs go with it: shown to other players unless
 * unticked, and to the app's developer either way.
 */
function ReviewEditor({
  userId,
  entry,
  mine,
  picked,
  startPlatform,
  asked,
  releases,
  onCancel,
  onSaved,
}: {
  userId: string;
  entry: Entry;
  /** Their feedback on it, one for each platform, newest first; undefined while loading. */
  mine: Feedback[] | undefined;
  picked?: Result;
  /** "" to start on a platform of their choosing, for feedback on another one. */
  startPlatform?: "";
  /** More with each press that asks for the form (FeedbackTab), which takes the focus to its answer. */
  asked: number;
  releases: Release[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { config, installs, catalog } = useLauncher();
  const { review } = useAccount();
  const install = installs[entry.id];
  // A release the site withdrew can't be named.
  const installed = install?.releaseId && !catalog[entry.id]?.withdrawn?.some((w) => w.version === install.version) ? install.releaseId : undefined;
  // Unsent changes from earlier (another tab, or before a restart) come back.
  const [draft] = useState(() => readDraft(userId, entry.id));
  // What they said before from the start, when it's here, so the focus goes to that answer.
  const here = config.os === "unknown" ? "" : config.os;
  // Feedback from before it named a platform is taken over by the first platform saved without feedback of its own
  // (reviews.save on the site).
  const unnamed = mine?.find((r) => !r.platform || r.platform === "unknown");
  const forPlatform = (p: string) => (p && mine?.find((r) => r.platform === p)) || unnamed;
  /** Where the form starts: on another platform when asked, else this computer's if they said, else their newest. */
  const startOn = () => {
    if (startPlatform === "") return "";
    const newest = mine?.[0]?.platform;
    return here && (forPlatform(here) || !newest || newest === "unknown") ? here : (newest ?? "");
  };
  const [platform, setPlatform] = useState<string>(draft?.platform ?? startOn());
  const existing = forPlatform(platform);
  const named = (mine ?? []).filter((r) => r.platform && r.platform !== "unknown");
  const [result, setResult] = useState<Result>(picked ?? draft?.result ?? (existing ? tierOf(existing) : "runs"));
  const [releaseId, setReleaseId] = useState(draft?.releaseId ?? (installed && releases.some((r) => r.id === installed) ? installed : ""));
  const [body, setBody] = useState(draft?.body ?? "");
  // Whether other players see the specs, once the player changed it; until then, what they chose before (shown by default).
  const [specsPublic, setSpecsPublic] = useState(draft?.specsPublic);
  const showSpecs = specsPublic ?? existing?.specsPublic ?? true;
  // This computer's specs, read as the form opens: null when none could be.
  const [specs, setSpecs] = useState<FeedbackSpecs | null>(null);
  useEffect(() => {
    let live = true;
    pcSpecs(config).then((s) => live && setSpecs(s), () => undefined);
    return () => void (live = false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Only the computer it was tried on: feedback on another platform says nothing of this one.
  const sendsSpecs = !!specs && platform === config.os;
  const shownSpecs = sendsSpecs ? specs : platform === existing?.platform ? existing?.specs : undefined;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Changed here since opening (or kept from before): what's kept if they leave.
  const [changed, setChanged] = useState(!!draft);
  /** What they said before for a platform, in the form. */
  const load = (r: Feedback) => {
    setResult(picked ?? tierOf(r));
    setBody(r.body);
    setReleaseId(r.entryReleaseId ?? NOT_SURE);
  };
  // What they said before, when it arrives, unless they've changed it since.
  const loaded = useRef(false);
  useEffect(() => {
    if (!mine || loaded.current) return;
    loaded.current = true;
    if (changed) return;
    const p = startOn();
    setPlatform(p);
    const r = forPlatform(p);
    if (r) load(r);
  }, [mine]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Another platform: what they said for it, when they did, in the form; else what's there stays. */
  const choosePlatform = (p: string) => {
    const theirs = p ? mine?.find((r) => r.platform === p) : undefined;
    if (theirs && theirs !== existing) load(theirs);
    setChanged(true);
    setPlatform(p);
  };
  // The installed release, once the releases it's among have loaded.
  useEffect(() => {
    if (!changed && !existing && !releaseId && installed && releases.some((r) => r.id === installed)) setReleaseId(installed);
  }, [releases]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (changed) saveDraft(userId, entry.id, { result, platform, releaseId, body, ...(specsPublic === undefined ? {} : { specsPublic }) });
  }, [changed, userId, entry.id, result, platform, releaseId, body, specsPublic]);
  // Asked for by a press: its answer, if it named one (picked again in the box while the form's open, too), and the
  // focus on the answer, eased into view.
  const answers = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asked) return;
    if (picked) setResult(picked);
    const answer = answers.current?.children[CHOICES.findIndex(([value]) => value === (picked ?? result))];
    if (answer instanceof HTMLElement) moveFocus(answer);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setChanged(true);
      set(value);
    };
  return (
    <form
      className="review-editor panel"
      onSubmit={(e) => {
        e.preventDefault();
        const needs = missing({ result, platform, releaseId, body }, releases.length > 0);
        if (needs)
          return setMessage(
            {
              platform: t`Choose the platform you tried.`,
              release: t`Choose the release you tried, or Not sure.`,
              note: t`Say what went wrong, so the developer and other players can make sense of it.`,
            }[needs],
          );
        setBusy(true);
        setMessage("");
        review({
          entryId: entry.id,
          result,
          body: body.trim(),
          platform: platform as Exclude<typeof config.os, "unknown">,
          ...(releaseId && releaseId !== NOT_SURE ? { entryReleaseId: releaseId } : {}),
          ...(sendsSpecs ? { specs, specsPublic: showSpecs } : specsPublic !== undefined ? { specsPublic } : {}),
        }).then(() => {
          clearDraft(userId, entry.id);
          onSaved();
        }, (error) => {
          setMessage(error instanceof Error ? error.message : String(error));
          setBusy(false);
        });
      }}
    >
      <h3>{existing ? t`Update your notes` : t`How did it go?`}</h3>
      <p className="muted">
        <Trans>Tell others how it worked for you after following the setup on this page.</Trans>
      </p>
      <div className="result-options" ref={answers}>
        {CHOICES.map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={result === value}
            className={result === value ? `selected ${RESULTS[value].tone}` : ""}
            onClick={() => edit(setResult)(value)}
          >
            <strong>{i18n._(RESULTS[value].label)}</strong>
            <small>{i18n._(text)}</small>
          </button>
        ))}
      </div>
      <div className="form-row">
        <label className="field">
          <Trans comment="The platform the player tried the app on">Tested on</Trans>
          <select required value={platform} onChange={(e) => choosePlatform(e.target.value)}>
            <option value="">{t`Choose a platform`}</option>
            {Object.entries(OS_NAMES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <Trans>Tested release</Trans>
          <select required={releases.length > 0} value={releaseId} onChange={(e) => edit(setReleaseId)(e.target.value)}>
            <option value="">{t`Choose a release`}</option>
            <option value={NOT_SURE}>{t({ message: "Not sure", comment: "Which release the player tested" })}</option>
            {releases.map((r) => (
              <option key={r.id} value={r.id}>
                {r.version}
              </option>
            ))}
          </select>
        </label>
      </div>
      {platform && named.some((r) => r.platform !== platform) && (
        <p className="muted review-platform-note">
          {existing
            ? t`This updates your feedback for ${OS_NAMES[platform]}. What you said for other platforms stays as it is.`
            : t`This adds feedback for ${OS_NAMES[platform]}. What you said for other platforms stays as it is.`}
        </p>
      )}
      <label className="field">
        <Trans comment="The player's note about how the app ran">Note</Trans>
        <textarea
          maxLength={NOTE_LIMIT}
          required={result !== "runs"}
          rows={4}
          value={body}
          aria-describedby="review-note-count"
          placeholder={
            result === "runs"
              ? t`What worked well, and what didn't? Did you do anything to get it running or fix a problem?`
              : t`What went wrong, and when? What did you try to fix it?`
          }
          onChange={(e) => edit(setBody)(e.target.value)}
        />
      </label>
      <CharacterCount id="review-note-count" length={body.length} limit={NOTE_LIMIT} />
      {shownSpecs && (
        <div className="review-specs-choice">
          <label className="toggle">
            <input type="checkbox" checked={showSpecs} onChange={(e) => edit(setSpecsPublic)(e.target.checked)} />
            <span>
              <Trans>Show my PC specs to other players</Trans>
            </span>
          </label>
          <SpecsLine specs={shownSpecs} />
          <small>
            <Trans>The app's developer sees them either way.</Trans>
          </small>
        </div>
      )}
      <div className="review-editor-actions">
        <button className="button" disabled={busy}>
          {busy ? t`Saving…` : existing ? t`Update notes` : t({ message: "Share", comment: "Button: share the player's feedback" })}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => {
            clearDraft(userId, entry.id);
            onCancel();
          }}
        >
          <Trans>Cancel</Trans>
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

/** "120/500" under the note, and a clear message once it's full, so typing never just stops. */
export function CharacterCount({ id, length, limit }: { id: string; length: number; limit: number }) {
  const full = length >= limit;
  return (
    <div id={id} className={`character-count${full ? " full" : ""}`}>
      <span aria-live="polite">{full ? t`You've reached the ${limit}-character limit.` : ""}</span>
      <span>
        {length}/{limit}
      </span>
    </div>
  );
}
