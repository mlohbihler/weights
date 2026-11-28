import { formatVersion } from './version';

export function App() {
  return (
    <main class="placeholder">
      <h1>Weights</h1>
      <p>Workout log — coming soon.</p>
      <p class="version">{formatVersion(__APP_VERSION__, new Date(__BUILT_AT__))}</p>
    </main>
  );
}
