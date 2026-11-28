import type { ExerciseName } from './types';
import { nameKey } from './validate';

/**
 * Suggestions for the exercise name combo box. `names` is already most recently used
 * first. With an empty query, the most recent names are returned. Otherwise names that
 * start with the query come first, then names containing it, each group keeping recency
 * order. Matching ignores case and extra spaces.
 */
export function filterNames(
  names: readonly ExerciseName[],
  query: string,
  limit = 8,
): ExerciseName[] {
  const q = nameKey(query);
  if (!q) return names.slice(0, limit);
  const starts: ExerciseName[] = [];
  const contains: ExerciseName[] = [];
  for (const n of names) {
    if (n.key.startsWith(q)) starts.push(n);
    else if (n.key.includes(q)) contains.push(n);
  }
  return [...starts, ...contains].slice(0, limit);
}

/**
 * Splits a name around the first match of the query, for highlighting:
 * ("Chest press", "press") → ["Chest ", "press", ""]. No match → [name, "", ""].
 */
export function splitMatch(name: string, query: string): [string, string, string] {
  const q = query.trim().toLowerCase();
  const i = q ? name.toLowerCase().indexOf(q) : -1;
  if (i < 0) return [name, '', ''];
  return [name.slice(0, i), name.slice(i, i + q.length), name.slice(i + q.length)];
}
