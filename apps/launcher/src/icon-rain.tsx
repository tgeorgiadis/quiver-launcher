/**
 * A little surprise: the player's installed apps' icons falling from the top of the window to the bottom, turning as
 * they go, then gone. Five clicks on the version number in Settings (update.tsx) start it.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { tinySource } from "@quiverlauncher/ui";
import { useLauncher } from "./store";

/** How long the last icon takes to be gone, in ms: the longest delay and fall below. */
const LASTS = 6500;

export function IconRain({ onDone }: { onDone: () => void }) {
  const { installs, catalog } = useLauncher();
  // Read once, as it starts: each icon's place, size, when it starts and how fast and how far it turns.
  const [drops] = useState(() => {
    const icons = Object.keys(installs).flatMap((id) => {
      const entry = catalog[id];
      const src = entry?.artwork ?? entry?.libraryArt?.logo;
      // A low-resolution copy of each, where there is one: a full-size picture shrunk to an icon cost far more to draw.
      return src ? [tinySource(src)] : [];
    });
    if (!icons.length) return [];
    // Enough to fill the window, a few apps' icons more than once, but not so many it costs a lot to draw.
    const count = Math.max(14, Math.min(28, icons.length * 2));
    return Array.from({ length: count }, (_, i) => ({
      src: icons[i % icons.length],
      left: Math.random() * 96,
      size: 36 + Math.random() * 36,
      delay: Math.random() * 2500,
      fall: 2500 + Math.random() * 1500,
      turn: (Math.random() - 0.5) * 720,
    }));
  });
  useEffect(() => {
    const done = setTimeout(onDone, drops.length ? LASTS : 0);
    return () => clearTimeout(done);
  }, [drops, onDone]);
  return createPortal(
    <div className="icon-rain" aria-hidden="true">
      {drops.map((d, i) => (
        <img
          key={i}
          src={d.src}
          decoding="async"
          alt=""
          style={{ left: `${d.left}%`, width: d.size, height: d.size, animationDelay: `${d.delay}ms`, animationDuration: `${d.fall}ms`, "--turn": `${d.turn}deg` } as CSSProperties}
        />
      ))}
    </div>,
    document.body,
  );
}
