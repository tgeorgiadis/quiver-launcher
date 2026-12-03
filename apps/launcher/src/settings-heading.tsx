/**
 * A part of Settings' heading: its icon, its name, and under the name what's in it: a short line while the part is
 * folded, a fuller one while it's open, both above the line under the heading (app.css). The folding is
 * settings-page.tsx's useFolding.
 */
import type { ReactNode } from "react";

/**
 * A setting's text: its short name (three words or so), and under it, smaller and softer, a line saying more. For a
 * switch's or a dropdown's row, beside its control (app.css).
 */
export function OptionText({ name, description }: { name: ReactNode; description?: ReactNode }) {
  return (
    <span className="option-text">
      <span className="option-name">{name}</span>
      {description && <span className="option-description">{description}</span>}
    </span>
  );
}

/** A group's title within a part: its icon, its name, and a line on to the part's edge, over the settings in it (app.css). */
export function SettingsGroup({ icon, title }: { icon: ReactNode; title: ReactNode }) {
  return (
    <div className="settings-group-title">
      {icon}
      <span>{title}</span>
    </div>
  );
}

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
