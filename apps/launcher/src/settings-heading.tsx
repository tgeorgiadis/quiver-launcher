/**
 * A part of Settings' heading: its icon, its name, and under the name what's in it: a short line while the part is
 * folded, a fuller one while it's open, both above the line under the heading (app.css). The folding is
 * settings-page.tsx's useFolding.
 */
import type { ReactNode } from "react";

/** A thin line between groups of settings in one part (app.css). */
export const SettingsDivider = () => <hr className="settings-divider" />;

export function SettingsHeading({ icon, title, summary, details }: { icon: ReactNode; title: ReactNode; summary: string; details: string }) {
  return (
    <h3>
      {icon}
      <span className="heading-text">
        <span className="heading-title">{title}</span>
        <span className="heading-summary">{summary}</span>
        <span className="heading-details">{details}</span>
      </span>
    </h3>
  );
}
