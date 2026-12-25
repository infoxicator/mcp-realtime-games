import type { BackseatAction } from '../../shared/protocol';
import type { DriverInput } from './race';

const DRIVER_KEYS: Record<string, 'left' | 'right' | 'gas' | 'brake' | 'drift'> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'drift', ShiftLeft: 'drift', ShiftRight: 'drift',
};
/** For practice, and for two people on one keyboard. */
const BACKSEAT_KEYS: Record<string, BackseatAction> = {
  Digit1: { tool: 'fire_item', direction: 'forward' }, Digit2: { tool: 'fire_item', direction: 'backward' }, Digit3: { tool: 'drop_defense' },
  Digit4: { tool: 'use_boost' }, Digit5: { tool: 'swap_items' }, KeyQ: { tool: 'slide_attack', side: 'left' }, KeyE: { tool: 'slide_attack', side: 'right' },
};
const DEAD_ZONE = .16;
const isField = (target: EventTarget | null) => target instanceof Element && target.closest('input,textarea,select,button,a,summary') !== null;

/** The driver's keyboard, gamepad and touch screen, read once per frame. */
export class Input {
  private readonly down = new Set<string>();
  private touch: { id: number; from: number; steer: number } | null = null;
  private touchDrift: number | null = null;
  private touched = false;
  private steer = 0;
  private padStart = false;
  /** While a race runs. Otherwise the keys belong to the page. */
  active = false;
  onBackseat: (action: BackseatAction) => void = () => {};
  onStart: () => void = () => {};

  constructor(surface: HTMLElement, signal: AbortSignal) {
    window.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || !this.active || (isField(event.target) && event.code !== 'Space' && !event.code.startsWith('Arrow'))) return;
      const backseat = BACKSEAT_KEYS[event.code];
      if (DRIVER_KEYS[event.code]) { this.down.add(event.code); event.preventDefault(); }
      else if (backseat && !event.repeat) { this.onBackseat(backseat); event.preventDefault(); }
    }, { signal });
    window.addEventListener('keyup', event => { this.down.delete(event.code); }, { signal });
    const release = () => { this.down.clear(); this.touch = null; this.touchDrift = null; };
    window.addEventListener('blur', release, { signal });
    document.addEventListener('visibilitychange', release, { signal });

    surface.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' || !this.active) return;
      this.touched = true;
      const { left, width } = surface.getBoundingClientRect();
      if (event.clientX - left < width / 2) this.touch = { id: event.pointerId, from: event.clientX, steer: 0 };
      else this.touchDrift = event.pointerId;
      surface.setPointerCapture(event.pointerId);
    }, { signal });
    surface.addEventListener('pointermove', event => {
      if (this.touch?.id === event.pointerId) this.touch.steer = Math.max(-1, Math.min(1, (event.clientX - this.touch.from) / 60));
    }, { signal });
    const lift = (event: PointerEvent) => {
      if (this.touch?.id === event.pointerId) this.touch = null;
      if (this.touchDrift === event.pointerId) this.touchDrift = null;
    };
    surface.addEventListener('pointerup', lift, { signal });
    surface.addEventListener('pointercancel', lift, { signal });
  }

  private held(what: string) { return [...this.down].some(code => DRIVER_KEYS[code] === what); }

  read(dt: number): DriverInput {
    const pad = navigator.getGamepads?.().find(one => one?.connected && one.mapping === 'standard') ?? null;
    const pressed = (index: number) => pad?.buttons[index]?.pressed ?? false;
    const start = pressed(9) || (!this.active && pressed(0));
    if (start && !this.padStart) this.onStart();
    this.padStart = start;
    const keys = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    // A key is all or nothing, so it ramps up. A stick is already exact.
    this.steer += Math.max(-7 * dt, Math.min(7 * dt, keys - this.steer));
    if (keys === 0 && Math.abs(this.steer) < .05) this.steer = 0;
    const stick = pad ? pad.axes[0] ?? 0 : 0, cross = (pressed(15) ? 1 : 0) - (pressed(14) ? 1 : 0);
    const analog = this.touch ? this.touch.steer : cross || (Math.abs(stick) > DEAD_ZONE ? (stick - Math.sign(stick) * DEAD_ZONE) / (1 - DEAD_ZONE) : 0);
    const brake = this.held('brake') || (pad?.buttons[6]?.value ?? 0) > .3 || pressed(1);
    const gas = Math.max(this.held('gas') || pressed(0) || (this.touched && !brake) ? 1 : 0, pad?.buttons[7]?.value ?? 0);
    return { steer: analog || this.steer, throttle: gas, brake, drift: this.held('drift') || pressed(5) || pressed(4) || this.touchDrift !== null };
  }
}
