import './style.css';
import { Game } from './core/Game.js';

const container = document.getElementById('app');
const game = new Game(container);
game.init().catch((err) => {
  console.error(err);
  container.innerHTML = `<pre style="color:#f88;padding:20px">Failed to start: ${err.message}</pre>`;
});
// Exposed for debugging in the browser console only.
window.__game = game;
