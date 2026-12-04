/**
 * The launcher's small sounds: a soft tick as a card is picked, by the pointer or a controller. Made on the spot (Web
 * Audio), no file; quiet, and nothing before the player's first click or key, which a browser won't let make a sound.
 */
let audio: AudioContext | null = null;
/** Settings → Sounds → Selection tick turned off. */
let off = false;
export const setUiSounds = ({ selectionSoundOff }: { selectionSoundOff?: boolean }) => void (off = Boolean(selectionSoundOff));

export function tick() {
  if (off) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    if (audio.state !== "running") return;
    const now = audio.currentTime;
    const tone = audio.createOscillator();
    const level = audio.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(2200, now);
    tone.frequency.exponentialRampToValueAtTime(1400, now + 0.03);
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(0.06, now + 0.002);
    level.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    tone.connect(level).connect(audio.destination);
    tone.start(now);
    tone.stop(now + 0.05);
  } catch {
    // No sound where there's no audio: nothing else changes.
  }
}
