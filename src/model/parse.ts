/** Parsing of the text the user types into numeric fields. All return null when incomplete or invalid. */

/** Positive whole number of reps. */
export function parseReps(s: string): number | null {
  const t = s.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

/** Non-negative amount such as a weight or level. Accepts "," as the decimal separator. */
export function parseAmount(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  return Number(t);
}

/**
 * Duration in seconds. Accepts plain seconds ("90"), "m:ss" ("1:30", "12:05")
 * and "h:mm:ss" ("1:02:03"). "." also works as the separator ("1.30" = 1:30), since
 * phone number pads have "." but not ":". Returns null for anything else, including 0.
 */
export function parseDuration(s: string): number | null {
  const t = s.trim().replace(/\./g, ':');
  let seconds: number;
  if (/^\d+$/.test(t)) {
    seconds = Number(t);
  } else {
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) return null;
    const h = m[1] === undefined ? 0 : Number(m[1]);
    const min = Number(m[2]);
    const sec = Number(m[3]);
    if (sec >= 60 || (m[1] !== undefined && min >= 60)) return null;
    seconds = h * 3600 + min * 60 + sec;
  }
  return seconds > 0 ? seconds : null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 90 → "1:30", 3723 → "1:02:03". */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}
