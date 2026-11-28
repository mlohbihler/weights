import { route } from './router';
import { History } from './ui/History';
import { Toast } from './ui/Toast';
import { UpdateBanner } from './ui/UpdateBanner';
import { WorkoutPage } from './ui/WorkoutPage';
import { formatVersion } from './version';

export function App() {
  const r = route.value;
  return (
    <div class="app">
      <UpdateBanner />
      {r.name === 'history' && (
        <header class="app-header">
          <h1>Weights</h1>
        </header>
      )}
      <main class="content">
        {r.name === 'history' && <History />}
        {/* One element for both routes: a new workout's URL changes on its first save,
            and the page must stay mounted to keep the draft. */}
        {(r.name === 'workout' || r.name === 'newWorkout') && (
          <WorkoutPage id={r.name === 'workout' ? r.id : undefined} />
        )}
        {r.name === 'notFound' && (
          <section class="empty">
            <h2>Page not found</h2>
            <a class="button" href="#/">
              Back to workouts
            </a>
          </section>
        )}
      </main>
      <Toast />
      {r.name === 'history' && (
        <footer class="version">{formatVersion(__APP_VERSION__, new Date(__BUILT_AT__))}</footer>
      )}
    </div>
  );
}
