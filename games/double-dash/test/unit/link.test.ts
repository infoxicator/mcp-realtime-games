import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newRaceCode, parsePageMessage, parseRaceCode } from '../../shared/protocol';
import { COURSES } from '../../src/game/course';
import { Road } from '../../src/game/road';
import { RaceLink } from '../../src/net/link';

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 1; sent: Array<Record<string, unknown>> = [];
  onopen?: () => void; onmessage?: (event: { data: string }) => void; onclose?: (event: { code: number }) => void;
  constructor(readonly url: string) { FakeSocket.all.push(this); }
  send(raw: string) { this.sent.push(JSON.parse(raw)); }
  close(code = 1000) { this.readyState = 3; this.onclose?.({ code }); }
  give(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
}
const command = (id: string, ttlMs = 4000) => ({ type: 'command', command: { id, ttlMs, action: { tool: 'use_boost' } } });
let onCommand: ReturnType<typeof vi.fn>, onState: ReturnType<typeof vi.fn>, link: RaceLink;
beforeEach(() => {
  vi.useFakeTimers(); FakeSocket.all = [];
  onCommand = vi.fn(() => ({ applied: true, detail: 'Boost used.' })); onState = vi.fn();
  link = new RaceLink({ origin: 'https://race.test', race: 'K7R2MD', key: 'secret' }, { onCommand: onCommand as never, onState: onState as never, onSettled() {}, onOffer: async () => 'answer' }, FakeSocket as never);
  FakeSocket.all[0].onopen!(); FakeSocket.all[0].give({ type: 'welcome' });
});
afterEach(() => { link.close(); vi.useRealTimers(); });

it('sends the key in a message, and never in the address', () => {
  expect(FakeSocket.all[0].url).toBe('wss://race.test/api/races/K7R2MD/ws');
  expect(FakeSocket.all[0].sent[0]).toEqual({ type: 'join', key: 'secret' });
});
it('does a command once, and repeats its ACK after a reconnect', () => {
  FakeSocket.all[0].give(command('a'));
  FakeSocket.all[0].close(1006); vi.advanceTimersByTime(400);
  const again = FakeSocket.all[1]; again.onopen!(); again.give(command('a'));
  expect(onCommand).toHaveBeenCalledTimes(1);
  expect(again.sent.at(-1)).toEqual({ type: 'ack', id: 'a', applied: true, detail: 'Boost used.' });
});
it('does not do a command that comes too late', () => {
  FakeSocket.all[0].give(command('late', 0));
  expect(onCommand).not.toHaveBeenCalled();
  expect(FakeSocket.all[0].sent.at(-1)).toMatchObject({ id: 'late', applied: false });
});
it('stops when another window takes over', () => {
  FakeSocket.all[0].close(4002); vi.advanceTimersByTime(60_000);
  expect(FakeSocket.all).toHaveLength(1); expect(onState).toHaveBeenLastCalledWith('offline', 'This race continues in another window.');
});
it('notices a connection that died without a word', () => {
  vi.advanceTimersByTime(26_000);
  expect(FakeSocket.all.length).toBeGreaterThan(1);
});

it('reads a race code as people say it', () => {
  expect(parseRaceCode('k7r-3md')).toBe('K7R3MD'); expect(parseRaceCode(' K 7 R 3 M D ')).toBe('K7R3MD');
  for (const wrong of ['K7R3M', 'K7R3M0', '../../x', 7, null]) expect(parseRaceCode(wrong)).toBeNull();
  for (let i = 0; i < 200; i++) { const code = newRaceCode(); expect(parseRaceCode(code)).toBe(code); }
});
it('refuses messages of a wrong shape', () => {
  for (const raw of ['', '[]', '{"type":"ack","id":"a"}', '{"type":"join"}', '{"type":"fire"}', '{"type":"answer","id":"a"}']) expect(parsePageMessage(raw)).toBeNull();
  expect(parsePageMessage('{"type":"ping","at":3}')).toEqual({ type: 'ping', at: 3 });
});
it.each(['island', 'sunset'] as const)('finds the same place on the road again on %s', id => {
  const { space } = new Road(COURSES[id]);
  for (let s = 0; s < space.length; s += 7.3) for (const lateral of [-3, 0, 3]) {
    const at = space.at(s, lateral), found = space.project(at.x, at.z, s);
    // The inside of a tight corner is the least exact. A shot hits within 2.4.
    expect(Math.abs(space.gap(s, found.s))).toBeLessThan(1.6); expect(Math.abs(found.lateral - lateral)).toBeLessThan(.6);
  }
  expect(space.gap(space.length - 5, 5)).toBeCloseTo(10); expect(space.gap(5, space.length - 5)).toBeCloseTo(-10);
});
