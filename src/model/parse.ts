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
 * Duration in seconds, typed on a phone's number pad, which has no ":".
 * - 1–2 digits are whole minutes: "5" = 5:00, "45" = 45:00.
 * - 3–6 digits are read from the right, like a microwave: the last two are seconds, the
 *   two before minutes, then hours: "500" = 5:00, "130" = 1:30, "1230" = 12:30,
 *   "10000" = 1:00:00.
 * - "m:ss" ("1:30") and "h:mm:ss" ("1:02:03"), with "." or "," also accepted as the
 *   separator ("1.30", "1,30"), for keypads that show one of those.
 * Returns null for anything else, including 0 and seconds or minutes of 60 or more.
 */
export function parseDuration(s: string): number | null {
  const t = s.trim().replace(/[.,]/g, ':');
  let seconds: number;
  if (/^\d{1,2}$/.test(t)) {
    seconds = Number(t) * 60;
  } else if (/^\d{3,6}$/.test(t)) {
    const n = t.length;
    const sec = Number(t.slice(n - 2));
    const min = Number(t.slice(Math.max(0, n - 4), n - 2));
    const h = n > 4 ? Number(t.slice(0, n - 4)) : 0;
    if (sec >= 60 || (n > 4 && min >= 60)) return null;
    seconds = h * 3600 + min * 60 + sec;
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

/**
 * A HIIT time in seconds. Plain digits are always seconds ("45" = 0:45, "130" = 2:10);
 * "m:ss" (as times are shown) also works, with "." or "," as the separator.
 */
export function parseHiitTime(s: string): number | null {
  const t = s.trim();
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n > 0 ? n : null;
  }
  return /[:.,]/.test(t) ? parseDuration(t) : null;
}

/** A HIIT distance: a number more than 0, with no unit. */
export function parseHiitDistance(s: string): number | null {
  const n = parseAmount(s);
  return n !== null && n > 0 ? n : null;
}

/**
 * A HIIT set's time and distance as typed: each parsed, or undefined when left empty.
 * Null if either is filled in but not valid, or both are empty (a set needs one of them).
 */
export function parseHiitEffort(
  time: string,
  distance: string,
): { seconds?: number; distance?: number } | null {
  const seconds = time.trim() ? parseHiitTime(time) : undefined;
  const far = distance.trim() ? parseHiitDistance(distance) : undefined;
  if (seconds === null || far === null || (seconds === undefined && far === undefined)) return null;
  return {
    ...(seconds !== undefined ? { seconds } : {}),
    ...(far !== undefined ? { distance: far } : {}),
  };
}
