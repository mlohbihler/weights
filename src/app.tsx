import { route } from './router';
import { History } from './ui/History';
import { WorkoutPage } from './ui/WorkoutPage';
import { formatVersion } from './version';

export function App() {
  const r = route.value;
  return (
    <div class="app">
      {r.name === 'history' && (
        <header class="app-header">
          <h1>Weights</h1>
        </header>
      )}
      <main class="content">
        {r.name === 'history' && <History />}
        {r.name === 'workout' && <WorkoutPage key={r.id} id={r.id} />}
        {r.name === 'newWorkout' && (
          <section class="empty">
            <h2>New workout</h2>
            <p>The workout editor arrives in the next milestone.</p>
            <a class="button" href="#/">
              Back to workouts
            </a>
          </section>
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
      {r.name === 'history' && (
        <footer class="version">{formatVersion(__APP_VERSION__, new Date(__BUILT_AT__))}</footer>
      )}
    </div>
  );
}
