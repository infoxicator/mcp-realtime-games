import * as THREE from 'three';
import type { Kart } from './kart';
import { disposeTree, drawn, part, type Kit } from './kit';
import { halo, itemModel } from './models';
import type { Item, Race } from './race';

const { damp, clamp } = THREE.MathUtils;
const SCALE = 2.1;
/** The middle of the round helmet in the model. */
const HEAD = { y: .6, radius: .447 };
const matt = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .42, ...extra });
const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh);
  return mesh;
};

/** How a kart looks. It reads the kart, and never changes it. */
export class Rig {
  readonly group = new THREE.Group();
  /** Leans, squashes and spins inside the group, which only follows the road. */
  private readonly body = new THREE.Group();
  /** Where the back seat is fixed. */
  get seat() { return this.body; }
  readonly wheels: THREE.Mesh[];
  private readonly driver: THREE.Mesh;
  private readonly flames: THREE.Mesh[] = [];
  private readonly booster = new THREE.Group();
  private roll = 0;
  private slip = 0;
  private hop = 0;
  private squash = 0;
  private spin = 0;
  private drifting = false;
  private airborne = false;
  private loot: { item: Item; model: THREE.Object3D } | null = null;

  constructor(kit: Kit, readonly kart: Kart, number: number) {
    const { character } = kart, model = kit.model(`kart-${character.model}`);
    this.group.rotation.order = 'YXZ'; this.group.add(this.body);
    this.body.add(model); this.body.scale.setScalar(SCALE);
    this.driver = part(model, 'character');
    const suit = this.driver.material as THREE.MeshStandardMaterial, own = suit.clone();
    own.userData = {}; own.color.set(character.helmet); this.driver.material = own;
    this.wheels = ['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right'].map(name => { const wheel = part(model, name); wheel.rotation.order = 'YXZ'; return wheel; });

    // From behind, a stripe, a number and an antenna say who it is.
    const stripe = matt(character.stripe), dark = matt(0x1c2340);
    const crest = add(this.driver, new THREE.TorusGeometry(HEAD.radius - .012, .055, 8, 40, Math.PI * .74), stripe, 0, HEAD.y, 0);
    crest.rotation.set(0, Math.PI / 2, 0); crest.rotation.z = -.2; crest.scale.z = 1.5;
    const plate = drawn(128, 128, context => {
      context.fillStyle = '#ffffff'; context.beginPath(); context.arc(64, 64, 62, 0, 7); context.fill(); context.strokeStyle = '#1c2340'; context.lineWidth = 7; context.stroke();
      context.fillStyle = '#1c2340'; context.font = 'italic 800 96px "Barlow Condensed", sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(String(number), 60, 70);
    });
    const badge = add(this.driver, new THREE.CircleGeometry(.17, 24), matt(0xffffff, { map: plate }), 0, HEAD.y + .1, -HEAD.radius - .055);
    badge.rotation.set(.2, Math.PI, 0); badge.castShadow = false;
    for (const side of [-1, 1]) { const ear = add(this.driver, new THREE.CylinderGeometry(.12, .12, .07, 18), stripe, side * (HEAD.radius + .005), HEAD.y, -.02); ear.rotation.z = Math.PI / 2; }
    add(this.driver, new THREE.CylinderGeometry(.012, .018, .3, 6), dark, .3, HEAD.y + .47, -.08).rotation.z = -.35;
    add(this.driver, new THREE.SphereGeometry(.052, 12, 8), matt(character.color, { emissive: character.color, emissiveIntensity: .7 }), .352, HEAD.y + .61, -.08);

    for (const side of [-1, 1]) {
      const flame = add(this.booster, new THREE.ConeGeometry(.12, .8, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb347).multiplyScalar(1.6), transparent: true, opacity: .9, depthWrite: false, side: THREE.DoubleSide }), side * .16, .32, -.5);
      flame.castShadow = false; this.flames.push(flame);
    }
    const glow = halo(0xff8a2a, 1); glow.position.set(0, .32, -.75); this.booster.add(glow);
    this.booster.visible = false; this.body.add(this.booster);
  }

  land(strength: number) { this.squash = Math.max(this.squash, strength); }

  /** What a rival holds floats over its helmet, so that the back seat can see what a bash would steal. */
  carry(item: Item | null, clock: number) {
    if (this.loot?.item !== item) {
      if (this.loot) { this.group.remove(this.loot.model); disposeTree(this.loot.model); }
      this.loot = item && { item, model: itemModel(item) };
      if (this.loot) { this.loot.model.scale.setScalar(.72); this.group.add(this.loot.model); }
    }
    if (this.loot) { this.loot.model.position.set(0, 2.75 + Math.sin(clock * 3 + this.kart.lateral) * .1, 0); this.loot.model.rotation.y = clock * 2; }
  }

  update(dt: number, clock: number) {
    const { state } = this.kart, { position } = state;
    this.group.position.set(position.x, position.y, position.z);
    this.group.rotation.set(-state.pitch, state.heading, 0);
    if (state.drifting && !this.drifting) this.hop = 1;
    if (this.airborne && !state.airborne) this.land(.8);
    this.drifting = state.drifting; this.airborne = state.airborne;
    this.hop = Math.max(0, this.hop - dt * 4.2); this.squash = damp(this.squash, 0, 9, dt);
    const share = clamp(state.speed / 31, 0, 1.3), slide = state.drifting ? state.driftSide * (.42 + .16 * state.steer * state.driftSide) : 0;
    this.slip = damp(this.slip, slide, 10, dt);
    this.roll = damp(this.roll, state.steer * .07 * share + (state.drifting ? state.driftSide * .08 : 0), 10, dt);
    this.spin = state.spinOut ? this.spin + dt * 13 : damp(this.spin % (Math.PI * 2) > Math.PI ? this.spin % (Math.PI * 2) - Math.PI * 2 : this.spin % (Math.PI * 2), 0, 12, dt);
    const shake = state.speed > 2 ? Math.sin(clock * 47 + this.kart.lateral) * .008 * share : Math.sin(clock * 30) * .006, bounce = this.squash * Math.cos(this.squash * 9);
    this.body.position.y = .03 + Math.sin(this.hop * Math.PI) * .42 + shake + (state.spinOut ? Math.abs(Math.sin(clock * 9)) * .25 : 0);
    this.body.rotation.set(0, -this.slip + this.spin, this.roll);
    this.body.scale.set(SCALE * (1 + bounce * .12), SCALE * (1 - bounce * .24), SCALE * (1 + bounce * .06));
    this.driver.rotation.z = damp(this.driver.rotation.z, -state.steer * .16 - (state.drifting ? state.driftSide * .14 : 0), 9, dt);
    this.driver.rotation.y = damp(this.driver.rotation.y, -state.steer * .3 - this.slip * -.6, 9, dt);
    this.wheels.forEach((wheel, i) => { wheel.rotation.x += state.speed * dt / .44; if (i < 2) wheel.rotation.y = damp(wheel.rotation.y, state.drifting ? this.slip * 1.1 : -state.steer * .42, 14, dt); });
    this.booster.visible = state.boost;
    if (state.boost) for (const [i, flame] of this.flames.entries()) flame.scale.set(1, 1, .8 + .35 * Math.sin(clock * 51 + i * 2) + .2 * Math.sin(clock * 83));
  }
}

/** ChatGPT's astronaut on the back of the player's kart. It looks at the camera, which is what its own eyes see. */
export class BackSeat {
  readonly root = new THREE.Group();
  private readonly figure = new THREE.Group();
  private readonly hands = new THREE.Group();
  private readonly glove = new THREE.Group();
  private readonly spring: THREE.Mesh;
  private readonly fist: THREE.Mesh;
  private readonly light: THREE.MeshStandardMaterial;
  private held: Item | null = null;
  private turn = 0;
  private facing = 0;
  private faceUntil = 0;
  private toss = 0;
  private lean = 0;

  constructor(kit: Kit) {
    const cyan = matt(0x16b9d9, { roughness: .35, emissive: 0x16b9d9, emissiveIntensity: .2 }), white = matt(0xffffff), body = part(kit.model('kart-oopi'), 'character');
    const suit = body.material.clone(); suit.userData = {}; suit.color.set(0x86ecff); suit.roughness = .4; suit.emissive.set(0x0fa9cc); suit.emissiveIntensity = .09; body.material = suit;
    body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.castShadow = true; this.figure.add(body);
    this.light = matt(0xffffff, { emissive: 0x25e0ff, emissiveIntensity: 1.1 });
    // The crest ends above the visor, so that the face stays free.
    add(this.figure, new THREE.TorusGeometry(HEAD.radius - .012, .05, 8, 30, Math.PI * .66), white, 0, HEAD.y, -.01).rotation.set(0, Math.PI / 2, -.35, 'YXZ');
    for (const side of [-1, 1]) { const ear = add(this.figure, new THREE.CylinderGeometry(.13, .13, .08, 18), white, side * HEAD.radius, HEAD.y, 0); ear.rotation.z = Math.PI / 2; add(this.figure, new THREE.SphereGeometry(.07, 12, 8), this.light, side * (HEAD.radius + .05), HEAD.y, 0).castShadow = false; }
    // The step it stands on, with a rail to hold.
    const step = add(this.root, new THREE.CapsuleGeometry(.13, .5, 6, 16).rotateZ(Math.PI / 2), cyan, 0, -.02, -.02); step.scale.set(1, .62, 1.35);
    for (const side of [-1, 1]) add(this.root, new THREE.CylinderGeometry(.028, .028, .3, 8), white, side * .3, .1, .1);
    this.root.add(this.figure); this.figure.scale.setScalar(.74); this.root.position.set(0, .46, -.76);
    this.hands.position.set(0, 1.22, 0); this.root.add(this.hands);
    // A boxing glove on a spring, for the bash.
    this.spring = add(this.glove, new THREE.CylinderGeometry(.07, .07, 1, 10, 6).rotateZ(Math.PI / 2).translate(.5, 0, 0), matt(0xdfe6f5, { metalness: .3 }));
    this.fist = add(this.glove, new THREE.SphereGeometry(.24, 18, 12), matt(0x25e0ff, { emissive: 0x25e0ff, emissiveIntensity: .35 }));
    add(this.fist, new THREE.SphereGeometry(.1, 12, 8), matt(0x25e0ff, { emissive: 0x25e0ff, emissiveIntensity: .35 }), -.04, .14, .14);
    this.glove.position.set(0, .28, 0); this.glove.visible = false; this.root.add(this.glove);
  }

  /** Turns to throw. Forward is away from the camera. */
  throwIt(forward: boolean, clock: number) { this.toss = 1; if (forward) { this.facing = Math.PI; this.faceUntil = clock + .75; } }

  update(dt: number, clock: number, race: Race) {
    if (clock > this.faceUntil) this.facing = 0;
    this.turn = damp(this.turn, this.facing, 17, dt);
    this.toss = Math.max(0, this.toss - dt * 2.8);
    const reach = race.slide ? Math.sin(Math.min(1, race.slide.age / 1.05) * Math.PI) : 0, side = race.slide?.side === 'left' ? 1 : -1, hop = Math.sin(this.toss * Math.PI), idle = Math.sin(clock * 5) * .02;
    this.lean = damp(this.lean, reach * side, 22, dt);
    // The figure looks back, so the front of the model turns half a circle.
    this.figure.rotation.set(-hop * .35, Math.PI + this.turn, this.lean * .55);
    this.figure.position.set(this.lean * .3, idle + hop * .22 + Math.abs(this.lean) * .06, 0);
    this.figure.scale.set(.74 * (1 - hop * .1), .74 * (1 + hop * .16), .74 * (1 - hop * .1));
    this.glove.visible = Math.abs(this.lean) > .05;
    if (this.glove.visible) {
      const out = .25 + Math.abs(this.lean) * 1.15;
      this.glove.rotation.y = this.lean > 0 ? 0 : Math.PI; this.spring.scale.x = out; this.fist.position.x = out + .16;
    }
    this.light.emissiveIntensity = .9 + .5 * Math.sin(clock * 6);
    if (this.held !== race.ready) {
      this.held = race.ready;
      for (const child of [...this.hands.children]) { this.hands.remove(child); disposeTree(child); }
      if (this.held) { const model = itemModel(this.held); model.scale.setScalar(.3); this.hands.add(model); }
    }
    this.hands.visible = this.toss < .15;
    this.hands.position.y = 1.08 + Math.sin(clock * 3.2) * .035; this.hands.rotation.y = clock * 1.6;
  }
}
