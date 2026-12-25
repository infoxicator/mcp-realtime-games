import { beforeEach, describe, expect, it } from 'vitest';
import type { BackseatAction } from '../../shared/protocol';
import { COURSES, makeRace, type CourseId } from '../../src/game/course';
import { COUNTDOWN_S, THREAT_S, credits, type Race, type RaceEvent, type Runner } from '../../src/game/race';

const STILL = { steer: 0, throttle: 0, brake: false, drift: false }, FRAME = 1 / 60;
function seeded(seed = 7) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

let race: Race, events: RaceEvent[];
const run = (seconds: number, input = STILL, each?: () => void) => { for (let t = 0; t < seconds; t += FRAME) { race.step(FRAME, input); each?.(); } };
const act = (action: BackseatAction) => race.act(action, 'chatgpt');
const saw = (type: RaceEvent['type']) => events.filter(event => event.type === type).length;
function setUp(id: CourseId = 'island') {
  race = makeRace(id, { random: seeded() }).race;
  race.autopilot = true;
  events = [];
  race.on(event => events.push(event));
  race.start();
  run(COUNTDOWN_S + .1);
}
/** Puts a rival at a place next to the player, and stops it from acting. */
function place(runner: Runner, ahead: number, across: number) {
  const { s, lateral } = race.player;
  runner.kart.moveTo(s + ahead, lateral + across);
  runner.s = runner.kart.s; runner.lateral = lateral + across;
}
const rivals = () => race.runners.filter(runner => runner !== race.player);
const sendAway = () => rivals().forEach((rival, i) => place(rival, -130 - i * 6, 0));
beforeEach(() => setUp());

describe('the race', () => {
  it.each(['island', 'sunset'] as const)('can be driven to the end on %s', id => {
    setUp(id);
    for (let t = 0; t < 200 && race.phase !== 'finished'; t += FRAME) race.step(FRAME, STILL);
    expect(race.phase).toBe('finished');
    expect(race.time).toBeGreaterThan(55); expect(race.time).toBeLessThan(120);
    expect(saw('lap')).toBe(COURSES[id].laps - 1);
    expect(saw('finish')).toBe(1);
  });
  it('steers to the side that the driver presses', () => {
    race.autopilot = false; sendAway();
    race.player.lateral = 0; place(race.player, 0, 0); race.player.kart.state.speed = 20;
    const before = race.player.lateral;
    run(.8, { steer: 1, throttle: 1, brake: false, drift: false });
    expect(race.player.lateral).toBeGreaterThan(before);
  });
  it('gives an item for a box, and never overwrites two full slots', () => {
    const { s, lateral } = race.boxes[4];
    const drive = () => { race.boxes[4].back = 0; race.player.kart.moveTo(s, lateral); race.step(FRAME, STILL); };
    drive(); expect(race.ready).not.toBeNull(); expect(race.spare).toBeNull();
    drive(); expect(race.spare).not.toBeNull();
    const [ready, spare] = [race.ready, race.spare];
    drive(); expect([race.ready, race.spare]).toEqual([ready, spare]);
  });
});

describe('the back seat', () => {
  it('fires a comet that finds the rival ahead', () => {
    sendAway(); const target = rivals()[0]; place(target, 40, 3);
    race.ready = 'comet';
    expect(act({ tool: 'fire_item', direction: 'forward' })).toEqual({ applied: true, detail: 'COMET fired forward.' });
    expect(race.ready).toBeNull();
    let spun = false;
    run(3, STILL, () => { spun ||= target.kart.state.spinOut; });
    expect(race.stats.backseat.landed).toBe(1);
    expect(spun).toBe(true);
  });
  it('does not throw a boost away, and moves the spare up after a shot', () => {
    race.ready = 'boost'; race.spare = 'slick';
    expect(act({ tool: 'fire_item', direction: 'forward' }).applied).toBe(false);
    expect(race.ready).toBe('boost');
    expect(act({ tool: 'swap_items' }).applied).toBe(true);
    expect(act({ tool: 'fire_item', direction: 'backward' }).applied).toBe(true);
    expect([race.ready, race.spare]).toEqual(['boost', null]);
  });
  it('finds a boost and a defense in either slot', () => {
    race.ready = 'bouncer'; race.spare = 'boost';
    expect(act({ tool: 'use_boost' }).applied).toBe(true);
    race.step(FRAME, STILL);
    expect(race.boosting).toBe(true);
    expect(act({ tool: 'drop_defense' }).applied).toBe(true);
    expect(race.guard?.kind).toBe('bouncer');
    expect(act({ tool: 'drop_defense' }).applied).toBe(false);
  });
  it('bashes only a rival on that side, and takes its item', () => {
    sendAway(); const target = rivals()[1]; target.carries = 'slick';
    place(target, 0, 2);
    expect(race.alongside('right')).toBe(target); expect(race.alongside('left')).toBeNull();
    act({ tool: 'slide_attack', side: 'right' });
    race.step(FRAME, STILL);
    expect(race.stats.backseat).toMatchObject({ bashes: 1, steals: 1 });
    expect(race.ready).toBe('slick');
    expect(act({ tool: 'slide_attack', side: 'right' }).applied).toBe(false);
  });
  it('can check the link before the race, without a point or a change', () => {
    race = makeRace('island').race;
    expect(act({ tool: 'check_link' }).applied).toBe(true);
    expect(act({ tool: 'use_boost' })).toEqual({ applied: false, detail: 'The race has not started.' });
    expect(race.stats.backseat.calls).toBe(1);
  });
  it('never tells where a rival is, or what to do about it', () => {
    const answers: string[] = [];
    for (const ready of [null, 'comet', 'slick', 'boost'] as const) for (const action of [
      { tool: 'fire_item', direction: 'forward' }, { tool: 'fire_item', direction: 'backward' }, { tool: 'drop_defense' }, { tool: 'use_boost' }, { tool: 'swap_items' }, { tool: 'slide_attack', side: 'left' },
    ] as BackseatAction[]) { race.ready = ready; race.guard = null; answers.push(act(action).detail); }
    for (const answer of answers) expect(answer).not.toMatch(/rival|incoming|threat|warning|place|metre|meter|behind you|ahead|\bhit\b|\d/i);
  });
});

describe('the comet from behind', () => {
  const threaten = () => {
    sendAway(); place(rivals()[0], -30, 1);
    race.threatenNow(); race.step(FRAME, STILL);
    expect(race.threat).not.toBeNull();
  };
  it('warns 4 to 6 seconds before it hits', () => {
    threaten();
    expect(THREAT_S).toBeGreaterThanOrEqual(4); expect(THREAT_S).toBeLessThanOrEqual(6);
    run(THREAT_S - .2); expect(race.stats.struck).toBe(0);
    run(.4);
    expect(race.stats.struck + saw('evaded')).toBe(1);
  });
  it.each([.3, 2, 4.8])('is stopped by a slick %s seconds after the warning', wait => {
    threaten(); run(wait);
    race.ready = 'slick';
    expect(act({ tool: 'drop_defense' }).applied).toBe(true);
    run(THREAT_S - wait + .2);
    expect(race.stats.backseat.blocked).toBe(1); expect(race.stats.struck).toBe(0);
  });
  it('is stopped by a bouncer fired backward', () => {
    threaten(); race.ready = 'bouncer';
    act({ tool: 'fire_item', direction: 'backward' });
    run(THREAT_S);
    expect(race.stats.backseat.blocked).toBe(1); expect(race.stats.struck).toBe(0);
  });
});

it('opens the shortcut only for a kart that boosts', () => {
  const enter = () => {
    const { from, lateral } = race.gate;
    race.player.kart.moveTo(from - 1, lateral); race.player.kart.state.speed = 25;
    race.player.s = race.player.kart.s; race.player.lateral = lateral;
    run(.1);
  };
  sendAway(); enter(); expect(race.flight).toBeNull();
  race.ready = 'boost'; act({ tool: 'use_boost' }); enter();
  expect(race.flight).not.toBeNull();
  // Only up to the landing, because nobody steers in this test.
  for (let i = 0; race.flight && i < 300; i++) run(1 / 60);
  expect(race.flight).toBeNull(); expect(race.stats.driver.gates).toBe(1);
  expect(Math.abs(race.player.lateral)).toBeLessThan(5);
  expect(race.space.gap(race.gate.to, race.player.s)).toBeGreaterThan(-.5);
});

it('scores both seats', () => {
  Object.assign(race.stats.backseat, { landed: 2, blocked: 1 });
  const before = credits(race);
  race.stats.driver.driftBoosts += 2;
  expect(before.backseat).toBe(390); expect(credits(race).driver).toBe(before.driver + 80);
});
