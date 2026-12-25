import type { BackseatAction, Direction, Side } from '../../shared/protocol';
import { TOP_SPEED, type Driver, type DriverInput, type Kart } from './kart';
import type { Road } from './road';
import type { TrackSpace } from './track-space';

export type { DriverInput };

export type Item = 'comet' | 'bouncer' | 'slick' | 'boost';
export type Actor = 'chatgpt' | 'keyboard';
export const ITEM_NAMES: Record<Item, string> = { comet: 'COMET', bouncer: 'BOUNCER', slick: 'SLICK', boost: 'BOOST' };

export interface Runner {
  index: number;
  kart: Kart;
  driver: Driver;
  /** On the road, from the start line. */
  s: number;
  lateral: number;
  /** All the way since the start. Negative on the grid. */
  distance: number;
  place: number;
  finishedAt: number | null;
  /** What a bash from the back seat can steal. */
  carries: Item | null;
}

export interface Projectile {
  id: number; kind: 'comet' | 'bouncer'; direction: 1 | -1;
  s: number; lateral: number; speed: number; age: number;
  target: number | null;
}
export interface Trap { id: number; s: number; lateral: number; age: number; flight: number; from: number; fromLateral: number }
export interface Threat { shooter: number; age: number; duration: number; side: Side; from: number; behind: number; lateral: number }
export interface Guard { kind: Item; age: number; duration: number }
export interface ItemBoxSpot { id: number; s: number; lateral: number; back: number }
export interface Slide { side: Side; age: number; landed: boolean }
export interface GateSpec { from: number; lateral: number; to: number }

export interface ActionResult { applied: boolean; detail: string }

export type RaceEvent =
  | { type: 'countdown'; left: number }
  | { type: 'go' }
  | { type: 'action'; actor: Actor; action: BackseatAction; result: ActionResult; label: string; item?: Item }
  | { type: 'pickup'; item: Item }
  | { type: 'threat' }
  | { type: 'blocked'; s: number; lateral: number }
  | { type: 'evaded' }
  | { type: 'struck' }
  | { type: 'rival-hit'; runner: number; by: 'shot' | 'slick' | 'bash'; stolen?: Item }
  | { type: 'shot-broke'; s: number; lateral: number }
  | { type: 'gate-open' }
  | { type: 'drift-boost' }
  | { type: 'bump' }
  | { type: 'land'; airTime: number }
  | { type: 'pad' }
  | { type: 'rail' }
  | { type: 'place'; place: number; gained: boolean }
  | { type: 'lap'; lap: number; last: boolean }
  | { type: 'finish'; place: number };

export interface Stats {
  driver: { driftBoosts: number; gates: number; boxes: number; topSpeed: number; bestLap: number | null };
  backseat: { calls: number; fired: number; landed: number; blocked: number; boosts: number; bashes: number; steals: number; swaps: number };
  struck: number;
}

const emptyStats = (): Stats => ({
  driver: { driftBoosts: 0, gates: 0, boxes: 0, topSpeed: 0, bestLap: null },
  backseat: { calls: 0, fired: 0, landed: 0, blocked: 0, boosts: 0, bashes: 0, steals: 0, swaps: 0 },
  struck: 0,
});

export const COUNTDOWN_S = 3;
/** The back seat sees one or two frames a second, and takes up to two seconds to act. */
export const THREAT_S = 5.5;
const FIRST_THREAT_S = 14;
const THREAT_GAP_S: [number, number] = [11, 17];
/** With nothing to defend with, a threat waits this much longer. */
const UNARMED_PATIENCE_S = 9;
const GUARD_S: Record<Item, number> = { slick: 6, bouncer: 8, comet: 8, boost: 0 };
const BOOST_S = 1.9;
const SLIDE_S = 1.2;
const SLIDE_COOLDOWN_S = 2.6;
const BOX_RETURN_S = 5;
const KART_WIDTH = 2.2;
const SHOT_LIFE_S = 6;
const RED_RANGE = 170;
/** Straight across, a little faster than the road around. */
const FLIGHT_SPEED = 40;

export interface RaceOptions {
  road: Road;
  karts: Kart[];
  drivers: Driver[];
  laps: number;
  boxes: Array<{ s: number; lateral: number }>;
  gate: GateSpec;
  random?: () => number;
}

/** The rules of one race. It knows nothing about the screen or the network. */
export class Race {
  phase: 'lobby' | 'countdown' | 'racing' | 'finished' = 'lobby';
  time = 0;
  /** Drives the player's kart too, for tests and for people who only want to watch. */
  autopilot = false;
  readonly runners: Runner[];
  readonly player: Runner;
  readonly boxes: ItemBoxSpot[];
  readonly gate: GateSpec;
  readonly laps: number;
  readonly space: TrackSpace;
  /** What `fire_item` uses, and what waits behind it. */
  ready: Item | null = null;
  spare: Item | null = null;
  shots: Projectile[] = [];
  traps: Trap[] = [];
  threat: Threat | null = null;
  guard: Guard | null = null;
  slide: Slide | null = null;
  flight: { age: number; duration: number; from: { x: number; y: number; z: number; heading: number }; distance: number } | null = null;
  stats = emptyStats();

  private readonly random: () => number;
  private readonly listeners = new Set<(event: RaceEvent) => void>();
  private countdown = 0;
  private nextId = 1;
  private nextThreat = FIRST_THREAT_S;
  private slideReadyAt = 0;
  private lapStartedAt = 0;
  private bumpAt = 0;
  private placeSaid = 0;
  private placeHeld = 0;

  constructor(options: RaceOptions) {
    this.random = options.random ?? Math.random;
    this.space = options.road.space;
    this.laps = options.laps;
    this.gate = options.gate;
    const player = options.karts.find(kart => kart.isPlayer)!;
    this.runners = options.karts.map((kart, index) => ({
      index, kart, driver: options.drivers[index],
      s: 0, lateral: 0, distance: 0, place: index + 1, finishedAt: null, carries: null,
    }));
    this.player = this.runners.find(({ kart }) => kart === player)!;
    this.boxes = options.boxes.map((box, id) => ({ ...box, id, back: 0 }));
    this.locate(true);
    player.onDriftBoost = () => { this.stats.driver.driftBoosts++; this.emit({ type: 'drift-boost' }); };
    player.onLand = airTime => { if (airTime > .2) this.emit({ type: 'land', airTime }); };
    player.onPad = () => this.emit({ type: 'pad' });
    player.onRail = () => this.emit({ type: 'rail' });
  }

  on(listener: (event: RaceEvent) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit(event: RaceEvent) { for (const listener of this.listeners) listener(event); }

  get lap() { return Math.min(this.laps, Math.max(1, Math.floor(this.player.distance / this.space.length) + 1)); }
  get boosting() { return this.player.kart.state.boost; }
  /** Rivals next to the kart, for the marks at the edge of the picture. */
  alongside(side: Side): Runner | null {
    const sign = side === 'right' ? 1 : -1;
    return this.runners.find(runner => {
      if (runner === this.player || runner.kart.state.spinOut) return false;
      const across = (runner.lateral - this.player.lateral) * sign;
      return Math.abs(this.space.gap(this.player.s, runner.s)) < 4.2 && across > .3 && across < 5;
    }) ?? null;
  }

  start() {
    if (this.phase !== 'lobby') return;
    this.phase = 'countdown';
    this.countdown = COUNTDOWN_S;
    this.emit({ type: 'countdown', left: COUNTDOWN_S });
  }

  step(dt: number, input: DriverInput) {
    if (this.phase === 'lobby') return;
    if (this.phase === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const left = Math.ceil(this.countdown);
      if (this.countdown <= 0) { this.phase = 'racing'; this.emit({ type: 'go' }); }
      else if (left < before) this.emit({ type: 'countdown', left });
      return;
    }
    this.time += dt;
    this.drive(dt, input);
    this.locate(false);
    this.bump();
    this.rank(dt);
    this.moveShots(dt);
    this.moveTraps(dt);
    this.moveGuard(dt);
    this.moveSlide(dt);
    if (this.phase === 'racing') { this.moveThreat(dt); this.collect(dt); }
  }

  // --- The back seat ---------------------------------------------------------------------------------------------

  act(action: BackseatAction, actor: Actor): ActionResult {
    const { result, label, item } = this.apply(action);
    if (actor === 'chatgpt' && action.tool !== 'check_link') this.stats.backseat.calls++;
    this.emit({ type: 'action', actor, action, result, label, item });
    return result;
  }

  private apply(action: BackseatAction): { result: ActionResult; label: string; item?: Item } {
    const done = (label: string, detail: string, item?: Item) => ({ result: { applied: true, detail }, label, item });
    const no = (label: string, detail: string) => ({ result: { applied: false, detail }, label });
    if (action.tool === 'check_link') return done('LINK OK', 'The link works. The whole Player 2 controller lit up.');
    if (this.phase !== 'racing') return no('NOT RACING', this.phase === 'finished' ? 'The race is over.' : 'The race has not started.');
    switch (action.tool) {
      case 'fire_item': return this.fire(action.direction, done, no);
      case 'drop_defense': {
        if (this.guard) return no('GUARD IS OUT', 'Something is already trailing behind the kart.');
        const item = this.take('slick', 'bouncer', 'comet');
        if (!item) return no('NO DEFENSE', 'Neither slot holds a slick or a shot.');
        this.guard = { kind: item, age: 0, duration: GUARD_S[item] };
        return done(ITEM_NAMES[item], `${ITEM_NAMES[item]} is trailing behind the kart.`, item);
      }
      case 'use_boost': {
        if (!this.take('boost')) return no('NO BOOST', 'Neither slot holds a boost.');
        this.player.kart.boost(BOOST_S);
        this.stats.backseat.boosts++;
        return done('BOOST', 'Boost used.', 'boost');
      }
      case 'swap_items': {
        if (!this.ready && !this.spare) return no('EMPTY HANDS', 'Both slots are empty.');
        [this.ready, this.spare] = [this.spare, this.ready];
        this.stats.backseat.swaps++;
        return done('SWAP', `Swapped. Ready: ${this.ready ? ITEM_NAMES[this.ready] : 'empty'}. Spare: ${this.spare ? ITEM_NAMES[this.spare] : 'empty'}.`);
      }
      case 'slide_attack': {
        if (this.time < this.slideReadyAt || this.flight) return no('CATCHING BREATH', 'The last slide attack has just ended. Wait two seconds.');
        this.slide = { side: action.side, age: 0, landed: false };
        this.slideReadyAt = this.time + SLIDE_S + SLIDE_COOLDOWN_S;
        this.player.kart.shove(action.side === 'right' ? 4 : -4);
        return done(`BASH ${action.side.toUpperCase()}`, `Leaned out to the ${action.side}.`);
      }
    }
  }

  /** Takes an item from either slot, so that one call is enough. The ready slot goes first. */
  private take(...wanted: Item[]): Item | null {
    for (const item of wanted) {
      if (this.ready === item) { this.ready = this.spare; this.spare = null; return item; }
      if (this.spare === item) { this.spare = null; return item; }
    }
    return null;
  }

  private fire(direction: Direction, done: (label: string, detail: string, item?: Item) => { result: ActionResult; label: string; item?: Item },
    no: (label: string, detail: string) => { result: ActionResult; label: string }) {
    const item = this.ready;
    if (!item) return no('EMPTY HANDS', 'The ready slot is empty.');
    if (item === 'boost') return no('THAT IS A BOOST', 'The ready item is a boost, which cannot be thrown. Call use_boost, or swap_items first.');
    this.ready = this.spare; this.spare = null;
    const ahead = direction === 'forward' ? 1 : -1, { s, lateral, kart } = this.player;
    this.stats.backseat.fired++;
    if (item === 'slick') {
      const reach = ahead > 0 ? 26 : 9;
      this.traps.push({ id: this.nextId++, s: this.space.wrap(s + ahead * reach), lateral, age: 0, flight: ahead > 0 ? .55 : .3, from: s, fromLateral: lateral });
    } else {
      const speed = ahead > 0 ? Math.max(kart.state.speed, TOP_SPEED) + 34 : 16;
      const targets = this.runners.filter(runner => runner !== this.player && runner.finishedAt === null)
        .map(runner => ({ index: runner.index, gap: this.space.gap(s, runner.s) * ahead })).filter(({ gap }) => gap > 1 && gap < RED_RANGE).sort((a, b) => a.gap - b.gap);
      this.shots.push({ id: this.nextId++, kind: item, direction: ahead, s: this.space.wrap(s + ahead * 2.4), lateral, speed, age: 0, target: item === 'comet' ? targets[0]?.index ?? null : null });
    }
    return done(ITEM_NAMES[item], `${ITEM_NAMES[item]} fired ${direction}.`, item);
  }

  // --- The road --------------------------------------------------------------------------------------------------

  private drive(dt: number, input: DriverInput) {
    for (const runner of this.runners) {
      const { kart } = runner;
      if (runner === this.player && this.flight) { this.fly(dt); kart.tick(dt); continue; }
      if (runner !== this.player || this.autopilot || this.phase === 'finished') runner.driver.update(this.time, runner.distance - this.player.distance);
      else kart.setControls(input);
      kart.update(dt);
    }
  }

  private locate(first: boolean) {
    for (const runner of this.runners) {
      if (runner === this.player && this.flight) continue;
      const { s, lateral } = runner.kart;
      // The grid is behind the line, so the distance starts below zero.
      runner.distance += first ? this.space.gap(0, s) : this.space.gap(runner.s, s);
      runner.s = s; runner.lateral = lateral;
      this.countLap(runner);
    }
    const { speed } = this.player.kart.state;
    this.stats.driver.topSpeed = Math.max(this.stats.driver.topSpeed, speed);
  }

  private countLap(runner: Runner) {
    const lap = Math.max(0, Math.floor(runner.distance / this.space.length));
    if (runner.finishedAt !== null) return;
    if (runner.distance >= this.laps * this.space.length) {
      runner.finishedAt = this.time;
      runner.kart.finished = true;
    }
    if (runner !== this.player) return;
    if (lap > this.lapsDone) {
      this.lapsDone = lap;
      const took = this.time - this.lapStartedAt, { driver } = this.stats;
      this.lapStartedAt = this.time;
      driver.bestLap = driver.bestLap === null ? took : Math.min(driver.bestLap, took);
      if (runner.finishedAt === null) this.emit({ type: 'lap', lap: lap + 1, last: lap + 1 === this.laps });
    }
    if (runner.finishedAt !== null && this.phase === 'racing') {
      this.phase = 'finished';
      this.threat = null;
      this.rank(0);
      this.emit({ type: 'finish', place: runner.place });
    }
  }
  private lapsDone = 0;

  private rank(dt: number) {
    const order = [...this.runners].sort((a, b) => a.finishedAt !== null || b.finishedAt !== null ? (a.finishedAt ?? 1e9) - (b.finishedAt ?? 1e9) : b.distance - a.distance);
    order.forEach((runner, index) => { runner.place = index + 1; runner.kart.place = index + 1; });
    const { place } = this.player;
    if (!this.placeSaid) this.placeSaid = place;
    // Places flicker when two karts are level, so wait until one holds.
    this.placeHeld = place === this.placeSaid ? 0 : this.placeHeld + dt;
    if (this.placeHeld > .6 && this.phase === 'racing') {
      this.emit({ type: 'place', place, gained: place < this.placeSaid });
      this.placeSaid = place; this.placeHeld = 0;
    }
  }

  /** Karts push each other apart, and the one behind loses a little speed. */
  private bump() {
    for (let i = 0; i < this.runners.length; i++) for (let j = i + 1; j < this.runners.length; j++) {
      const a = this.runners[i], b = this.runners[j];
      if (this.flight && (a === this.player || b === this.player)) continue;
      const pa = a.kart.state.position, pb = b.kart.state.position, dx = pb.x - pa.x, dz = pb.z - pa.z, d = Math.hypot(dx, dz);
      if (d >= KART_WIDTH || d < .001 || Math.abs(pa.y - pb.y) > 1.5) continue;
      const push = Math.min(.3, (KART_WIDTH - d) / 2);
      pa.x -= dx / d * push; pa.z -= dz / d * push;
      pb.x += dx / d * push; pb.z += dz / d * push;
      const rear = this.space.gap(a.s, b.s) > 0 ? a : b;
      if (!rear.kart.state.boost) rear.kart.state.speed *= .985;
      if ((a === this.player || b === this.player) && this.time - this.bumpAt > .5) { this.bumpAt = this.time; this.emit({ type: 'bump' }); }
    }
  }

  // --- Items on the road -----------------------------------------------------------------------------------------

  private collect(dt: number) {
    const { player } = this;
    for (const box of this.boxes) {
      if (box.back > 0) { box.back -= dt; continue; }
      if (this.flight) continue;
      for (const runner of this.runners) {
        if (Math.abs(this.space.gap(box.s, runner.s)) > 1.9 || Math.abs(box.lateral - runner.lateral) > 1.75) continue;
        // A rival never empties the row in front of the player.
        if (runner !== player) { runner.carries ??= this.roll(.5); continue; }
        box.back = BOX_RETURN_S;
        this.stats.driver.boxes++;
        if (this.ready && this.spare) break;
        const item = this.roll((player.place - 1) / Math.max(1, this.runners.length - 1));
        if (this.ready) this.spare = item; else this.ready = item;
        this.emit({ type: 'pickup', item });
        break;
      }
    }
    const { gate } = this;
    if (!this.flight && this.boosting && Math.abs(this.space.gap(gate.from, player.s)) < 2.2 && Math.abs(player.lateral - gate.lateral) < 2.5) this.launch();
  }

  private get armed() { return [this.ready, this.spare].some(item => item && item !== 'boost') || this.guard !== null; }

  /** `rear` is 0 for the leader and 1 for the last. */
  private roll(rear: number): Item {
    if (!this.armed && this.random() < .45) return 'slick';
    const weights: Array<[Item, number]> = [['comet', .3 + rear * .1], ['slick', .28 - rear * .12], ['bouncer', .2], ['boost', .2 + rear * .15]];
    let pick = this.random() * weights.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [item, weight] of weights) if ((pick -= weight) <= 0) return item;
    return 'boost';
  }

  private moveShots(dt: number) {
    this.shots = this.shots.filter(shot => {
      shot.age += dt;
      shot.s = this.space.wrap(shot.s + shot.direction * shot.speed * dt);
      const target = shot.target === null ? null : this.runners[shot.target];
      if (target) shot.lateral += Math.max(-14 * dt, Math.min(14 * dt, target.lateral - shot.lateral));
      if (this.threat && shot.direction < 0 && Math.abs(this.space.gap(shot.s, this.threatAt().s)) < 5) {
        this.block(shot.s, shot.lateral);
        return false;
      }
      const reach = shot.kind === 'comet' ? 2.6 : 1.9;
      for (const runner of this.runners) {
        if (runner === this.player || runner.kart.invincible) continue;
        if (Math.abs(this.space.gap(shot.s, runner.s)) > 2.4 || Math.abs(shot.lateral - runner.lateral) > reach) continue;
        runner.kart.hit();
        this.stats.backseat.landed++;
        this.emit({ type: 'rival-hit', runner: runner.index, by: 'shot' });
        return false;
      }
      if (shot.age > SHOT_LIFE_S) { this.emit({ type: 'shot-broke', s: shot.s, lateral: shot.lateral }); return false; }
      return true;
    });
  }

  private moveTraps(dt: number) {
    this.traps = this.traps.filter(trap => {
      trap.age += dt;
      if (trap.age < trap.flight) return true;
      for (const runner of this.runners) {
        if (runner === this.player && (trap.age < 1.5 || this.flight)) continue;
        if (runner.kart.invincible || Math.abs(this.space.gap(trap.s, runner.s)) > 1.4 || Math.abs(trap.lateral - runner.lateral) > 1.4) continue;
        runner.kart.hit();
        if (runner !== this.player) { this.stats.backseat.landed++; this.emit({ type: 'rival-hit', runner: runner.index, by: 'slick' }); }
        else { this.stats.struck++; this.emit({ type: 'struck' }); }
        return false;
      }
      return trap.age < 40;
    });
  }

  private moveGuard(dt: number) {
    if (!this.guard) return;
    this.guard.age += dt;
    if (this.guard.age < this.guard.duration) return;
    // A slick stays on the road for whoever comes next.
    if (this.guard.kind === 'slick') {
      const { s, lateral } = this.player;
      this.traps.push({ id: this.nextId++, s: this.space.wrap(s - 2.6), lateral, age: 0, flight: .1, from: s - 2.6, fromLateral: lateral });
    }
    this.guard = null;
  }

  private moveSlide(dt: number) {
    const { slide, player } = this;
    if (!slide) return;
    slide.age += dt;
    const rival = slide.landed ? null : this.alongside(slide.side);
    if (rival && !rival.kart.invincible) {
      slide.landed = true;
      rival.kart.hit();
      rival.kart.shove(slide.side === 'right' ? 9 : -9);
      this.stats.backseat.bashes++;
      let stolen: Item | undefined;
      if (rival.carries && !(this.ready && this.spare)) {
        stolen = rival.carries;
        rival.carries = null;
        if (this.ready) this.spare = stolen; else this.ready = stolen;
        this.stats.backseat.steals++;
      }
      this.emit({ type: 'rival-hit', runner: rival.index, by: 'bash', stolen });
    }
    if (slide.age >= SLIDE_S || player.kart.state.spinOut) this.slide = null;
  }

  // --- The comet from behind --------------------------------------------------------------------------------------

  /** Where the incoming comet is now. It closes in evenly, so that the warning's clock is true. */
  threatAt() {
    const { threat, player } = this;
    if (!threat) return { s: 0, lateral: 0 };
    const left = 1 - threat.age / threat.duration;
    return { s: this.space.wrap(player.s - 2 - (threat.behind - 2) * left), lateral: player.lateral + (threat.lateral - player.lateral) * Math.min(1, left * 1.6) };
  }

  private moveThreat(dt: number) {
    const { threat, player } = this;
    if (threat) {
      threat.age += dt;
      if (threat.age < threat.duration) return;
      if (this.guard) this.block(player.s - 2.6, player.lateral);
      else if (this.boosting || this.flight) { this.endThreat(); this.emit({ type: 'evaded' }); }
      else {
        this.endThreat();
        player.kart.hit();
        this.stats.struck++;
        this.emit({ type: 'struck' });
      }
      return;
    }
    if (this.time < this.nextThreat || this.flight || player.kart.state.spinOut) return;
    if (!this.armed && this.time < this.nextThreat + UNARMED_PATIENCE_S) return;
    if (player.distance > (this.laps * this.space.length) - 90) return;
    const behind = this.runners.map(runner => ({ runner, gap: this.space.gap(runner.s, player.s) }))
      .filter(({ runner, gap }) => runner !== player && gap > 3 && gap < 110 && !runner.kart.state.spinOut).sort((a, b) => a.gap - b.gap)[0];
    if (!behind) return;
    const lateral = behind.runner.lateral;
    this.threat = { shooter: behind.runner.index, age: 0, duration: THREAT_S, side: lateral >= player.lateral ? 'right' : 'left', from: this.time, behind: Math.max(16, Math.min(46, behind.gap)), lateral };
    this.emit({ type: 'threat' });
  }

  /** For tests and the practice mode. */
  threatenNow() { this.nextThreat = this.time - UNARMED_PATIENCE_S - 1; }

  private endThreat() {
    this.threat = null;
    this.nextThreat = this.time + THREAT_GAP_S[0] + this.random() * (THREAT_GAP_S[1] - THREAT_GAP_S[0]);
  }
  private block(s: number, lateral: number) {
    this.guard = null;
    this.endThreat();
    this.stats.backseat.blocked++;
    this.emit({ type: 'blocked', s: this.space.wrap(s), lateral });
  }

  // --- The boost gate --------------------------------------------------------------------------------------------

  private launch() {
    const { player } = this, { x, y, z } = player.kart.state.position, land = this.space.at(this.gate.to);
    this.flight = { age: 0, duration: Math.max(.9, Math.hypot(land.x - x, land.z - z) / FLIGHT_SPEED), from: { x, y, z, heading: player.kart.state.heading }, distance: player.distance };
    this.stats.driver.gates++;
    this.emit({ type: 'gate-open' });
  }

  private fly(dt: number) {
    const flight = this.flight!, { gate } = this, { player } = this, { state } = player.kart;
    flight.age += dt;
    const k = Math.min(1, flight.age / flight.duration), land = this.space.at(gate.to), { from } = flight;
    const turn = Math.atan2(Math.sin(land.heading - from.heading), Math.cos(land.heading - from.heading));
    Object.assign(state.position, { x: from.x + (land.x - from.x) * k, y: from.y + (land.y - from.y) * k + Math.sin(k * Math.PI) * 6 * flight.duration, z: from.z + (land.z - from.z) * k });
    state.heading = from.heading + turn * k * k * (3 - 2 * k);
    state.speed = Math.max(state.speed, 40);
    state.airborne = true; state.pitch = Math.cos(k * Math.PI) * .35; state.drifting = false;
    const jump = this.space.wrap(gate.to - gate.from);
    player.distance = flight.distance + jump * k;
    player.s = this.space.wrap(gate.from + jump * k);
    player.lateral = 0;
    if (k < 1) return;
    this.flight = null;
    player.kart.moveTo(gate.to, 0);
    player.s = player.kart.s;
    player.kart.boost(.7);
    this.countLap(player);
  }
}

export interface Credits { driver: number; backseat: number; grade: string }
export function credits({ stats, player, runners }: Pick<Race, 'stats' | 'player' | 'runners'>): Credits {
  const { driver, backseat } = stats;
  const driverPoints = (runners.length - player.place) * 100 + driver.driftBoosts * 40 + driver.gates * 150 + driver.boxes * 10;
  const backseatPoints = backseat.landed * 120 + backseat.blocked * 150 + backseat.boosts * 60 + backseat.bashes * 120 + backseat.steals * 50;
  const total = driverPoints + backseatPoints - stats.struck * 40;
  return { driver: driverPoints, backseat: backseatPoints, grade: total >= 1500 ? 'S' : total >= 1000 ? 'A' : total >= 600 ? 'B' : 'C' };
}
