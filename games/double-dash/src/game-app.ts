import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './style.css';
import { Sound, type Sfx } from './audio';
import { CHECK_IN, CO_DRIVER } from '../shared/co-driver';
import type { BackseatAction } from '../shared/protocol';
import { COURSES, isCourse, type CourseId } from './game/course';
import { Hud, type TraceLine } from './game/hud';
import { Input } from './game/input';
import { Kit } from './game/kit';
import type { Race, RaceEvent } from './game/race';
import { Stage, VIEW } from './game/stage';
import { RaceLink, type LinkState, type Seat } from './net/link';
import { VideoLine } from './net/video';

export interface GameOptions {
  /** Without a seat, the game is for one keyboard only. */
  seat: Seat | null;
  course?: CourseId;
  laps?: number;
  autopilot?: boolean;
  /** Shows what a test needs to see. */
  debug?: boolean;
  /** Only in a chat, which can show the app larger. */
  onFullscreen?: () => void;
}
export interface Game { dispose: () => void }

const CHECK_IN_MS = 10_000;
const TRACE_LENGTH = 60;
const callText = (action: BackseatAction) => `${action.tool}${'direction' in action ? ' ' + action.direction : 'side' in action ? ' ' + action.side : ''}`;

const PAGE = `
<div class="stage">
  <canvas class="scene" aria-hidden="true"></canvas>
  <canvas class="hud" role="img" aria-label="Live kart race"></canvas>
  <form class="lobby" aria-label="Race setup">
    <h1>Tandem Turbo</h1>
    <p class="lead">One kart, two seats. You drive. ChatGPT works the items.</p>
    <fieldset class="courses"><legend>Course</legend></fieldset>
    <section class="seat" hidden>
      <h2>Back seat</h2>
      <p class="code-line">Race code <strong class="code"></strong></p>
      <p class="invite"><span class="invite-text"></span> <button type="button" class="copy">Copy</button></p>
      <p class="seat-status"></p>
    </section>
    <button type="submit" class="go">Start race</button>
    <p class="keys"><kbd>←</kbd> <kbd>→</kbd> steer · <kbd>↑</kbd> gas · <kbd>Space</kbd> hold to drift, release to boost<br>
      No ChatGPT? <kbd>1</kbd> fire · <kbd>2</kbd> fire back · <kbd>3</kbd> defend · <kbd>4</kbd> boost · <kbd>5</kbd> swap · <kbd>Q</kbd> <kbd>E</kbd> bash</p>
  </form>
  <div class="after" hidden><button type="button" class="again">Race again</button><button type="button" class="change">Change course</button></div>
  <div class="corner"><button type="button" class="talk" aria-pressed="true" title="Asks Voice to look at the video every 10 seconds">Check-ins on</button><button type="button" class="mute" aria-pressed="false">Sound on</button><button type="button" class="full">Full screen</button></div>
  <p class="spoken" role="status" aria-live="polite"></p>
</div>`;

export async function mountGame(root: HTMLElement, options: GameOptions): Promise<Game> {
  root.innerHTML = PAGE;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const lifetime = new AbortController(), { signal } = lifetime;
  const box = get('.stage'), lobby = get<HTMLFormElement>('.lobby'), after = get('.after'), spoken = get('.spoken'), seatStatus = get('.seat-status');
  // The words on the canvas need their font before the first frame.
  const [kit] = await Promise.all([Kit.load(), ...[600, 700, 800].map(weight => document.fonts.load(`${weight} 20px "Barlow Condensed"`).catch(() => {}))]);

  const stage = new Stage(get<HTMLCanvasElement>('.scene'), kit), hud = new Hud(get<HTMLCanvasElement>('.hud')), input = new Input(box, signal), audio = new Sound();
  let course: CourseId = options.course ?? 'island', race: Race, muted = false, checkIns = true, wasVoice = false;
  let socket: LinkState = 'offline', note = '';
  const trace: TraceLine[] = [];

  const video = new VideoLine(say => { wasVoice = true; say(CO_DRIVER, { brief: true, ttlMs: 60_000 }); showSeat(); });
  // The words and the clock are always the same, so a check-in tells nothing about the race.
  const checkInTimer = setInterval(() => { if (checkIns && race.phase === 'racing') video.say(CHECK_IN, { ttlMs: 4000 }); }, CHECK_IN_MS);

  const link = options.seat && new RaceLink(options.seat, {
    onCommand: ({ id, action }) => {
      const result = race.act(action, 'chatgpt');
      trace.push({ id, call: callText(action), applied: result.applied, rttMs: null, at: seconds() });
      if (trace.length > TRACE_LENGTH) trace.shift();
      return result;
    },
    onSettled: (id, rttMs) => { const line = trace.find(one => one.id === id); if (line) line.rttMs = rttMs; },
    onOffer: offer => video.answer(offer),
    onState: (state, why) => { socket = state; note = why ?? ''; showSeat(); },
  });

  const seconds = () => performance.now() / 1000;
  function showSeat() {
    const live = video.status.live || wasVoice;
    seatStatus.textContent = note || (socket !== 'online' ? 'Connecting…' : live ? 'ChatGPT is connected.' : 'Ready for ChatGPT.');
    seatStatus.dataset.state = socket;
  }
  function say(text: string) { spoken.textContent = text; }

  function sound(event: RaceEvent) {
    const play = (name: Sfx, volume = 1) => audio.play(name, volume);
    switch (event.type) {
      case 'countdown': play('count'); break;
      case 'go': play('go'); audio.startMusic(course); break;
      case 'pickup': play('pickup'); break;
      case 'threat': play('alarm'); break;
      case 'blocked': play('blocked'); break;
      case 'struck': play('crash'); break;
      case 'rival-hit': play('hit', .8); break;
      case 'gate-open': case 'drift-boost': case 'pad': play('boost', .8); break;
      case 'land': play('land'); break;
      case 'rail': play('rail'); break;
      case 'bump': play('land', .6); break;
      case 'place': play(event.gained ? 'up' : 'down', .6); break;
      case 'lap': play(event.last ? 'last-lap' : 'lap'); if (event.last) audio.hurry(); break;
      case 'finish': audio.stopMusic(); play(event.place === 1 ? 'win' : 'finish'); break;
      case 'action': {
        if (!event.result.applied) break;
        const { tool } = event.action;
        play(tool === 'use_boost' ? 'boost' : tool === 'slide_attack' ? 'bash' : event.item === 'slick' ? 'slick' : tool === 'fire_item' || tool === 'drop_defense' ? 'throw' : 'swap');
        break;
      }
    }
  }
  function tell(event: RaceEvent) {
    if (event.type === 'action') say(`${event.actor === 'chatgpt' ? 'ChatGPT' : 'Player 2'}: ${event.label.toLowerCase()}`);
    else if (event.type === 'threat') say('Comet behind');
    else if (event.type === 'finish') say(`You finished in place ${event.place}`);
    else if (event.type === 'go') say('Go');
  }

  function prepare() {
    race = stage.load(course, options.laps);
    race.autopilot = options.autopilot ?? false;
    hud.reset();
    race.on(event => { hud.react(event); sound(event); tell(event); if (event.type === 'finish') setTimeout(() => { if (race.phase === 'finished') { after.hidden = false; input.active = false; } }, 2400); });
    after.hidden = true;
    if (options.debug) (window as unknown as { tandem: object }).tandem = { race, hud, stage, trace, video: video.status };
  }
  function start() {
    if (race.phase === 'finished') prepare();
    if (race.phase !== 'lobby') return;
    lobby.hidden = true; after.hidden = true;
    input.active = true;
    (document.activeElement as HTMLElement | null)?.blur();
    audio.init(); audio.setMuted(muted);
    race.start();
  }

  const courses = get('.courses');
  for (const [id, { name, mood, laps }] of Object.entries(COURSES)) {
    const label = document.createElement('label'), radio = document.createElement('input'), text = document.createElement('span');
    radio.type = 'radio'; radio.name = 'course'; radio.value = id; radio.checked = id === course;
    text.innerHTML = `<b>${name}</b><small>${mood} · ${options.laps ?? laps} laps</small>`;
    label.append(radio, text); courses.append(label);
  }
  courses.addEventListener('change', event => {
    const { value } = event.target as HTMLInputElement;
    if (!isCourse(value) || value === course) return;
    course = value;
    // A new course takes a moment. Let the choice show first.
    requestAnimationFrame(() => setTimeout(() => { if (!signal.aborted) prepare(); }));
  }, { signal });
  lobby.addEventListener('submit', event => { event.preventDefault(); start(); }, { signal });
  get('.again').addEventListener('click', start, { signal });
  get('.change').addEventListener('click', () => { prepare(); lobby.hidden = false; get('.go').focus(); }, { signal });
  input.onStart = () => { if (race.phase === 'lobby' || !after.hidden) start(); };
  input.onBackseat = action => {
    // ChatGPT keeps its seat for the whole race.
    if (race.stats.backseat.calls === 0) race.act(action, 'keyboard');
  };

  if (options.seat) {
    get('.seat').hidden = false;
    get('.code').textContent = options.seat.race;
    const invite = `Join my Tandem Turbo race. The code is ${options.seat.race}.`;
    get('.invite-text').textContent = options.onFullscreen ? 'This chat already has the back seat. Start Voice, and connect the video.' : `Tell ChatGPT: “${invite}”`;
    const copy = get('.copy');
    copy.hidden = options.onFullscreen !== undefined;
    copy.addEventListener('click', () => { navigator.clipboard.writeText(invite).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copy failed'; }); }, { signal });
    showSeat();
  }
  const mute = get('.mute'), talk = get('.talk');
  mute.addEventListener('click', () => { muted = !muted; audio.setMuted(muted); mute.textContent = muted ? 'Sound off' : 'Sound on'; mute.setAttribute('aria-pressed', String(muted)); mute.blur(); }, { signal });
  talk.hidden = !options.seat;
  talk.addEventListener('click', () => { checkIns = !checkIns; talk.textContent = checkIns ? 'Check-ins on' : 'Check-ins off'; talk.setAttribute('aria-pressed', String(checkIns)); talk.blur(); }, { signal });
  get('.full').addEventListener('click', event => {
    (event.currentTarget as HTMLElement).blur();
    if (options.onFullscreen) options.onFullscreen();
    else if (document.fullscreenElement) void document.exitFullscreen(); else void root.requestFullscreen?.().catch(() => {});
  }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) audio.suspend(); else audio.resume(); }, { signal });

  const fit = () => {
    const width = Math.min(root.clientWidth, root.clientHeight * VIEW.width / VIEW.height);
    box.style.width = `${width}px`;
    box.style.setProperty('--unit', `${width / VIEW.width}px`);
  };
  const resize = new ResizeObserver(fit);
  resize.observe(root); fit();

  prepare();
  let last = performance.now(), frame = 0;
  const loop = (now: number) => {
    if (signal.aborted) return;
    frame = requestAnimationFrame(loop);
    // After a stall the race goes on from where it was, and does not jump ahead.
    const dt = Math.min(.1, Math.max(0, (now - last) / 1000)), driver = input.read(dt);
    last = now;
    const steps = Math.max(1, Math.ceil(dt / (1 / 55)));
    for (let i = 0; i < steps; i++) race.step(dt / steps, driver);
    stage.update(dt);
    stage.render();
    const { state } = race.player.kart;
    audio.drive(race.phase === 'racing' ? state : null);
    hud.draw(now / 1000, race, { socket, video: video.status, trace }, race.autopilot ? race.player.kart.input : driver, (runner, height) => stage.spot(runner, height));
    video.show(now, stage.canvas, hud.canvas);
  };
  frame = requestAnimationFrame(loop);

  return {
    dispose() {
      lifetime.abort(); cancelAnimationFrame(frame); clearInterval(checkInTimer); resize.disconnect();
      link?.close(); video.hangUp(); audio.destroy(); stage.dispose(); root.replaceChildren();
    },
  };
}
