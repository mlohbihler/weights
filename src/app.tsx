import { useEffect } from 'preact/hooks';
import { backUpSoon } from './backup/backup';
import { route } from './router';
import { History } from './ui/History';
import { Settings } from './ui/Settings';
import { Toast } from './ui/Toast';
import { UpdateBanner } from './ui/UpdateBanner';
import { WorkoutPage } from './ui/WorkoutPage';

export function App() {
  const r = route.value;
  // On opening the app, and on coming back to the list from a workout or from Settings.
  const onList = r.name === 'history';
  useEffect(backUpSoon, [onList]);
  // One that couldn't be made offline.
  useEffect(() => {
    window.addEventListener('online', backUpSoon);
    return () => window.removeEventListener('online', backUpSoon);
  }, []);
  return (
    <div class="app">
      <UpdateBanner />
      <main class="content">
        {r.name === 'history' && <History />}
        {/* One element for both routes: a new workout's URL changes on its first save,
            and the page must stay mounted to keep the draft. */}
        {(r.name === 'workout' || r.name === 'newWorkout') && (
          <WorkoutPage id={r.name === 'workout' ? r.id : undefined} />
        )}
        {r.name === 'settings' && <Settings />}
        {r.name === 'notFound' && (
          <section class="empty">
            <h1>Page not found</h1>
            <a class="button" href="#/">
              Back to workouts
            </a>
          </section>
        )}
      </main>
      <Toast />
    </div>
  );
}
