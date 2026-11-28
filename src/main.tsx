import { render } from 'preact';
import { App } from './app';
import { startPwa } from './pwa';
import './styles/base.css';
import './styles/components.css';

const root = document.getElementById('app');
if (!root) throw new Error('#app element missing');

render(<App />, root);

if (import.meta.env.DEV) void import('./dev/seed');
else startPwa();
