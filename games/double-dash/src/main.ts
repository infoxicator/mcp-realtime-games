import { mountGame } from './game-app';
import { isCourse } from './game/course';
import type { Seat } from './net/link';

const params = new URLSearchParams(location.search), root = document.getElementById('app')!;
const SAVED = 'tandem-turbo-seat';

/** A reload keeps the race code, so ChatGPT does not have to join again. */
async function takeSeat(): Promise<Seat | null> {
  const { origin } = location;
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVED) ?? 'null') as { race: string; key: string; at: number } | null;
    if (saved && Date.now() - saved.at < 2.5 * 60 * 60_000) return { origin, race: saved.race, key: saved.key };
  } catch { /* Private windows may block the storage. */ }
  try {
    const response = await fetch('/api/races', { method: 'POST' });
    if (!response.ok) return null;
    const { race, key } = await response.json() as { race: string; key: string };
    try { sessionStorage.setItem(SAVED, JSON.stringify({ race, key, at: Date.now() })); } catch { /* See above. */ }
    return { origin, race, key };
  } catch { return null; }
}

const course = params.get('course'), laps = Number(params.get('laps'));
mountGame(root, {
  seat: await takeSeat(), course: isCourse(course) ? course : undefined, laps: laps >= 1 && laps <= 9 ? Math.floor(laps) : undefined,
  autopilot: params.get('autopilot') === '1', debug: params.get('debug') === '1',
}).catch(error => {
  console.error(error);
  root.innerHTML = '<p class="broken">This browser could not start the 3D view. Turn on hardware acceleration, or try another browser.</p>';
});
