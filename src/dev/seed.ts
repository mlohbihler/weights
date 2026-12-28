/**
 * Dev-only helpers, loaded by main.tsx only when import.meta.env.DEV, so they never
 * ship. In the browser console: await seedWorkouts(500); await clearWorkouts();
 */
import { getDb } from '../db/instance';
import { saveWorkout } from '../db/workouts';
import { localDate } from '../model/time';
import type { Exercise } from '../model/types';

const LIFTS = ['Chest press', 'Lat pulldown', 'Shoulder press', 'Leg press', 'Seated row', 'Squat'];

function rand(n: number): number {
  return Math.floor(Math.random() * n);
}

async function seedWorkouts(count = 200): Promise<void> {
  const db = await getDb();
  const today = new Date();
  for (let i = 0; i < count; i++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i * 2 - rand(2));
    const start = 6 * 60 + rand(14 * 60);
    const startTime = `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`;
    const end = Math.min(start + 40 + rand(50), 23 * 60 + 59);
    const endTime = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
    let t = day.getTime() + start * 60_000;
    const exercises: Exercise[] = [...LIFTS]
      .sort(() => Math.random() - 0.5)
      .slice(0, 3 + rand(2))
      .map((name) => {
        const weight = 40 + rand(15) * 5;
        return {
          id: crypto.randomUUID(),
          name,
          type: 'weights',
          unit: 'kg',
          sets: Array.from({ length: 3 + rand(2) }, () => {
            const startedAt = (t += 90_000 + rand(60_000));
            const endedAt = (t += 30_000 + rand(30_000));
            return { startedAt, endedAt, segments: [{ reps: 8 + rand(5), weight }] };
          }),
        };
      });
    exercises.push({
      id: crypto.randomUUID(),
      name: 'Step machine',
      type: 'cardio',
      metric: 'level',
      intervals: [
        { seconds: 90, value: 10 },
        { seconds: 150, value: 11 },
      ],
    });
    // The most recent workout is left in progress.
    await saveWorkout(db, {
      id: crypto.randomUUID(),
      date: localDate(day),
      startTime,
      ...(i === 0 ? {} : { endTime, endedAt: day.getTime() + end * 60_000 }),
      exercises,
    });
  }
  console.info(`Seeded ${count} workouts; reload to see them.`);
}

async function clearWorkouts(): Promise<void> {
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
  await db.clear('locations');
  console.info('Cleared; reload.');
}

Object.assign(window, { seedWorkouts, clearWorkouts });
