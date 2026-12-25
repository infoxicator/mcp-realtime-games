import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { makeRace, type CourseId } from './course';
import { Particles, SkidMarks } from './effects';
import { disposeTree, type Kit } from './kit';
import { ITEM_COLORS, halo, itemModel, threatModel } from './models';
import type { Race, RaceEvent, Runner } from './race';
import { BackSeat, Rig } from './rig';
import { World } from './world';

/** The picture is always this shape, so the driver and the back seat see the same. */
export const VIEW = { width: 1280, height: 720 };
export const MIRROR = { x: 420, y: 14, width: 440, height: 118 };

const FOV = 64;
const { damp, clamp, lerp } = THREE.MathUtils;

interface Cast {
  race: Race;
  rigs: Rig[];
  boxes: THREE.Object3D[];
  backSeat: BackSeat;
  /** Everything that comes and goes, by a name that lasts as long as the thing itself. */
  props: Map<string, THREE.Object3D>;
  root: THREE.Group;
}
/** What a slow computer gives up, in this order. */
const QUALITY = [{ pixels: 1.5, corners: true }, { pixels: 1.25, corners: false }, { pixels: 1, corners: false }, { pixels: .75, corners: false }];

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(FOV, VIEW.width / VIEW.height, .1, 3400);
  private readonly mirrorCamera = new THREE.PerspectiveCamera(40, MIRROR.width / MIRROR.height, .3, 3400);
  private readonly mirrorTarget = new THREE.WebGLRenderTarget(MIRROR.width, MIRROR.height, { type: THREE.HalfFloatType, samples: 4 });
  private readonly glassScene = new THREE.Scene();
  private readonly glassCamera = new THREE.OrthographicCamera(0, VIEW.width, VIEW.height, 0, -1, 1);
  private world!: World;
  private cast!: Cast;
  private composer!: EffectComposer;
  private corners!: GTAOPass;
  private bloom!: UnrealBloomPass;
  private readonly particles = new Particles();
  private readonly skidMarks = new SkidMarks();
  private readonly threat = threatModel();
  private clock = 0;
  private frame = 0;
  private skidAge = 0;
  private shake = 0;
  /** An index into QUALITY. */
  quality = 0;
  private readonly recent: number[] = [];
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private snapCamera = true;
  private way = 0;
  private rise = 0;
  /** From 1 to 0, while the camera flies from the lobby to its place behind the kart. */
  private swoop = 0;

  constructor(readonly canvas: HTMLCanvasElement, private readonly kit: Kit) {
    // The composer smooths the edges, so the canvas itself need not.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    // It keeps amber amber and cyan cyan, which are how the two seats are told apart.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Several passes draw the same scene, and its shadows are drawn once.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.autoClear = false;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(MIRROR.width, MIRROR.height), new THREE.MeshBasicMaterial({ map: this.mirrorTarget.texture, depthTest: false, side: THREE.DoubleSide }));
    glass.position.set(MIRROR.x + MIRROR.width / 2, VIEW.height - MIRROR.y - MIRROR.height / 2, 0);
    // Left stays left, like in a real mirror.
    glass.scale.x = -1;
    this.glassScene.add(glass);
    this.threat.group.visible = false;
  }

  get race() { return this.cast.race; }

  /** Builds the course if it is a different one, and puts a new race on its grid. */
  load(id: CourseId, laps?: number): Race {
    if (this.cast) { this.world.scene.remove(this.cast.root); disposeTree(this.cast.root); this.skidMarks.clear(); }
    const { race, karts, road } = makeRace(id, { laps }), fresh = this.world?.id !== id;
    if (fresh) {
      this.world?.scene.remove(this.particles.points, this.skidMarks.mesh, this.threat.group);
      this.world?.dispose();
      this.world = new World(id, road, this.kit);
      this.world.scene.add(this.particles.points, this.skidMarks.mesh, this.threat.group);
      this.renderer.toneMappingExposure = this.world.exposure;
    }
    const { scene } = this.world, root = new THREE.Group(), backSeat = new BackSeat(this.kit);
    const rigs = karts.map((kart, index) => new Rig(this.kit, kart, kart.isPlayer ? 1 : index + 2));
    for (const rig of rigs) { root.add(rig.group); if (rig.kart.isPlayer) rig.seat.add(backSeat.root); }
    const boxes = race.boxes.map(({ s, lateral }) => {
      const box = this.kit.model('item-box'), at = race.space.at(s, lateral);
      box.position.set(at.x, at.y + .5, at.z); root.add(box);
      return box;
    });
    scene.add(root);
    this.cast = { race, rigs, boxes, backSeat, props: new Map(), root };
    race.on(event => this.react(event));
    this.snapCamera = true;
    if (fresh) this.buildPasses();
    // Shaders compile now, and not in the first corner.
    const warm = (['comet', 'bouncer', 'slick', 'boost'] as const).map(item => { const model = itemModel(item); model.position.y = -60; scene.add(model); return model; });
    this.threat.group.visible = true;
    this.renderer.compile(scene, this.camera);
    this.threat.group.visible = false;
    for (const model of warm) { scene.remove(model); disposeTree(model); }
    return race;
  }

  private buildPasses() {
    this.composer?.dispose(); this.corners?.dispose(); this.bloom?.dispose();
    const { scene, flat } = this.world, { width, height } = VIEW;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.corners = new GTAOPass(scene, this.camera, width, height);
    this.corners.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 1.2, scale: 1.2, samples: 12 });
    this.corners.blendIntensity = .75;
    // Glows and far things have no corners. Without this they would leave dark squares.
    const pass = this.corners as unknown as { overrideVisibility: () => void }, hide = pass.overrideVisibility.bind(this.corners);
    pass.overrideVisibility = () => {
      hide();
      for (const thing of flat) thing.visible = false;
      this.skidMarks.mesh.visible = false; this.threat.group.visible = false;
      this.cast.root.traverse(part => { if (part instanceof THREE.Sprite || (part instanceof THREE.Mesh && (part.material as THREE.Material).transparent)) part.visible = false; });
    };
    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), .16, .5, .92);
    this.composer.addPass(this.corners); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.setQuality(this.quality);
  }

  private setQuality(level: number) {
    this.quality = level;
    const { pixels, corners } = QUALITY[level], ratio = Math.min(window.devicePixelRatio || 1, pixels);
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(VIEW.width, VIEW.height, false);
    this.composer.setPixelRatio(ratio); this.composer.setSize(VIEW.width, VIEW.height);
    // Half the size is enough for soft shadows and for glow.
    this.corners.setSize(VIEW.width * ratio / 2, VIEW.height * ratio / 2); this.bloom.setSize(VIEW.width * ratio / 2, VIEW.height * ratio / 2);
    this.corners.enabled = corners;
  }
  /** Steps down when most frames of the last two seconds came late. */
  private watchSpeed(dt: number) {
    if (document.hidden || dt > .09) { this.recent.length = 0; return; }
    this.recent.push(dt);
    if (this.recent.length < 120) return;
    const middle = this.recent.sort((a, b) => a - b)[60];
    this.recent.length = 0;
    if (middle > .0195 && this.quality < QUALITY.length - 1) this.setQuality(this.quality + 1);
  }

  // --- What happens in the race ----------------------------------------------------------------------------------

  private react(event: RaceEvent) {
    const { race, backSeat, rigs } = this.cast;
    const burst = (kind: Parameters<Particles['emit']>[0], s: number, lateral: number, options = {}) => { const at = race.space.at(s, lateral); this.particles.emit(kind, at.x, at.y + 1, at.z, options); };
    const here = (kind: Parameters<Particles['emit']>[0], options = {}) => { const { x, y, z } = race.player.kart.state.position; this.particles.emit(kind, x, y + .8, z, options); };
    if (event.type === 'action' && event.result.applied) {
      const { action } = event;
      if (action.tool === 'fire_item') backSeat.throwIt(action.direction === 'forward', this.clock);
      else if (action.tool !== 'slide_attack') backSeat.throwIt(false, this.clock);
      if (action.tool === 'use_boost') { this.shake = .4; here('smoke', { count: 14 }); }
    } else if (event.type === 'struck') { this.shake = 1; here('burst', { count: 46 }); here('smoke', { count: 18 }); }
    else if (event.type === 'blocked') { this.shake = .5; burst('burst', event.s, event.lateral, { count: 40 }); burst('star', event.s, event.lateral, { count: 40, size: 1.5 }); burst('smoke', event.s, event.lateral, { count: 8 }); }
    else if (event.type === 'rival-hit') { const { s, lateral } = race.runners[event.runner]; burst(event.by === 'slick' ? 'splash' : 'burst', s, lateral, { count: 40, size: 1.3 }); burst('smoke', s, lateral, { count: 10 }); if (event.by === 'bash') { this.shake = .5; burst('star', s, lateral, { count: 26 }); } }
    else if (event.type === 'shot-broke') burst('smoke', event.s, event.lateral, { count: 8 });
    else if (event.type === 'pickup') here('star', { count: 30, spread: 1 });
    else if (event.type === 'gate-open') { here('star', { count: 60, size: 1.7, spread: 1.4 }); this.shake = .5; }
    else if (event.type === 'drift-boost' || event.type === 'pad') { here('spark', { count: 26, size: 1.4 }); this.shake = Math.max(this.shake, .25); }
    else if (event.type === 'land') { here('dust', { count: 22, size: 1.6, spread: 1 }); this.shake = Math.max(this.shake, Math.min(.6, event.airTime * .4)); }
    else if (event.type === 'bump') { this.shake = Math.max(this.shake, .2); here('spark', { count: 8 }); }
    else if (event.type === 'rail') { this.shake = Math.max(this.shake, .22); rigs.find(rig => rig.kart.isPlayer)!.land(.4); }
    else if (event.type === 'lap' || event.type === 'finish') for (const side of [-1, 1]) { const at = race.space.at(4, side * 10.5); this.particles.emit('confetti', at.x, at.y + 2, at.z, { count: 110, spread: 1.5 }); }
  }

  /** Makes a prop on the first call, and moves it on all others. */
  private prop(seen: Set<string>, name: string, make: () => THREE.Object3D) {
    seen.add(name);
    let model = this.cast.props.get(name);
    if (!model) { model = make(); this.cast.props.set(name, model); this.cast.root.add(model); }
    return model;
  }

  private sync(dt: number) {
    const { race, boxes, props, root, rigs, backSeat } = this.cast, { space, player } = race, { clock, particles } = this, seen = new Set<string>();
    race.boxes.forEach((box, i) => {
      const model = boxes[i], size = box.back > 0 ? 0 : 3.2;
      model.scale.setScalar(damp(model.scale.x, size, size ? 6 : 24, dt));
      model.visible = model.scale.x > .02;
      model.rotation.set(Math.sin(clock * 1.3 + i) * .18, clock * 1.6 + i, 0);
    });
    for (const shot of race.shots) {
      const at = space.at(shot.s, shot.lateral), hops = shot.kind === 'bouncer', model = this.prop(seen, `shot-${shot.id}`, () => {
        const made = new THREE.Group(), ball = itemModel(shot.kind), glow = halo(ITEM_COLORS[shot.kind], 3.6);
        ball.scale.setScalar(1.35); glow.position.y = .8; made.add(ball, glow);
        return made;
      });
      model.position.set(at.x, at.y + .15 + (hops ? Math.abs(Math.sin(shot.age * 11)) * .9 : Math.sin(clock * 9) * .1), at.z);
      model.rotation.y = at.heading; model.children[0].rotation.y = clock * 13 * shot.direction;
      particles.emit('star', at.x, model.position.y + .8, at.z, { count: 2, color: ITEM_COLORS[shot.kind], size: .9 });
    }
    for (const trap of race.traps) {
      const k = Math.min(1, trap.age / trap.flight), from = trap.from;
      const s = trap.age < trap.flight ? from + space.gap(from, trap.s) * k : trap.s, at = space.at(s, lerp(trap.fromLateral, trap.lateral, k));
      const model = this.prop(seen, `trap-${trap.id}`, () => itemModel('slick')), wobble = Math.sin(clock * 5 + trap.id) * .06;
      model.scale.set(1.45 * (1 + wobble), 1.45 * (1 - wobble), 1.45 * (1 + wobble));
      model.position.set(at.x, at.y + .03 + Math.sin(k * Math.PI) * 3.2, at.z);
      model.rotation.y = at.heading + (k < 1 ? clock * 12 : 0);
    }
    if (race.guard) {
      const { kind, age, duration } = race.guard, model = this.prop(seen, `guard-${kind}`, () => { const made = itemModel(kind); made.scale.setScalar(1.15); return made; });
      const { x, y, z } = player.kart.state.position, { heading } = player.kart.state, back = 2.9 * Math.min(1, age * 5);
      model.position.set(x - Math.sin(heading) * back, y + .05 + Math.abs(Math.sin(clock * 9)) * .14, z - Math.cos(heading) * back);
      model.rotation.y = heading + Math.sin(clock * 7) * .3;
      // It blinks before it falls off.
      model.visible = duration - age > 1.5 || Math.floor(clock * 8) % 2 === 0;
    }
    for (const [name, model] of props) if (!seen.has(name)) { root.remove(model); disposeTree(model); props.delete(name); }

    const { threat } = this;
    threat.group.visible = race.threat !== null;
    if (race.threat) {
      const { s, lateral } = race.threatAt(), at = space.at(s, lateral);
      threat.group.position.set(at.x, at.y + .2, at.z); threat.group.rotation.y = at.heading;
      threat.core.rotation.set(clock * 7, clock * 5, 0); threat.ring.rotation.z = clock * 3; threat.glow.scale.setScalar(7 + Math.sin(clock * 14) * 1.4); threat.tail.scale.setScalar(1 + Math.sin(clock * 31) * .1);
      particles.emit('spark', at.x, at.y + 1.2, at.z, { count: 3, color: 0xff6a30, size: 2 });
    }

    rigs.forEach((rig, i) => {
      const { state } = rig.kart;
      rig.update(dt, clock);
      if (!rig.kart.isPlayer) rig.carry(race.runners[i].carries, clock);
      const x = Math.sin(state.heading), z = Math.cos(state.heading), { position } = state;
      if (state.drifting && !state.airborne) for (const side of [-1, 1]) {
        const slip = state.heading - state.driftSide * .45, bx = position.x - Math.sin(slip) * .85 - Math.cos(slip) * side * .62, bz = position.z - Math.cos(slip) * .85 + Math.sin(slip) * side * .62;
        // The colour says how much boost the drift is worth.
        if (rig.kart.isPlayer || this.frame % 3 === 0) particles.emit('spark', bx, position.y + .15, bz, { count: 2, color: state.driftCharge >= .98 ? 0xff4fd0 : state.driftCharge >= .45 ? 0xffa31a : 0xfff2c8, vx: -x * 5, vz: -z * 5, size: .8 + state.driftCharge });
        if (this.frame % 3 === 0) particles.emit('dust', bx, position.y + .2, bz, { vx: x * state.speed * .3, vz: z * state.speed * .3 });
      }
      if (state.offRoad && state.speed > 8 && this.frame % 3 === 0) particles.emit('dust', position.x - x, position.y + .2, position.z - z, { count: 2, color: 0xcfe6a0, size: 1.3 });
      if (state.boost && this.frame % 2 === 0) for (const side of [-1, 1]) particles.emit('spark', position.x - x * 1.6 - z * side * .34, position.y + .7, position.z - z * 1.6 + x * side * .34, { count: 1, vx: x * state.speed * .5, vz: z * state.speed * .5, size: 1.4 });
      if (state.spinOut && this.frame % 4 === 0) particles.emit('star', position.x, position.y + 2.4, position.z, { count: 1, color: 0xffe45c, spread: .7 });
    });
    backSeat.update(dt, clock, race);
    const { ring, film } = this.world.gate, live = race.boosting ? 1 : .35;
    ring.scale.setScalar(1 + Math.sin(clock * 5) * .03);
    film.material.opacity = .15 + live * .35 * (.7 + .3 * Math.sin(clock * 6));

    this.skidAge += dt;
    if (this.skidAge > .04) { this.skidAge = 0; rigs.forEach((rig, i) => this.skidMarks.leave(rig.kart, i)); }
  }

  // --- The cameras -----------------------------------------------------------------------------------------------

  private aimCamera(dt: number) {
    const { race } = this.cast, { kart } = race.player, { position, heading, speed } = kart.state;
    const target = this.tmp;
    if (race.phase === 'lobby' || race.phase === 'finished') {
      // Around the kart, to show both players.
      const turn = heading + Math.PI + (race.phase === 'lobby' ? Math.sin(this.clock * .25) * .7 - .45 : this.clock * .3), away = race.phase === 'lobby' ? 6.2 : 8;
      target.set(position.x + Math.sin(turn) * away, position.y + (race.phase === 'lobby' ? 2.1 : 3.4), position.z + Math.cos(turn) * away);
      this.swoop = 1;
      this.follow(target, 3, dt);
      this.look.lerp(target.set(position.x, position.y + 1.3, position.z), this.snapCamera ? 1 : 1 - Math.exp(-5 * dt));
    } else {
      const goal = kart.state.spinOut ? race.space.at(race.player.s).heading : heading;
      // Only the angle lags. If the place did too, the kart would drive away from the camera at speed.
      this.way = this.snapCamera ? goal : this.way + Math.atan2(Math.sin(goal - this.way), Math.cos(goal - this.way)) * (1 - Math.exp(-7 * dt));
      this.rise = this.snapCamera ? position.y : damp(this.rise, position.y, 9, dt);
      const back = 6.9 + clamp(speed / 46, 0, 1) * .8, x = Math.sin(this.way), z = Math.cos(this.way);
      const from = target.set(position.x - x * back, this.rise + 4.05, position.z - z * back);
      this.swoop = this.snapCamera ? 0 : Math.max(0, this.swoop - dt * 1.1);
      this.eye.lerp(from, 1 - this.swoop * this.swoop);
      this.look.lerp(target.set(position.x + x * 8, this.rise + 1.7, position.z + z * 8), 1 - this.swoop * this.swoop);
    }
    this.snapCamera = false;
    this.camera.position.copy(this.eye);
    if (this.shake > .01) {
      this.shake = damp(this.shake, 0, 5, dt);
      this.camera.position.x += Math.sin(this.clock * 71) * this.shake * .22;
      this.camera.position.y += Math.sin(this.clock * 83) * this.shake * .18;
    }
    this.camera.lookAt(this.look);
    const fov = FOV + (race.boosting && race.phase === 'racing' ? 9 : 0);
    if (Math.abs(this.camera.fov - fov) > .05) { this.camera.fov = damp(this.camera.fov, fov, 5, dt); this.camera.updateProjectionMatrix(); }
  }
  private follow(target: THREE.Vector3, speed: number, dt: number) { this.eye.lerp(target, this.snapCamera ? 1 : 1 - Math.exp(-speed * dt)); }

  private aimMirror() {
    const { position, heading } = this.cast.race.player.kart.state, x = Math.sin(heading), z = Math.cos(heading);
    this.mirrorCamera.position.set(position.x - x * 1.9, position.y + 2.5, position.z - z * 1.9);
    this.mirrorCamera.lookAt(position.x - x * 16, position.y + .9, position.z - z * 16);
  }

  // --- Every frame -----------------------------------------------------------------------------------------------

  update(dt: number) {
    this.clock += dt; this.frame++;
    this.watchSpeed(dt);
    this.sync(dt);
    this.aimCamera(dt);
    this.particles.update(dt);
    this.world.update(dt, this.cast.race.player.kart.state.position);
  }

  render() {
    const { renderer } = this, { race, backSeat, rigs } = this.cast, { scene } = this.world, mirror = race.phase === 'racing' || race.phase === 'countdown';
    // A rival right behind would fill the picture. The mirror still shows it.
    const close = mirror ? rigs.filter(({ kart }) => !kart.isPlayer && Math.hypot(kart.state.position.x - this.eye.x, kart.state.position.z - this.eye.z) < 3.6) : [];
    for (const { group } of close) group.visible = false;
    renderer.shadowMap.needsUpdate = true;
    this.composer.render();
    for (const { group } of close) group.visible = true;
    if (!mirror) return;
    // Twenty times a second is enough for a mirror.
    if (this.frame % 3 === 0) {
      this.aimMirror();
      const player = rigs.find(rig => rig.kart.isPlayer)!;
      backSeat.root.visible = player.group.visible = false;
      renderer.setRenderTarget(this.mirrorTarget);
      renderer.clear();
      renderer.render(scene, this.mirrorCamera);
      backSeat.root.visible = player.group.visible = true;
    }
    renderer.setRenderTarget(null);
    renderer.render(this.glassScene, this.glassCamera);
  }

  /** Where something on the road is in the picture, or null if it is behind the camera. */
  spot(runner: Runner, height = 2): { x: number; y: number } | null {
    const { x, y, z } = runner.kart.state.position, at = new THREE.Vector3(x, y + height, z).project(this.camera);
    return at.z > 1 ? null : { x: (at.x + 1) / 2 * VIEW.width, y: (1 - at.y) / 2 * VIEW.height };
  }

  dispose() { this.world.dispose(); disposeTree(this.cast.root); this.composer.dispose(); this.renderer.dispose(); }
}
