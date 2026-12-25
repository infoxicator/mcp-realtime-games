import { RAIL, HALF_WIDTH, type Road } from './road';

export interface DriverInput { steer: number; throttle: number; brake: boolean; drift: boolean }
export interface Character { name: string; model: string; color: number; helmet: number; stripe: number; speed: number; handling: number }

export const TOP_SPEED = 31, BOOST_SPEED = 46;
const ACCELERATION = 21, BRAKING = 42, REVERSE = -9, GRAVITY = 30;
const STEER_FAST = 1.55, STEER_SLOW = 2.7;
/** A drift is worth a small boost from here, and a large one when it is full. */
export const DRIFT_READY = .45;

const damp = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** How a kart drives. It knows nothing about its looks, so the tests run it without a screen. */
export class Kart {
  /** From the start line, and from the middle of the road. */
  s = 0;
  lateral = 0;
  finished = false;
  place = 0;
  /** Rivals drive a little faster or slower than the player. */
  cruise = TOP_SPEED;
  invincible = false;
  readonly state = {
    position: { x: 0, y: 0, z: 0 }, heading: 0, pitch: 0, speed: 0, vY: 0, steer: 0, airborne: false, airTime: 0,
    spinOut: false, boost: false, drifting: false, driftSide: 0, driftCharge: 0, offRoad: false,
  };
  onDriftBoost: (full: boolean) => void = () => {};
  onLand: (airTime: number) => void = () => {};
  onPad: () => void = () => {};
  onRail: () => void = () => {};

  private controls: DriverInput = { steer: 0, throttle: 0, brake: false, drift: false };
  private boostLeft = 0;
  private spinLeft = 0;
  private safeLeft = 0;
  private push = 0;
  private railAt = 0;
  private clock = 0;

  constructor(readonly road: Road, readonly character: Character, readonly isPlayer: boolean, s: number, lateral: number) { this.moveTo(s, lateral); }

  moveTo(s: number, lateral: number) {
    const at = this.road.space.at(s, lateral);
    this.s = this.road.space.wrap(s); this.lateral = lateral;
    Object.assign(this.state.position, { x: at.x, y: this.road.ground(s, lateral), z: at.z });
    this.state.heading = at.heading; this.state.vY = 0; this.state.airborne = false;
  }
  setControls(controls: DriverInput) { this.controls = controls; }
  get input(): Readonly<DriverInput> { return this.controls; }
  boost(seconds: number) { this.boostLeft = Math.max(this.boostLeft, seconds); this.state.boost = true; }
  /** Shoves the kart sideways. Right is positive. */
  shove(speed: number) { this.push = speed; }
  hit() {
    if (this.invincible) return;
    this.spinLeft = 1.4; this.safeLeft = 3; this.invincible = true; this.boostLeft = 0;
    Object.assign(this.state, { spinOut: true, boost: false, drifting: false, driftCharge: 0, speed: this.state.speed * .3 });
  }

  /** Only the clocks, while something else moves the kart. */
  tick(dt: number) {
    this.clock += dt;
    this.boostLeft = Math.max(0, this.boostLeft - dt); this.state.boost = this.boostLeft > 0;
    this.spinLeft = Math.max(0, this.spinLeft - dt); this.state.spinOut = this.spinLeft > 0;
    this.safeLeft = Math.max(0, this.safeLeft - dt); this.invincible = this.safeLeft > 0;
  }

  update(dt: number) {
    this.tick(dt);
    const { state, road, controls } = this, { space } = road, { position } = state;
    state.steer = damp(state.steer, state.spinOut ? 0 : controls.steer, 11, dt);
    this.drift(dt);

    const share = Math.min(1, Math.abs(state.speed) / TOP_SPEED);
    let turn = state.drifting ? state.driftSide * (1.32 + .82 * state.steer * state.driftSide) : state.steer * (STEER_SLOW + (STEER_FAST - STEER_SLOW) * share) * Math.min(1, Math.abs(state.speed) / 4) * Math.sign(state.speed || 1);
    if (state.airborne) turn *= .35;
    state.heading -= turn * dt;
    // A light hand on the wheel, which keeps beginners on the road.
    const way = space.at(this.s + 3).heading;
    state.heading += wrapAngle(way - state.heading) * (1 - Math.exp(-(state.drifting ? .15 : .42) * share * dt));

    state.offRoad = Math.abs(this.lateral) > HALF_WIDTH + .9 && !state.airborne;
    const limit = state.spinOut ? 0 : state.boost ? BOOST_SPEED : this.cruise * (state.offRoad ? .55 : 1);
    if (state.boost) state.speed = Math.min(limit, state.speed + 60 * dt);
    else if (controls.brake && !state.spinOut) state.speed = Math.max(REVERSE, state.speed - BRAKING * dt);
    else if (controls.throttle > .02 && !state.spinOut && state.speed < limit) state.speed = Math.min(limit, state.speed + ACCELERATION * controls.throttle * (1.15 - .75 * share) * dt);
    else state.speed -= Math.sign(state.speed) * Math.min(Math.abs(state.speed), (state.spinOut ? 16 : 5) * dt);
    if (state.speed > limit) state.speed = Math.max(limit, state.speed - (state.offRoad ? 34 : 15) * dt);

    const x = Math.sin(state.heading), z = Math.cos(state.heading);
    this.push = damp(this.push, 0, 3.5, dt);
    position.x += (x * state.speed - z * this.push) * dt;
    position.z += (z * state.speed + x * this.push) * dt;
    this.settle(dt);
  }

  private drift(dt: number) {
    const { state, controls } = this;
    if (!state.drifting) {
      if (controls.drift && !state.spinOut && !state.airborne && state.speed > 13 && Math.abs(controls.steer) > .25) Object.assign(state, { drifting: true, driftSide: Math.sign(controls.steer), driftCharge: 0 });
      return;
    }
    if (state.speed > 11 && controls.drift && !state.spinOut) {
      // Steering into the corner charges faster.
      state.driftCharge = Math.min(1, state.driftCharge + dt * (.5 + .28 * Math.max(0, state.steer * state.driftSide)));
      return;
    }
    if (!state.spinOut && !controls.drift && state.driftCharge >= DRIFT_READY) {
      const full = state.driftCharge >= .98;
      this.boost(full ? 1.3 : .7);
      this.onDriftBoost(full);
    }
    state.drifting = false; state.driftCharge = 0; state.driftSide = 0;
  }

  /** Keeps the kart between the rails, and on the ground or in the air. */
  private settle(dt: number) {
    const { state, road } = this, { space } = road, { position } = state;
    let { s, lateral } = space.project(position.x, position.z, this.s);
    const wall = RAIL - 1;
    if (Math.abs(lateral) > wall) {
      const side = Math.sign(lateral), at = space.at(s, side * wall), into = wrapAngle(state.heading - at.heading) * -side;
      position.x = at.x; position.z = at.z; lateral = side * wall;
      if (into > 0) { state.heading += side * into * .75; state.speed *= 1 - Math.min(.45, into * .6); }
      this.push = -side * 4;
      if (this.clock - this.railAt > .5) { this.railAt = this.clock; this.onRail(); }
    }
    this.s = s; this.lateral = lateral;
    if (road.onPad(s, lateral) && !state.airborne && !state.spinOut) { if (this.boostLeft < .3) this.onPad(); this.boost(.75); }

    const ground = road.ground(s, lateral);
    if (state.airborne) {
      state.vY -= GRAVITY * dt; position.y += state.vY * dt; state.airTime += dt;
      if (position.y <= ground) {
        const { airTime } = state;
        Object.assign(state, { airborne: false, vY: 0, airTime: 0 }); position.y = ground;
        if (airTime > .55 && !state.spinOut) this.boost(.5);
        this.onLand(airTime);
      }
    } else {
      // Looks a moment ahead, because the road only has one height for each metre.
      const T = .13, rise = Math.max(-20, Math.min(20, (ground - position.y) / Math.max(dt, .001))), later = position.y + state.vY * T - GRAVITY * T * T / 2;
      if (state.vY > 1.5 && later > road.ground(s + state.speed * T, lateral) + .2) { state.airborne = true; state.airTime = 0; position.y += state.vY * dt; }
      else { state.vY = damp(state.vY, rise, 30, dt); position.y = ground; }
    }
    const slope = state.airborne ? Math.atan2(state.vY * .5, Math.max(12, state.speed)) : Math.atan2(road.ground(s + 1, lateral) - road.ground(s - 1, lateral), 2);
    state.pitch = damp(state.pitch, Math.max(-.5, Math.min(.5, slope)), 12, dt);
  }
}

/** Drives a kart along its own lane. Rivals wait for a slow player, and chase a fast one. */
export class Driver {
  private lane: number;
  constructor(private readonly kart: Kart, private readonly index: number) { this.lane = ((index * .618) % 1 - .5) * 7; }

  update(time: number, aheadOfPlayer: number) {
    const { kart } = this, { space } = kart.road, { state, character } = kart;
    const target = this.lane + Math.sin(time * .35 + this.index * 2) * 1.4, reach = 7 + Math.abs(state.speed) * .32;
    const at = space.at(kart.s + reach, target), want = Math.atan2(at.x - state.position.x, at.z - state.position.z);
    const error = wrapAngle(want - state.heading), bend = wrapAngle(space.at(kart.s + 14).heading - space.at(kart.s).heading);
    if (!kart.isPlayer) kart.cruise = TOP_SPEED * (.935 + character.speed * .02 + Math.max(-.09, Math.min(.09, -aheadOfPlayer * .0016)));
    const steer = Math.max(-1, Math.min(1, -error * 2.6)), side = -Math.sign(bend);
    // A drift always turns at least a little, so it ends when the road no longer does, or when it runs wide.
    const drift = state.drifting ? Math.abs(bend) > .2 && state.driftSide === side && steer * side > -.55 && Math.abs(kart.lateral) < HALF_WIDTH - 1 : Math.abs(bend) > .33 && steer * side > .2 && !kart.finished;
    kart.setControls({ steer, throttle: 1, brake: false, drift });
  }
}
