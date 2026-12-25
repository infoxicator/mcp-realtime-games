import type { BackseatAction } from '../../shared/protocol';
import { ITEM_NAMES, THREAT_S, credits, type Actor, type Item, type Race, type RaceEvent } from './race';
import { MIRROR, VIEW } from './stage';

const AMBER = '#ffb02e', CYAN = '#25e0ff', RED = '#ff3040', INK = '#0b1220', PAPER = '#f5f9ff', MUTED = '#a9b8cc';
const PANEL = 'rgba(8,14,26,.8)';
const ITEM_CSS: Record<Item, string> = { comet: '#ff4fa0', bouncer: '#8be04e', slick: '#9d80ff', boost: '#ff8a2a' };
const ORDINAL = ['', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH'];

export const ACTOR_NAMES: Record<Actor, string> = { chatgpt: 'ChatGPT', keyboard: 'P2 keys' };

/** One command on its way: from the WebSocket to the ACK that the server confirmed. */
export interface TraceLine { id: string; call: string; applied: boolean; rttMs: number | null; at: number }
export interface LinkView {
  socket: 'offline' | 'connecting' | 'online';
  video: { live: boolean; fps: number; kbps: number };
  trace: TraceLine[];
}

type Button = 'fire' | 'drop' | 'boost' | 'left' | 'swap' | 'right';
const BUTTONS: Array<{ id: Button; label: string }> = [
  { id: 'fire', label: 'FIRE FWD' }, { id: 'drop', label: 'DROP BACK' }, { id: 'boost', label: 'BOOST' },
  { id: 'left', label: 'BASH L' }, { id: 'swap', label: 'SWAP' }, { id: 'right', label: 'BASH R' },
];
function buttonsOf(action: BackseatAction): Button[] {
  switch (action.tool) {
    case 'fire_item': return [action.direction === 'forward' ? 'fire' : 'drop'];
    case 'drop_defense': return ['drop'];
    case 'use_boost': return ['boost'];
    case 'swap_items': return ['swap'];
    case 'slide_attack': return [action.side];
    case 'check_link': return BUTTONS.map(({ id }) => id);
  }
}

interface Callout { text: string; born: number; good: boolean }
interface Banner { text: string; color: string; born: number }
export interface DriverView { steer: number; throttle: number; brake: boolean }

const LIT_S = .95;
const CALLOUT_S = 2;
const BANNER_S = 1.7;

/** Everything drawn over the 3D picture. It is one canvas, so that the back seat's video holds exactly the same. */
export class Hud {
  private readonly context: CanvasRenderingContext2D;
  private readonly scale: number;
  private now = 0;
  private readonly lit = new Map<Button, { at: number; good: boolean }>();
  private callouts: Callout[] = [];
  private banners: Banner[] = [];
  private flash: { color: string; at: number } = { color: '', at: -9 };
  private hits: Array<{ runner: number; text: string; at: number }> = [];
  private count: { text: string; at: number } | null = null;
  private pickupAt = -9;
  private finishedAt = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.scale = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = VIEW.width * this.scale; canvas.height = VIEW.height * this.scale;
    this.context = canvas.getContext('2d')!;
  }

  reset() { this.lit.clear(); this.callouts = []; this.banners = []; this.hits = []; this.count = null; this.flash = { color: '', at: -9 }; this.pickupAt = -9; }
  /** What the controller shows now. For tests. */
  get litButtons() { return [...this.lit].filter(([, { at }]) => this.now - at < LIT_S).map(([id]) => id); }

  react(event: RaceEvent) {
    const banner = (text: string, color: string) => { this.banners = [...this.banners.slice(-1), { text, color, born: this.now }]; };
    switch (event.type) {
      case 'action':
        for (const button of buttonsOf(event.action)) this.lit.set(button, { at: this.now, good: event.result.applied });
        this.callouts = [...this.callouts.slice(-2), { text: `${ACTOR_NAMES[event.actor]} · ${event.label}`, born: this.now, good: event.result.applied }];
        break;
      case 'countdown': this.count = { text: String(event.left), at: this.now }; break;
      case 'go': this.count = { text: 'GO!', at: this.now }; break;
      case 'pickup': this.pickupAt = this.now; break;
      case 'blocked': banner('BLOCKED!', CYAN); this.flash = { color: '37,224,255', at: this.now }; break;
      case 'evaded': banner('OUTRUN!', AMBER); break;
      case 'struck': banner('WE GOT HIT', RED); this.flash = { color: '255,48,64', at: this.now }; break;
      case 'rival-hit': this.hits.push({ runner: event.runner, text: event.stolen ? `STOLE ${ITEM_NAMES[event.stolen]}` : event.by === 'bash' ? 'BASHED!' : 'HIT!', at: this.now }); break;
      case 'gate-open': banner('SHORTCUT!', CYAN); break;
      case 'drift-boost': banner('DRIFT BOOST', AMBER); break;
      case 'lap': banner(event.last ? 'FINAL LAP' : `LAP ${event.lap}`, PAPER); break;
      case 'finish': this.finishedAt = this.now; break;
    }
  }

  // --- Drawing ---------------------------------------------------------------------------------------------------

  private font(size: number, weight = 700) { this.context.font = `${weight} ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`; }
  private text(value: string, x: number, y: number, size: number, color = PAPER, align: CanvasTextAlign = 'left', weight = 700) {
    this.font(size, weight);
    this.context.textAlign = align; this.context.textBaseline = 'middle'; this.context.fillStyle = color;
    this.context.fillText(value, x, y);
  }
  /** For words that lie directly on the 3D picture. */
  private loud(value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left') {
    const { context } = this;
    this.font(size, 800);
    context.textAlign = align; context.textBaseline = 'middle'; context.lineJoin = 'round';
    context.lineWidth = Math.max(5, size * .16); context.strokeStyle = INK; context.strokeText(value, x, y);
    context.fillStyle = color; context.fillText(value, x, y);
  }
  private panel(x: number, y: number, width: number, height: number, fill = PANEL, stroke?: string, line = 3, radius = 12) {
    const { context } = this;
    context.beginPath(); context.roundRect(x, y, width, height, radius);
    context.fillStyle = fill; context.fill();
    if (stroke) { context.strokeStyle = stroke; context.lineWidth = line; context.stroke(); }
  }

  draw(now: number, race: Race, link: LinkView, driver: DriverView, spot: (runner: Race['player'], height?: number) => { x: number; y: number } | null) {
    const { context } = this;
    this.now = now;
    context.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    context.clearRect(0, 0, VIEW.width, VIEW.height);
    if (race.phase === 'finished' && now - this.finishedAt > 2.2) { this.drawCredits(race, link); return; }
    if (race.phase !== 'lobby') {
      this.drawSpeed(race);
      this.drawEdges(race);
      this.drawMirror(race);
      this.drawItems(race);
      this.drawPlace(race);
      this.drawDriver(race, driver);
      this.drawSides(race);
      this.drawWarning(race);
      this.drawHits(race, spot);
    }
    this.drawController(race);
    this.drawLink(link);
    this.drawCallouts(race, spot);
    this.drawBanners();
  }

  /** Lines from the edge of the picture, while the kart is faster than its engine. */
  private drawSpeed(race: Race) {
    const { context } = this, { state } = race.player.kart, strength = Math.min(1, Math.max(0, (state.speed - 33) / 11));
    if (strength < .05 || race.phase !== 'racing') return;
    context.fillStyle = `rgba(255,255,255,${.5 * strength})`;
    const beat = Math.floor(this.now * 24);
    for (let i = 0; i < 26; i++) {
      const wild = Math.sin((i + 1) * 91.7 + beat * 37.3) * 43758.5, share = wild - Math.floor(wild), turn = (i + share) / 26 * Math.PI * 2, near = 470 + share * 170, x = Math.cos(turn), y = Math.sin(turn), wide = 1.5 + share * 3;
      context.beginPath(); context.moveTo(VIEW.width / 2 + x * near, 340 + y * near * .62); context.lineTo(VIEW.width / 2 + x * 900 - y * wide, 340 + y * 560 + x * wide); context.lineTo(VIEW.width / 2 + x * 900 + y * wide, 340 + y * 560 - x * wide); context.fill();
    }
  }

  private drawEdges(race: Race) {
    const { context } = this, age = this.now - this.flash.at;
    const glow = (rgb: string, strength: number) => {
      const fade = context.createRadialGradient(VIEW.width / 2, VIEW.height / 2, 330, VIEW.width / 2, VIEW.height / 2, 760);
      fade.addColorStop(0, `rgba(${rgb},0)`); fade.addColorStop(1, `rgba(${rgb},${strength})`);
      context.fillStyle = fade; context.fillRect(0, 0, VIEW.width, VIEW.height);
    };
    if (race.threat && !race.guard) glow('255,48,64', .5 + .25 * Math.sin(this.now * 9));
    if (age < .7) glow(this.flash.color, .8 * (1 - age / .7));
  }

  private drawMirror({ threat }: Race) {
    const { context } = this, { x, y, width, height } = MIRROR;
    context.lineWidth = 6; context.strokeStyle = threat ? RED : INK;
    context.beginPath(); context.roundRect(x - 2, y - 2, width + 4, height + 4, 12); context.stroke();
    context.lineWidth = 2; context.strokeStyle = threat ? '#ffd0d4' : MUTED;
    context.beginPath(); context.roundRect(x - 2, y - 2, width + 4, height + 4, 12); context.stroke();
    this.panel(x + width / 2 - 37, y + height - 6, 74, 22, INK, undefined, 0, 6);
    this.text('BEHIND', x + width / 2, y + height + 6, 18, MUTED, 'center');
  }

  private drawItems({ ready, spare }: Race) {
    const fresh = this.now - this.pickupAt < .5, pop = fresh ? 1 + .12 * Math.sin((this.now - this.pickupAt) / .5 * Math.PI) : 1;
    const slot = (item: Item | null, x: number, y: number, size: number, title: string, grow = 1) => {
      const { context } = this;
      context.save();
      context.translate(x + size / 2, y + size / 2); context.scale(grow, grow); context.translate(-size / 2, -size / 2);
      this.panel(0, 0, size, size, PANEL, item ? ITEM_CSS[item] : 'rgba(169,184,204,.45)', item ? 5 : 2, 16);
      if (item) this.icon(item, size / 2, size * .43, size * .29);
      this.text(item ? ITEM_NAMES[item] : 'EMPTY', size / 2, size - (size > 100 ? 19 : 13), size > 100 ? 24 : 16, item ? PAPER : MUTED, 'center', 800);
      this.panel(size / 2 - (size > 100 ? 36 : 27), -9, size > 100 ? 72 : 54, size > 100 ? 23 : 18, CYAN, undefined, 0, 6);
      this.text(title, size / 2, size > 100 ? 3 : 1, size > 100 ? 20 : 15, INK, 'center', 800);
      context.restore();
    };
    slot(ready, 24, 26, 136, 'READY', pop);
    slot(spare, 172, 26, 88, 'SPARE');
  }

  /** A small picture of each item, with a clear shape of its own. */
  private icon(item: Item, x: number, y: number, r: number) {
    const { context } = this;
    context.save(); context.translate(x, y); context.lineJoin = context.lineCap = 'round';
    context.fillStyle = ITEM_CSS[item]; context.strokeStyle = INK; context.lineWidth = r * .16;
    const eye = (ex: number, ey: number) => { context.fillStyle = '#ffffff'; context.beginPath(); context.arc(ex, ey, r * .2, 0, 7); context.fill(); context.fillStyle = INK; context.beginPath(); context.arc(ex, ey, r * .1, 0, 7); context.fill(); };
    if (item === 'comet') {
      // A planet with a ring, half of it in front.
      context.rotate(-.35);
      const ring = (from: number, to: number) => { for (const [color, width] of [[INK, .4], ['#ffffff', .2]] as const) { context.strokeStyle = color; context.lineWidth = r * width; context.beginPath(); context.ellipse(0, 0, r * 1.2, r * .42, 0, from, to); context.stroke(); } };
      ring(Math.PI, Math.PI * 2);
      context.strokeStyle = INK; context.lineWidth = r * .16; context.beginPath(); context.arc(0, 0, r * .76, 0, 7); context.fill(); context.stroke();
      ring(0, Math.PI);
    } else if (item === 'bouncer') {
      context.beginPath(); context.arc(0, 0, r * .95, 0, 7); context.fill(); context.stroke();
      context.fillStyle = '#ffffff';
      for (let i = 0; i < 6; i++) { context.beginPath(); context.arc(Math.cos(i * 1.047) * r * .58, Math.sin(i * 1.047) * r * .58, r * .17, 0, 7); context.fill(); }
      context.beginPath(); context.arc(0, 0, r * .19, 0, 7); context.fill();
    } else if (item === 'slick') {
      context.beginPath(); context.moveTo(-r * 1.15, r * .72); context.quadraticCurveTo(-r * 1.2, r * .28, -r * .66, r * .24); context.bezierCurveTo(-r * .62, -r * 1.1, r * .62, -r * 1.1, r * .66, r * .24);
      context.quadraticCurveTo(r * 1.2, r * .28, r * 1.15, r * .72); context.closePath(); context.fill(); context.stroke();
      eye(-r * .26, -r * .12); eye(r * .26, -r * .12);
    } else {
      context.beginPath();
      context.moveTo(0, -r * 1.15); context.quadraticCurveTo(r * .62, -r * .4, r * .48, r * .62); context.lineTo(-r * .48, r * .62); context.quadraticCurveTo(-r * .62, -r * .4, 0, -r * 1.15);
      context.fill(); context.stroke();
      context.fillStyle = '#ffe66b'; context.beginPath(); context.moveTo(-r * .34, r * .72); context.lineTo(0, r * 1.2); context.lineTo(r * .34, r * .72); context.fill();
      context.fillStyle = '#fff4de'; context.beginPath(); context.arc(0, -r * .1, r * .22, 0, 7); context.fill();
    }
    context.restore();
  }

  private drawPlace({ player, runners, lap, laps, time }: Race) {
    const minutes = Math.floor(time / 60), seconds = (time % 60).toFixed(1).padStart(4, '0');
    this.loud(String(player.place), 26, 232, 92, player.place === 1 ? AMBER : PAPER);
    this.loud(ORDINAL[player.place] ?? 'TH', 74, 214, 36, PAPER);
    this.loud(`OF ${runners.length}`, 74, 250, 26, MUTED);
    this.panel(1070, 16, 194, 48);
    this.text(`LAP ${lap}/${laps}`, 1084, 41, 32, PAPER, 'left', 800);
    this.text(`${minutes}:${seconds}`, 1252, 42, 24, MUTED, 'right');
  }

  private drawDriver(race: Race, { steer, throttle, brake }: DriverView) {
    const { context } = this, x = 20, y = 588, { state } = race.player.kart;
    this.panel(x, y, 318, 114, PANEL, AMBER);
    this.panel(x + 14, y - 12, 122, 24, AMBER, undefined, 0, 6);
    this.text('P1 · YOU DRIVE', x + 75, y + 1, 19, INK, 'center', 800);
    // The wheel turns with the driver.
    context.save(); context.translate(x + 60, y + 66); context.rotate(steer * 1.1);
    context.strokeStyle = AMBER; context.lineWidth = 8; context.beginPath(); context.arc(0, 0, 32, 0, 7); context.stroke();
    context.lineWidth = 6; context.beginPath(); context.moveTo(-29, 0); context.lineTo(29, 0); context.moveTo(0, 0); context.lineTo(0, 30); context.stroke();
    context.restore();
    this.text(String(Math.round(Math.abs(state.speed) * 3.6)), x + 176, y + 48, 46, PAPER, 'right', 800);
    this.text('KM/H', x + 184, y + 55, 19, MUTED);
    this.text(brake ? 'BRAKE' : throttle > 0 ? 'GAS' : 'COAST', x + 302, y + 50, 22, brake ? RED : throttle > 0 ? AMBER : MUTED, 'right', 800);
    const charge = Math.min(1, state.driftCharge);
    this.panel(x + 112, y + 78, 192, 20, 'rgba(255,255,255,.12)', undefined, 0, 6);
    if (charge > .02) this.panel(x + 112, y + 78, Math.max(8, 192 * charge), 20, charge >= .45 ? AMBER : '#c9812a', undefined, 0, 6);
    this.text(state.drifting ? (charge >= .45 ? 'DRIFT: RELEASE!' : 'DRIFTING') : 'DRIFT', x + 208, y + 89, 17, charge >= .45 ? INK : PAPER, 'center', 800);
  }

  private drawController(race: Race) {
    const { context } = this, x = 908, y = 566, width = 112, height = 58, gap = 6;
    const enabled = race.phase === 'racing' || race.phase === 'countdown';
    this.panel(x, y, 356, 138, PANEL, CYAN);
    this.panel(x + 14, y - 12, 158, 24, CYAN, undefined, 0, 6);
    this.text('P2 · BACK SEAT', x + 93, y + 1, 19, INK, 'center', 800);
    BUTTONS.forEach(({ id, label }, i) => {
      const bx = x + 4 + gap + (i % 3) * (width + gap - 3), by = y + 16 + Math.floor(i / 3) * (height + gap - 4), lit = this.lit.get(id);
      const age = lit ? this.now - lit.at : 99, on = age < LIT_S, strength = on ? 1 - Math.max(0, age - .5) / (LIT_S - .5) : 0;
      context.save();
      if (on) {
        const pop = 1 + .14 * Math.max(0, 1 - age / .25);
        context.translate(bx + width / 2, by + height / 2); context.scale(pop, pop); context.translate(-bx - width / 2, -by - height / 2);
        context.shadowColor = lit!.good ? CYAN : MUTED; context.shadowBlur = 26 * strength;
      }
      this.panel(bx, by, width - 4, height - 6, on ? (lit!.good ? CYAN : '#73839a') : 'rgba(37,224,255,.1)', on ? '#ffffff' : 'rgba(37,224,255,.5)', on ? 4 : 2, 10);
      context.shadowBlur = 0;
      this.text(label, bx + (width - 4) / 2, by + (height - 6) / 2 + 1, 24, on ? INK : enabled ? '#c9f7ff' : MUTED, 'center', 800);
      context.restore();
    });
  }

  private drawLink({ socket, video, trace }: LinkView) {
    const { context } = this, x = 1016, y = 78, width = 248, lines = trace.slice(-2);
    this.panel(x, y, width, 60 + lines.length * 42, PANEL, undefined, 0, 10);
    const dot = (cy: number, color: string) => { context.fillStyle = color; context.beginPath(); context.arc(x + 15, cy, 5, 0, 7); context.fill(); };
    dot(y + 18, video.live ? CYAN : '#5b6a80');
    this.text('VIDEO OUT', x + 27, y + 19, 18, PAPER);
    this.text(video.live ? `${video.fps} FPS · ${(video.kbps / 1000).toFixed(1)} Mb/s` : 'WAITING', x + width - 10, y + 19, 18, video.live ? CYAN : MUTED, 'right');
    dot(y + 42, socket === 'online' ? CYAN : '#5b6a80');
    this.text('COMMANDS IN', x + 27, y + 43, 18, PAPER);
    this.text(socket.toUpperCase(), x + width - 10, y + 43, 18, socket === 'online' ? CYAN : MUTED, 'right');
    lines.forEach((line, i) => {
      const top = y + 60 + i * 42, fresh = this.now - line.at < 1.2;
      if (fresh) this.panel(x + 4, top - 3, width - 8, 40, 'rgba(37,224,255,.22)', undefined, 0, 7);
      this.text(line.call, x + 12, top + 7, 18, line.applied ? PAPER : MUTED);
      this.text(line.id.length > 14 ? line.id.slice(0, 13) + '…' : line.id, x + 12, top + 26, 16, MUTED, 'left', 600);
      this.text(line.rttMs === null ? 'ACK…' : `ACK ${line.rttMs} ms`, x + width - 10, top + 26, 18, line.rttMs === null ? MUTED : CYAN, 'right');
    });
  }

  private drawSides(race: Race) {
    if (race.phase !== 'racing') return;
    const { context } = this, pulse = .75 + .25 * Math.sin(this.now * 12);
    for (const side of ['left', 'right'] as const) {
      if (!race.alongside(side)) continue;
      const edge = side === 'left' ? 34 : VIEW.width - 34, away = side === 'left' ? 1 : -1;
      context.save(); context.globalAlpha = pulse; context.fillStyle = CYAN; context.strokeStyle = INK; context.lineWidth = 6; context.lineJoin = 'round';
      context.beginPath(); context.moveTo(edge - 14 * away, 420); context.lineTo(edge + 40 * away, 366); context.lineTo(edge + 40 * away, 474); context.closePath();
      context.stroke(); context.fill(); context.restore();
      this.loud('RIVAL', edge + 12 * away, 500, 28, CYAN, 'center');
    }
  }

  private drawWarning({ threat, guard }: Race) {
    if (!threat) return;
    const { context } = this, left = Math.max(0, THREAT_S - threat.age), width = 520, x = (VIEW.width - width) / 2, y = 618, safe = guard !== null;
    const beat = safe ? 0 : .5 + .5 * Math.sin(this.now * 11);
    this.panel(x, y, width, 82, safe ? 'rgba(6,64,84,.94)' : `rgb(${190 + 50 * beat},${18 + 16 * beat},${34 + 10 * beat})`, safe ? CYAN : '#ffffff', 5, 14);
    // Arrows that point back at the road behind.
    for (const at of [x + 40, x + width - 40]) {
      context.fillStyle = '#ffffff'; context.beginPath();
      context.moveTo(at - 24, y + 22 + beat * 5); context.lineTo(at + 24, y + 22 + beat * 5); context.lineTo(at, y + 62 + beat * 5); context.closePath(); context.fill();
    }
    this.icon('comet', x + 108, y + 40, 25);
    this.text(safe ? 'SHIELDED' : 'INCOMING', x + 146, y + 32, 46, '#ffffff', 'left', 800);
    this.text(safe ? 'COMET BEHIND · ITEM OUT' : 'COMET BEHIND', x + 148, y + 63, 21, '#ffe3e6');
    this.text(left.toFixed(1), x + width - 78, y + 43, 58, '#ffffff', 'right', 800);
    context.fillStyle = '#ffffff'; context.fillRect(x + 14, y + 75, (width - 28) * left / THREAT_S, 3);
  }

  private drawHits(race: Race, spot: (runner: Race['player'], height?: number) => { x: number; y: number } | null) {
    this.hits = this.hits.filter(hit => this.now - hit.at < 1.3);
    for (const { runner, text, at } of this.hits) {
      const place = spot(race.runners[runner], 2.4), age = this.now - at;
      if (place && place.x > 60 && place.x < VIEW.width - 60 && place.y > 150) this.loud(text, place.x, place.y - age * 30, 38, AMBER, 'center');
    }
  }

  private drawCallouts(race: Race, spot: (runner: Race['player'], height?: number) => { x: number; y: number } | null) {
    const { context } = this;
    this.callouts = this.callouts.filter(({ born }) => this.now - born < CALLOUT_S);
    const base = race.phase === 'lobby' ? null : spot(race.player, 2.9), x = Math.max(300, Math.min(VIEW.width - 300, base?.x ?? VIEW.width * .62)), y = Math.max(250, Math.min(420, base?.y ?? 330));
    [...this.callouts].reverse().forEach(({ text, born, good }, i) => {
      const age = this.now - born, pop = 1 + .35 * Math.max(0, 1 - age / .16);
      context.save();
      context.globalAlpha = Math.min(1, (CALLOUT_S - age) / .35) * (i ? .6 : 1);
      context.translate(x, y - i * 50 - age * 12); context.scale(pop, pop);
      this.font(36, 800);
      const width = context.measureText(text).width + 36;
      this.panel(-width / 2, -24, width, 48, good ? CYAN : '#5e6e85', '#ffffff', 3, 24);
      this.text(text, 0, 2, 36, good ? INK : PAPER, 'center', 800);
      if (!i) { context.fillStyle = good ? CYAN : '#5e6e85'; context.beginPath(); context.moveTo(-11, 25); context.lineTo(11, 25); context.lineTo(0, 38); context.fill(); }
      context.restore();
    });
  }

  private drawBanners() {
    const { context } = this;
    if (this.count && this.now - this.count.at < 1) {
      const age = this.now - this.count.at;
      context.save(); context.globalAlpha = Math.min(1, (1 - age) * 3); context.translate(VIEW.width / 2, 260); context.scale(1.4 - .4 * Math.min(1, age * 5), 1.4 - .4 * Math.min(1, age * 5));
      this.loud(this.count.text, 0, 0, 170, this.count.text === 'GO!' ? AMBER : PAPER, 'center');
      context.restore();
    }
    this.banners = this.banners.filter(({ born }) => this.now - born < BANNER_S);
    const last = this.banners.at(-1);
    if (!last) return;
    const age = this.now - last.born;
    context.save(); context.globalAlpha = Math.min(1, (BANNER_S - age) * 4); context.translate(VIEW.width / 2, 196); const pop = 1 + .4 * Math.max(0, 1 - age / .15); context.scale(pop, pop);
    this.loud(last.text, 0, 0, 58, last.color, 'center');
    context.restore();
  }

  private drawCredits(race: Race, link: LinkView) {
    const { context } = this, { stats, player } = race, score = credits(race), { driver, backseat } = stats;
    context.fillStyle = 'rgba(6,10,20,.72)'; context.fillRect(0, 0, VIEW.width, VIEW.height);
    this.loud(`${player.place}${ORDINAL[player.place] ?? 'TH'} PLACE`, 64, 82, 84, player.place === 1 ? AMBER : PAPER);
    this.text('TANDEM GRADE', 1216, 54, 26, MUTED, 'right');
    this.loud(score.grade, 1216, 112, 100, AMBER, 'right');
    const names = [player.kart.finished && race.autopilot ? 'AUTOPILOT' : 'YOU', backseat.calls > 0 || link.trace.length ? 'CHATGPT' : 'P2 KEYS'];
    const column = (x: number, color: string, seat: string, name: string, points: number, rows: Array<[string, string]>) => {
      this.panel(x, 176, 560, 400, 'rgba(8,14,26,.92)', color, 4, 18);
      this.panel(x, 176, 560, 74, color, undefined, 0, 18);
      this.text(name, x + 26, 215, 48, INK, 'left', 800);
      this.text(seat, x + 534, 215, 26, INK, 'right', 800);
      rows.forEach(([label, value], i) => { this.text(label, x + 26, 286 + i * 42, 28, MUTED); this.text(value, x + 534, 286 + i * 42, 34, PAPER, 'right', 800); });
      this.text(`${points} PTS`, x + 534, 544, 42, color, 'right', 800);
    };
    column(64, AMBER, 'DRIVER', names[0], score.driver, [
      ['Drift boosts', String(driver.driftBoosts)], ['Boxes collected', String(driver.boxes)], ['Shortcuts', String(driver.gates)],
      ['Top speed', `${Math.round(driver.topSpeed * 3.6)} km/h`], ['Best lap', driver.bestLap === null ? '–' : `${driver.bestLap.toFixed(1)} s`],
    ]);
    column(656, CYAN, 'BACK SEAT', names[1], score.backseat, [
      ['Shots landed', `${backseat.landed} of ${backseat.fired}`], ['Attacks blocked', String(backseat.blocked)], ['Boosts', String(backseat.boosts)],
      ['Bashes', String(backseat.bashes)], ['Items stolen', String(backseat.steals)],
    ]);
    const times = link.trace.flatMap(({ rttMs }) => rttMs ?? []).sort((a, b) => a - b);
    if (times.length) this.text(`${times.length} live command${times.length === 1 ? '' : 's'} · median ACK ${times[times.length >> 1]} ms`, 640, 606, 26, CYAN, 'center');
  }
}
