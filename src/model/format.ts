import { formatDuration } from './parse';
import { elapsedMinutes, formatElapsed } from './time';
import type { Workout, WorkoutData } from './types';

/** 'YYYY-MM-DD' as a local Date (midnight). */
function parseDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
}

/** "Fri 27 Nov" (in the user's locale). */
export function formatDay(date: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(parseDate(date));
}

/** "November 2026" (in the user's locale). */
export function formatMonth(date: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
    parseDate(date),
  );
}

/** "18:00–19:12 · 1h 12m", or just "18:00" while in progress. */
export function formatTimeRange(w: Pick<WorkoutData, 'startTime' | 'endTime'>): string {
  if (!w.endTime) return w.startTime;
  return `${w.startTime}–${w.endTime} · ${formatElapsed(elapsedMinutes(w.startTime, w.endTime))}`;
}

/** One line per workout: "Chest press 4×, Step machine 5:00". */
export function summarizeWorkout(w: Pick<WorkoutData, 'exercises'>): string {
  return w.exercises
    .map((e) => {
      if (e.type === 'weights') return e.sets.length > 0 ? `${e.name} ${e.sets.length}×` : e.name;
      const seconds = e.intervals.reduce((sum, i) => sum + i.seconds, 0);
      return seconds > 0 ? `${e.name} ${formatDuration(seconds)}` : e.name;
    })
    .join(', ');
}

export interface MonthGroup {
  /** 'YYYY-MM' */
  key: string;
  workouts: Workout[];
}

/** Groups an already-sorted (newest first) list into consecutive months. */
export function groupByMonth(workouts: Workout[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const w of workouts) {
    const key = w.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.workouts.push(w);
    else groups.push({ key, workouts: [w] });
  }
  return groups;
}
