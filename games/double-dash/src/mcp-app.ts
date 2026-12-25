import { App } from '@modelcontextprotocol/ext-apps';
import { SOURCE_ID } from '../shared/protocol';
import { mountGame, type Game } from './game-app';
import { isCourse } from './game/course';

const root = document.getElementById('app')!;
const app = new App({ name: 'Tandem Turbo', version: '1.0.0' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: false });
let game: Game | undefined, opened = '';

/**
 * ChatGPT has no `realtime` support of its own. A browser extension adds it, and offers to connect Voice to this race.
 * The first message has no secret, so any host may read it. The second has the driver's key, so only ChatGPT's page may.
 */
function offerVideo(origin: string, race: string, key: string) {
  window.parent.postMessage({ __mcpRealtime: true, type: 'realtime/ready', sourceId: SOURCE_ID }, '*');
  try {
    window.top?.postMessage({ __mcpRealtime: true, type: 'realtime/request-open', relay: false, serverUrl: `${origin}/mcp`, channelId: SOURCE_ID, params: { race, key } }, 'https://chatgpt.com');
  } catch { /* Not in ChatGPT. */ }
}
// The extension's message to Voice can move the keyboard to the chat, while the driver holds the throttle.
window.addEventListener('message', ({ source, origin, data }) => {
  if (source === window.top && origin === 'https://chatgpt.com' && data?.__mcpRealtime === true && data.type === 'realtime/focus') window.focus();
});

async function toggleFullscreen() {
  const mode = app.getHostContext()?.displayMode === 'fullscreen' ? 'inline' : 'fullscreen';
  await app.requestDisplayMode({ mode }).catch(() => {});
}
function followMode() {
  const { displayMode, containerDimensions } = app.getHostContext() ?? {};
  document.documentElement.dataset.mode = displayMode ?? 'inline';
  const tall = containerDimensions && 'height' in containerDimensions ? containerDimensions.height : undefined;
  document.documentElement.style.setProperty('--host-height', displayMode === 'fullscreen' && tall ? `${tall}px` : '100vh');
}

app.onhostcontextchanged = followMode;
app.ontoolresult = result => {
  const meta = result._meta as { origin?: unknown; race?: unknown; key?: unknown; track?: unknown; laps?: unknown } | undefined;
  if (!meta || typeof meta.origin !== 'string' || typeof meta.race !== 'string' || typeof meta.key !== 'string' || meta.race === opened) return;
  opened = meta.race;
  game?.dispose();
  const { origin, race, key } = meta as { origin: string; race: string; key: string };
  mountGame(root, {
    seat: { origin, race, key }, course: isCourse(meta.track) ? meta.track : undefined, laps: typeof meta.laps === 'number' ? meta.laps : undefined,
    onFullscreen: () => { void toggleFullscreen(); },
  }).then(mounted => { game = mounted; offerVideo(origin, race, key); }, error => {
    console.error(error);
    root.innerHTML = '<p class="broken">This view could not start 3D. Open the race in a browser window instead.</p>';
  });
};
app.onteardown = async () => { game?.dispose(); game = undefined; return {}; };
await app.connect();
followMode();
// The picture is 16:9, and an inline app has the width of the chat.
const report = () => { void app.sendSizeChanged({ width: document.documentElement.clientWidth, height: Math.round(document.documentElement.clientWidth * 9 / 16) }).catch(() => {}); };
new ResizeObserver(report).observe(document.documentElement);
