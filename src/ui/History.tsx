import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import type { WorkoutOrderKey } from '../db/schema';
import { listWorkoutsPage } from '../db/workouts';
import {
  formatDay,
  formatMonth,
  formatTimeRange,
  groupByMonth,
  summarizeWorkout,
} from '../model/format';
import type { Location, Workout } from '../model/types';
import { Icon } from './Icon';
import { PageHeader } from './PageHeader';

/** Start loading the next page when the end of the list is this close to the viewport. */
const PRELOAD_MARGIN_PX = 600;

type Status = 'loading' | 'idle' | 'done' | 'error';

export function History() {
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [locations, setLocations] = useState<ReadonlyMap<string, Location>>(new Map());
  const [status, setStatus] = useState<Status>('loading');
  const next = useRef<WorkoutOrderKey | undefined>(undefined);
  const busy = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus('loading');
    try {
      const db = await getDb();
      const [page, places] = await Promise.all([
        listWorkoutsPage(db, next.current ? { after: next.current } : {}),
        db.getAll('locations'),
      ]);
      setLocations(new Map(places.map((l) => [l.id, l])));
      next.current = page.next;
      setWorkouts((prev) => [...prev, ...page.workouts]);
      setStatus(page.next ? 'idle' : 'done');
    } catch (e) {
      console.error(e);
      setStatus('error');
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    void loadMore();
  }, [loadMore]);

  // Infinite scroll: load the next page when the sentinel nears the viewport.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || status !== 'idle') return;
    const nearViewport = () => el.getBoundingClientRect().top < innerHeight + PRELOAD_MARGIN_PX;
    // A short first page may not fill the screen, so the observer would never fire.
    if (nearViewport()) {
      void loadMore();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { rootMargin: `${PRELOAD_MARGIN_PX}px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [status, loadMore]);

  const header = (
    <PageHeader title="Weights" large>
      <a class="icon-button" href="#/settings" aria-label="Settings">
        <Icon name="settings" />
      </a>
    </PageHeader>
  );

  if (status === 'done' && workouts.length === 0) {
    return (
      <>
        {header}
        <section class="empty">
          <h2>No workouts yet</h2>
          <p>Your workouts will be listed here, newest first.</p>
          <a class="button primary" href="#/workout/new">
            Start your first workout
          </a>
        </section>
      </>
    );
  }

  return (
    <>
      {header}
      <section class="history" aria-busy={status === 'loading'}>
        {groupByMonth(workouts).map((group) => (
          <section key={group.key} class="month" aria-label={formatMonth(`${group.key}-01`)}>
            <h2 class="month-title">{formatMonth(`${group.key}-01`)}</h2>
            <ul class="cards">
              {group.workouts.map((w) => (
                <li key={w.id}>
                  <WorkoutCard workout={w} location={locations.get(w.locationId ?? '')} />
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div ref={sentinel} class="sentinel" aria-hidden="true" />
        {status === 'loading' && <p class="status delayed">Loading…</p>}
        {status === 'error' && (
          <p class="status error">
            Couldn't load workouts.{' '}
            <button type="button" class="link" onClick={() => void loadMore()}>
              Try again
            </button>
          </p>
        )}
      </section>
      <a class="fab" href="#/workout/new">
        <Icon name="plus" size={20} /> New workout
      </a>
    </>
  );
}

function WorkoutCard({
  workout: w,
  location,
}: {
  workout: Workout;
  location: Location | undefined;
}) {
  const summary = summarizeWorkout(w);
  return (
    <a class="card" href={`#/workout/${w.id}`}>
      <div class="card-top">
        <span class="card-day">
          {formatDay(w.date)}
          {location && <span class="card-location"> · {location.name}</span>}
        </span>
        <span class="card-time">
          {formatTimeRange(w)}
          {!w.endTime && <span class="badge">In progress</span>}
        </span>
      </div>
      <p class="card-summary">{summary || 'No exercises'}</p>
    </a>
  );
}
