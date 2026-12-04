/**
 * A picture of the player's behind the library's grid, as Quiver Launcher 3 had: one image they pick in Settings, at
 * their opacity. It fills the window under the top bar and stays put as the cards scroll over it. The Sidebar layout,
 * Browse and an app's page have their own backgrounds.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { native } from "./native";
import { useLauncher, type Settings } from "./store";

export const DEFAULT_BACKGROUND_OPACITY = 0.3;
/** The picture at full strength (100%): past this, a bright picture is too strong for the library's words over it. */
export const PICTURE_OPACITY = 0.6;

/**
 * How strongly the background shows, 0 to 3: the Background section's Opacity slider (0, 33, 67 or 100%). Before it,
 * a picture had an opacity of its own, which comes to the nearest step.
 */
export function backgroundLevel(s: Pick<Settings, "libraryBackgroundLevel" | "libraryBackgroundOpacity">) {
  if (typeof s.libraryBackgroundLevel === "number") return Math.max(0, Math.min(3, Math.round(s.libraryBackgroundLevel)));
  if (typeof s.libraryBackgroundOpacity === "number") return Math.max(1, Math.min(3, Math.round((s.libraryBackgroundOpacity / PICTURE_OPACITY) * 3)));
  return 1;
}

// Read once: the library goes each time Browse opens, and comes back with its picture already there.
let read: { path: string; image: Promise<string>; url?: string } | null = null;

function imageAt(path: string) {
  if (read?.path === path) return read.image;
  const old = read;
  const image = native.readBackground(path).then((bytes) => URL.createObjectURL(new Blob([bytes])));
  const reading = { path, image } as NonNullable<typeof read>;
  read = reading;
  // Moved or deleted, most likely: looked for again next time, as it may be back.
  image.then(
    (url) => void (reading.url = url),
    () => void (read === reading && (read = null)),
  );
  if (old?.url) URL.revokeObjectURL(old.url);
  return image;
}

/** The picture at `path`, to show: undefined until it's read (or with none), null if it can't be. */
export function useBackgroundImage(path?: string) {
  const known = () => (path && read?.path === path ? read.url : undefined);
  const [loaded, setLoaded] = useState<{ path: string; url: string | null }>();
  useEffect(() => {
    if (!path || known()) return;
    let live = true;
    imageAt(path).then(
      (url) => live && setLoaded({ path, url }),
      () => live && setLoaded({ path, url: null }),
    );
    return () => void (live = false);
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return known() ?? (loaded?.path === path ? loaded?.url : undefined);
}

/** Which of the Background section's choices is picked: before there were choices, a picture chosen was shown. */
export const backgroundMode = (s: Pick<Settings, "libraryBackground" | "libraryBackgroundEffect">) => s.libraryBackgroundEffect ?? (s.libraryBackground ? "picture" : "game");

/** Behind everything in the page, over the window's own background (app.css). */
export function LibraryBackground() {
  const { settings } = useLauncher();
  const level = backgroundLevel(settings);
  // At 0%, nothing to draw.
  const effect = level ? backgroundMode(settings) : "off";
  const url = useBackgroundImage(effect === "picture" ? settings.libraryBackground : undefined);
  /** The Opacity slider's, over the whole layer: each at 100% is as strong as it's made to be. */
  const strength = level / 3;
  // While something's behind the grid, the groups' see-through boxes get a solid base, so it shows behind them, not through (app.css).
  const behind = Boolean(url) || effect === "bubbles" || effect === "waves" || effect === "game";
  useEffect(() => {
    if (!behind) return;
    document.documentElement.dataset.libraryBehind = "";
    return () => void delete document.documentElement.dataset.libraryBehind;
  }, [behind]);
  return (
    <>
      {url && (
        <div className="library-background" aria-hidden="true" style={{ opacity: strength }}>
          <img src={url} alt="" style={{ opacity: PICTURE_OPACITY }} />
        </div>
      )}
      {(effect === "bubbles" || effect === "waves") && <Drawn effect={effect} strength={strength} />}
      {effect === "game" && <GameColours strength={strength} />}
    </>
  );
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Bubbles rising and swaying, or a few big slow uneven waves across the middle: drawn on a canvas in the accent colour, about
 * 30 times a second, so nothing in the page restyles. Still with Reduce motion; nothing drawn while the window's hidden.
 */
function Drawn({ effect, strength }: { effect: "bubbles" | "waves"; strength: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const colour = getComputedStyle(el).getPropertyValue("--accent").trim() || "#4c8dff";
    let w = 0;
    let h = 0;
    const size = () => {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      w = innerWidth;
      h = innerHeight;
      el.width = Math.round(w * ratio);
      el.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    size();
    const bubbles = Array.from({ length: 26 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 6 + Math.random() ** 2 * 34,
      rise: 0.012 + Math.random() * 0.025,
      sway: 10 + Math.random() * 30,
      speed: 0.4 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.06 + Math.random() * 0.12,
    }));
    // Three waves, each a band across the middle of the window whose edges swell together, gently: its thickness, two
    // low swells of its own (as parts of the window's height), and how slowly each moves.
    const waves = [
      { mid: 0.44, thick: 0.2, a: 0.035, f: 0.7, s: 0.03, a2: 0.012, f2: 1.6, s2: -0.04, alpha: 0.08 },
      { mid: 0.52, thick: 0.16, a: 0.03, f: 0.9, s: -0.035, a2: 0.01, f2: 2.1, s2: 0.045, alpha: 0.1 },
      { mid: 0.5, thick: 0.1, a: 0.025, f: 0.6, s: 0.04, a2: 0.008, f2: 1.8, s2: -0.03, alpha: 0.12 },
    ];
    const edge = (v: (typeof waves)[number], u: number, s: number, side: number) =>
      (v.mid + (side * v.thick) / 2) * h +
      Math.sin(u * Math.PI * 2 * v.f + s * v.s * 2 * Math.PI) * v.a * h +
      Math.sin(u * Math.PI * 2 * v.f2 + s * v.s2 * 2 * Math.PI + 1.7) * v.a2 * h;
    const draw = (time: number) => {
      const s = time / 1000;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = colour;
      if (effect === "bubbles") {
        for (const b of bubbles) {
          const y = (((b.y - s * b.rise) % 1) + 1) % 1;
          const x = b.x * w + Math.sin(s * b.speed + b.phase) * b.sway;
          ctx.beginPath();
          ctx.arc(x, y * (h + 2 * b.r) - b.r, b.r, 0, Math.PI * 2);
          ctx.globalAlpha = b.alpha;
          ctx.fill();
        }
      } else {
        for (const v of waves) {
          ctx.beginPath();
          for (let x = 0; x <= w + 16; x += 16) ctx.lineTo(x, edge(v, x / w, s, -1));
          for (let x = Math.ceil((w + 16) / 16) * 16; x >= 0; x -= 16) ctx.lineTo(x, edge(v, x / w, s, 1));
          ctx.closePath();
          ctx.globalAlpha = v.alpha;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    let frame = 0;
    let last = 0;
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      if (time - last < 33) return;
      last = time;
      draw(time);
    };
    const resized = () => {
      size();
      draw(performance.now());
    };
    addEventListener("resize", resized);
    if (still()) draw(0);
    else frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("resize", resized);
    };
  }, [effect]);
  return (
    // Made to be as strong at 67% as it was before there was a slider: at 100%, half as strong again.
    <div className="library-background" aria-hidden="true" style={{ opacity: Math.min(1, strength * 1.5) }}>
      <canvas ref={canvas} />
    </div>
  );
}

/** How long the colours stay once the pointer leaves the games, before they slowly go. */
const LINGER = 5000;
/** How long the colours take to fade back to the page's own (app.css's .library-glow). */
const FADE_OUT = 250;

/**
 * The colours of the game under the pointer or the focus, its cover blurred over the whole window. A new one fades in
 * slowly over the last once its picture's ready, which goes only after, so the colours shift from one game to the next
 * with nothing dark between. Off the games for a few seconds, they slowly fade back to neutral. Kept here, so a hover
 * changes this alone.
 */
function GameColours({ strength }: { strength: number }) {
  const [layers, setLayers] = useState<{ src: string; id: number; ready?: true }[]>([]);
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    let now: string | undefined;
    let id = 0;
    let leave: ReturnType<typeof setTimeout> | undefined;
    let clear: ReturnType<typeof setTimeout> | undefined;
    // A card the pointer only passes over on its way doesn't start its colours: they wait till it rests a moment.
    let rest: ReturnType<typeof setTimeout> | undefined;
    const over = (e: Event) => {
      const img = (e.target as Element | null)?.closest?.(".library-tile")?.querySelector<HTMLImageElement>(".card-cover img");
      const src = img?.currentSrc || img?.src;
      clearTimeout(rest);
      if (!src) {
        // Off the games: after a while, back to neutral; then the pictures go too.
        if (now && !leave)
          leave = setTimeout(() => {
            now = undefined;
            setFaded(true);
            clear = setTimeout(() => setLayers([]), FADE_OUT);
          }, LINGER);
        return;
      }
      clearTimeout(leave);
      leave = undefined;
      clearTimeout(clear);
      setFaded(false);
      if (src === now) return;
      rest = setTimeout(() => {
        now = src;
        // On top of all there is, whether they've finished fading in or not, so the colours move on from where they are.
        // A few at most: the lowest, under all the rest, goes first.
        setLayers((l) => [...l, { src, id: ++id }].slice(-5));
      }, 75);
    };
    document.addEventListener("pointerover", over, { passive: true });
    document.addEventListener("focusin", over);
    return () => {
      clearTimeout(leave);
      clearTimeout(clear);
      clearTimeout(rest);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", over);
    };
  }, []);
  return (
    <div className="library-background library-glow" aria-hidden="true" data-faded={faded || undefined} style={{ "--strength": strength } as CSSProperties}>
      {layers.map((layer) => (
        <img
          key={layer.id}
          src={layer.src}
          alt=""
          data-ready={layer.ready ? "" : undefined}
          onLoad={() => setLayers((l) => l.map((x) => (x.id === layer.id ? { ...x, ready: true } : x)))}
          // Faded all the way in: the ones under it are hidden, so they can go. (An animation, not a transition: a cover
          // already loaded is ready before it's first drawn, which would skip a transition.)
          onAnimationEnd={() => setLayers((l) => l.slice(Math.max(0, l.findIndex((x) => x.id === layer.id))))}
        />
      ))}
    </div>
  );
}
