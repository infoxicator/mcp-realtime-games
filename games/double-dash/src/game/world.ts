import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AMBER, CYAN, COURSES, type CourseId } from './course';
import { disposeTree, drawn, part, type Kit } from './kit';
import { HALF_WIDTH, PAD_LENGTH, RAIL, RAMP, type Road } from './road';
import { FALLS, LAGOON, PEAK, SIZE, Terrain } from './terrain';

interface Look {
  sun: [number, number, number]; sunColor: number; sunPower: number;
  skyLight: number; groundLight: number; fill: number;
  sky: [number, number, number]; glow: number; fog: number; fogFar: number;
  shallow: number; deep: number; foam: number;
  grass: number; grassDark: number; sand: number; rock: number; rockDark: number;
  cloud: number; cloudGlow: number; cloudPower: number; exposure: number; lamps: boolean;
}
const LOOKS: Record<CourseId, Look> = {
  island: {
    sun: [-.55, .66, .42], sunColor: 0xfff0d2, sunPower: 3.1, skyLight: 0xc6e8ff, groundLight: 0xa6d482, fill: 1.8,
    sky: [0xb9ecff, 0x3aa2ff, 0x0d56d8], glow: 0xffd890, fog: 0xbfe9ff, fogFar: 620, shallow: 0x35e0d2, deep: 0x0f72cf, foam: 0xffffff,
    grass: 0x74d944, grassDark: 0x4cc441, sand: 0xffe4a6, rock: 0xe8ac74, rockDark: 0xc98256,
    cloud: 0xffffff, cloudGlow: 0xcfe9ff, cloudPower: .42, exposure: 1.02, lamps: false,
  },
  sunset: {
    sun: [-.62, .3, .5], sunColor: 0xffc48a, sunPower: 3.2, skyLight: 0xcdb8ff, groundLight: 0xffb8a0, fill: 2.2,
    sky: [0xffc07a, 0xf0628e, 0x43308f], glow: 0xffe29a, fog: 0xf79a8c, fogFar: 560, shallow: 0xff9f9a, deep: 0x5a3fa8, foam: 0xffe9dc,
    grass: 0x7fc95a, grassDark: 0x4fa85e, sand: 0xffd6a0, rock: 0xe59372, rockDark: 0xb2607a,
    cloud: 0xffd2c4, cloudGlow: 0xff8fa6, cloudPower: .5, exposure: 1, lamps: true,
  },
};

type Spot = [x: number, y: number, z: number, scale: number, turn: number];
const V = THREE.Vector3;
const { clamp, smoothstep: smooth } = THREE.MathUtils;
const lit = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .75, ...extra });

/** Everything on a course that is not a kart or an item. */
export class World {
  readonly scene = new THREE.Scene();
  readonly exposure: number;
  readonly gate: { group: THREE.Group; ring: THREE.Mesh; film: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial> };
  /** Things too far away, or too thin, for the soft shadows in corners. */
  readonly flat: THREE.Object3D[] = [];
  private readonly look: Look;
  private readonly terrain: Terrain;
  private readonly sun: THREE.DirectionalLight;
  private readonly time = { value: 0 };
  private readonly fans: Array<{ mesh: THREE.InstancedMesh; spots: Spot[] }> = [];
  private readonly drifters: Array<{ thing: THREE.Object3D; y: number; phase: number }> = [];
  private readonly spinner = new THREE.Object3D();
  private seed = 11;

  constructor(readonly id: CourseId, readonly road: Road, private readonly kit: Kit) {
    const look = this.look = LOOKS[id], { scene } = this;
    this.exposure = look.exposure;
    scene.fog = new THREE.Fog(look.fog, 140, look.fogFar);
    this.sun = new THREE.DirectionalLight(look.sunColor, look.sunPower);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -.0005; this.sun.shadow.normalBias = .05; this.sun.shadow.radius = 3;
    Object.assign(this.sun.shadow.camera, { left: -58, right: 58, top: 58, bottom: -58, near: 1, far: 340 });
    scene.add(this.sun, this.sun.target, new THREE.HemisphereLight(look.skyLight, look.groundLight, look.fill));
    this.terrain = new Terrain(road.space);
    this.addIsland(); this.addSea(); this.addSky(); this.addRoad(); this.addPlants(); this.addFalls(); this.addRocket(); this.addStands(); this.addSigns(); this.addToys();
    this.gate = this.addGate();
  }

  private random() { return (this.seed = this.seed * 16807 % 2147483647) / 2147483647; }
  /** A share of the lap on the day course, which is the same place on both. */
  private along(t: number) { return (this.id === 'sunset' ? 1 - t : t) * this.road.space.length; }
  /** Positive is the inside of the island on both courses. */
  private get inside() { return this.id === 'sunset' ? -1 : 1; }
  private put(thing: THREE.Object3D, s: number, lateral: number, up = 0) {
    const at = this.road.space.at(s, lateral);
    thing.position.set(at.x, at.y + up, at.z); thing.rotation.y = at.heading;
    this.scene.add(thing);
    return thing;
  }
  private far<T extends THREE.Object3D>(thing: T) { this.flat.push(thing); this.scene.add(thing); return thing; }

  // --- Land, sea and sky -----------------------------------------------------------------------------------------

  private addIsland() {
    const { terrain, look } = this, n = terrain.count, geometry = new THREE.PlaneGeometry(SIZE, SIZE, n - 1, n - 1);
    geometry.rotateX(-Math.PI / 2);
    const places = geometry.attributes.position, colors = new Float32Array(places.count * 3);
    for (let i = 0; i < places.count; i++) places.setY(i, terrain.heights[i]);
    geometry.computeVertexNormals();
    const normals = geometry.attributes.normal, paint = new THREE.Color(), stone = new THREE.Color(), [grass, dark, sand, rock, rockDark] = [look.grass, look.grassDark, look.sand, look.rock, look.rockDark].map(color => new THREE.Color(color));
    for (let i = 0; i < places.count; i++) {
      const x = places.getX(i), y = places.getY(i), z = places.getZ(i), steep = 1 - normals.getY(i);
      // Mown in stripes, like the lawn around a real race track.
      const mown = Math.sin(x * .3 + z * .17) > 0 ? .55 : 0;
      paint.copy(grass).lerp(dark, mown + .25 * Math.sin(x * .05) * Math.cos(z * .06));
      paint.lerp(sand, 1 - smooth(y, 1.7, 3));
      paint.lerp(stone.copy(rock).lerp(rockDark, smooth(Math.sin(y * 1.7 + Math.sin(x * .09) * 1.5), -.3, .5)), smooth(steep, .17, .3) * smooth(y, 2, 4));
      paint.toArray(colors, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const land = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }));
    land.receiveShadow = land.castShadow = true;
    this.scene.add(land);
  }

  private addSea() {
    const { look, terrain } = this, n = 256, size = 460, depth = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i / (n - 1) - .5) * size, z = (j / (n - 1) - .5) * size;
      depth[j * n + i] = Math.abs(x) > SIZE / 2 || Math.abs(z) > SIZE / 2 ? 255 : clamp((1.2 - terrain.height(x, z)) / 8, 0, 1) * 255;
    }
    const map = new THREE.DataTexture(depth, n, n, THREE.RedFormat);
    map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
    const sea = new THREE.Mesh(new THREE.CircleGeometry(1500, 64), new THREE.ShaderMaterial({
      uniforms: { depth: { value: map }, size: { value: size }, time: this.time, shallow: { value: new THREE.Color(look.shallow) }, deep: { value: new THREE.Color(look.deep) }, foam: { value: new THREE.Color(look.foam) }, fog: { value: new THREE.Color(look.sky[0]) } },
      vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `varying vec3 w;uniform sampler2D depth;uniform float size,time;uniform vec3 shallow,deep,foam,fog;
        float n(vec2 p){return sin(p.x+sin(p.y*1.3))*sin(p.y*1.1+sin(p.x*.7));}
        void main(){vec2 u=w.xz/size+.5;float d=(u.x<0.||u.y<0.||u.x>1.||u.y>1.)?8.:texture2D(depth,u).r*8.;
          vec3 c=mix(shallow,deep,smoothstep(.4,6.5,d));
          float far=length(w-cameraPosition),calm=1.-smoothstep(120.,420.,far);
          float r=n(w.xz*.2+time*.32)+.6*n(w.zx*.47-time*.4);c=mix(c,foam,smoothstep(1.,1.16,r)*.42*calm);
          float line=.75+.28*n(w.xz*.5)+.3*sin(time*1.1);c=mix(c,foam,smoothstep(line+.2,line-.1,d)*.92);
          float ring=abs(d-2.1-.5*sin(time*.8+n(w.xz*.12)*2.));c=mix(c,foam,smoothstep(.24,.1,ring)*.5);
          gl_FragColor=vec4(mix(c,fog,smoothstep(220.,1100.,far)),1.);}`,
    }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = 1.2;
    this.far(sea);
  }

  private addSky() {
    const { look } = this, sun = new V(...look.sun).normalize();
    this.far(new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { sun: { value: sun }, low: { value: new THREE.Color(look.sky[0]) }, mid: { value: new THREE.Color(look.sky[1]) }, high: { value: new THREE.Color(look.sky[2]) }, glow: { value: new THREE.Color(look.glow) } },
      vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 d;uniform vec3 sun,low,mid,high,glow;void main(){vec3 v=normalize(d);float y=max(v.y,0.),s=max(dot(v,sun),0.);
        vec3 c=mix(mix(low,mid,smoothstep(0.,.3,y)),high,smoothstep(.22,.85,y));
        c+=glow*(pow(s,40.)*.35+pow(s,6.)*.12);c=mix(c,glow*1.7,smoothstep(.9975,.9985,s));gl_FragColor=vec4(c,1.);}`,
    }))).renderOrder = -10;

    const puff = new THREE.IcosahedronGeometry(1, 3), white = lit(look.cloud, { emissive: look.cloudGlow, emissiveIntensity: look.cloudPower, roughness: 1, fog: false }), spots: THREE.Matrix4[] = [], one = new THREE.Object3D(), group = new THREE.Object3D();
    for (let i = 0; i < 26; i++) {
      const turn = i / 26 * Math.PI * 2 + this.random() * .2, away = 400 + this.random() * 280, size = 18 + this.random() * 22;
      group.position.set(Math.cos(turn) * away, 60 + this.random() * 130, Math.sin(turn) * away); group.rotation.y = -turn + Math.PI / 2; group.scale.set(size, size * .72, size); group.updateMatrix();
      for (let k = 0; k < 7; k++) {
        const u = k / 6 * 2 - 1, scale = (1.15 - Math.abs(u) * .7) * (.8 + this.random() * .35);
        one.position.set(u * 2.2, scale * .75, (this.random() - .5) * .8); one.scale.setScalar(scale); one.updateMatrix();
        spots.push(group.matrix.clone().multiply(one.matrix));
      }
    }
    const clouds = new THREE.InstancedMesh(puff, white, spots.length);
    spots.forEach((matrix, i) => clouds.setMatrixAt(i, matrix)); clouds.frustumCulled = false;
    this.far(clouds);
  }

  // --- The road --------------------------------------------------------------------------------------------------

  /** Pulls a line of points, given as [across, up] from left to right, along the road. Each piece keeps its own colour. */
  private sweep(line: Array<[number, number]> | ((s: number) => Array<[number, number]>), material: THREE.Material, { from = 0, to = this.road.space.length, step = 1, paint, tile = 14, shadow = false, back = 0 }: { from?: number; to?: number; step?: number; paint?: (piece: number, edge: number) => number; tile?: number; shadow?: boolean; back?: number } = {}) {
    const { space } = this.road, pieces = Math.max(1, Math.round((to - from) / step / 4) * 4), places: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [], index: number[] = [], color = new THREE.Color();
    const slice = (i: number) => {
      const s = from + (to - from) * i / pieces;
      return (typeof line === 'function' ? line(s) : line).map(([across, up]) => { const at = space.at(s, across); return new V(at.x, at.y + up, at.z); });
    };
    const tangent = (i: number, k: number) => slice(i + .5)[k].sub(slice(i - .5)[k]);
    let before = slice(0), beforeT = before.map((_, k) => tangent(0, k));
    for (let i = 0; i < pieces; i++) {
      const after = slice(i + 1), afterT = after.map((_, k) => tangent(i + 1, k));
      for (let k = 0; k + 1 < before.length; k++) {
        const n = places.length / 3;
        for (const [ring, forward, along] of [[before, beforeT, i], [after, afterT, i + 1]] as const) for (const side of [k, k + 1]) {
          const normal = ring[k + 1].clone().sub(ring[k]).cross(forward[side]).normalize(), s = from + (to - from) * along / pieces;
          places.push(...ring[side].toArray()); normals.push(...normal.toArray()); uvs.push(side / (before.length - 1), (s - back) / tile);
          if (paint) { color.set(paint(i, k)); colors.push(color.r, color.g, color.b); }
        }
        index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
      }
      before = after; beforeT = afterT;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (paint) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true; mesh.castShadow = shadow;
    this.scene.add(mesh);
    return mesh;
  }

  private addRoad() {
    const { road, look } = this, { length } = road.space, H = HALF_WIDTH, painted = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 });
    const asphalt = drawn(1024, 1024, context => {
      context.fillStyle = this.id === 'sunset' ? '#6a6490' : '#5d6379'; context.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 9000; i++) { const light = this.random(); context.fillStyle = light > .5 ? `rgba(255,255,255,${.05 * light})` : `rgba(10,10,40,${.12 * (1 - light)})`; const size = 1 + this.random() * 4; context.fillRect(this.random() * 1024, this.random() * 1024, size, size); }
      // The dark lines where everybody drives.
      for (const x of [300, 390, 634, 724]) { const fade = context.createLinearGradient(x - 34, 0, x + 34, 0); fade.addColorStop(0, 'rgba(20,18,45,0)'); fade.addColorStop(.5, 'rgba(20,18,45,.16)'); fade.addColorStop(1, 'rgba(20,18,45,0)'); context.fillStyle = fade; context.fillRect(x - 34, 0, 68, 1024); }
      context.fillStyle = '#f7f8ff';
      context.fillRect(30, 0, 26, 1024); context.fillRect(968, 0, 26, 1024);
      for (const y of [90, 602]) { context.beginPath(); context.roundRect(502, y, 20, 250, 8); context.fill(); }
    });
    asphalt.wrapT = THREE.RepeatWrapping;
    this.sweep([[-H, 0], [H, 0]], lit(0xffffff, { map: asphalt, roughness: .85 }), { tile: length / Math.round(length / 14) });

    const kerb = (color: number) => (piece: number) => Math.floor(piece / 2) % 2 ? 0xffffff : color;
    const [left, right] = [kerb(0xff9d1c), kerb(0x18bfe0)];
    this.sweep([[-H - 1.3, -.4], [-H - 1.15, .16], [-H - .8, .24], [-H - .35, .2], [-H, .01]], painted(), { paint: left });
    this.sweep([[H, .01], [H + .35, .2], [H + .8, .24], [H + 1.15, .16], [H + 1.3, -.4]], painted(), { paint: right });
    // The grass between the kerb and the rail, and the bank below it.
    const bank = (piece: number, edge: number) => edge === 1 ? look.rock : Math.floor(piece / 5) % 2 ? look.grass : look.grassDark;
    this.sweep([[-13.6, -3], [-11, -.12], [-H - 1.1, -.03]], painted(), { paint: (piece, edge) => bank(piece, edge === 0 ? 1 : 0) });
    this.sweep([[H + 1.1, -.03], [11, -.12], [13.6, -3]], painted(), { paint: bank });

    // Soft rails, blown up like toys.
    const tube = (centre: number): Array<[number, number]> => Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (1.15 - i / 8 * 1.3); return [centre + Math.cos(a) * .36, .52 + Math.sin(a) * .36]; });
    const rail = (color: number) => (piece: number) => piece % 12 < 1 ? 0x2b3350 : Math.floor(piece / 12) % 2 ? 0xffffff : color;
    const shiny = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .32 });
    this.sweep(tube(-RAIL - .1), shiny(), { paint: rail(0xffb02e), shadow: true });
    this.sweep(tube(RAIL + .1), shiny(), { paint: rail(0x25c8f0), shadow: true });
    const posts: Spot[] = [], lamps: Spot[] = [];
    for (let s = 6; s < length; s += 12) for (const side of [-1, 1]) {
      const at = road.space.at(s, side * (RAIL + .1));
      posts.push([at.x, at.y + .1, at.z, 1, 0]);
      if (look.lamps) lamps.push([at.x, at.y + 1.25, at.z, 1, 0]);
    }
    this.many(new THREE.CylinderGeometry(.16, .2, .9, 8), lit(0x2b3350), posts);
    if (look.lamps) this.many(new THREE.IcosahedronGeometry(.3, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc46b).multiplyScalar(1.6) }), lamps, false);

    // Start line, ramps and pads.
    const check = drawn(512, 64, context => { for (let y = 0; y < 2; y++) for (let x = 0; x < 16; x++) { context.fillStyle = (x + y) % 2 ? '#141a2e' : '#ffffff'; context.fillRect(x * 32, y * 32, 32, 32); } });
    this.sweep([[-H + .75, .025], [H - .75, .025]], lit(0xffffff, { map: check }), { from: -1, to: 1, step: .5, tile: 2, back: -1 });
    const arrows = (base: string, mark: string, count: number) => drawn(512, 256, context => {
      context.fillStyle = base; context.fillRect(0, 0, 512, 256); context.strokeStyle = mark; context.lineWidth = 44; context.lineJoin = 'miter';
      for (let i = 0; i < count; i++) { const x = (i + .5) * 512 / count, half = 190 / count; for (const y of [-128, 0, 128, 256, 384]) if (y % 256 === 0) { context.beginPath(); context.moveTo(x - half, y + 60); context.lineTo(x, y - 60); context.lineTo(x + half, y + 60); context.stroke(); } }
    });
    const stripes = arrows('#ffb02e', '#ffffff', 3); stripes.wrapT = THREE.RepeatWrapping;
    for (const ramp of road.ramps) {
      const at = (s: number) => clamp((s - ramp) / RAMP.length, 0, 1) ** 1.5 * RAMP.height + .03, w = H - .5;
      this.sweep(s => [[-w, at(s)], [w, at(s)]], lit(0xffffff, { map: stripes, emissive: 0xffa31a, emissiveIntensity: .12 }), { from: ramp, to: ramp + RAMP.length, step: .4, tile: 3, back: ramp });
      for (const side of [-1, 1]) this.sweep(s => { const wall: Array<[number, number]> = [[side * w, 0], [side * w, at(s)]]; return side < 0 ? wall : wall.reverse(); }, lit(0xe07b12), { from: ramp, to: ramp + RAMP.length, step: .4, shadow: true });
      const lip = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, RAMP.height), lit(0xc9630b, { side: THREE.DoubleSide }));
      this.put(lip, ramp + RAMP.length, 0, RAMP.height / 2);
    }
    for (const pad of road.pads) {
      const flow = arrows('#ff3d8b', '#ffe45c', 2); flow.wrapT = THREE.RepeatWrapping;
      const mesh = this.sweep([[-3, .05], [3, .05]], lit(0xffffff, { map: flow, emissive: 0xffffff, emissiveMap: flow, emissiveIntensity: .55 }), { from: pad - PAD_LENGTH / 2, to: pad + PAD_LENGTH / 2, step: .75, tile: 3, back: pad });
      this.pads.push(mesh.material as THREE.MeshStandardMaterial);
    }
  }
  private readonly pads: THREE.MeshStandardMaterial[] = [];

  // --- What grows, and what people built --------------------------------------------------------------------------

  private many(geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], shadow = true, inside?: THREE.Matrix4) {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length), one = this.spinner;
    spots.forEach(([x, y, z, scale, turn], i) => { one.position.set(x, y, z); one.rotation.set(0, turn, 0); one.scale.setScalar(scale); one.updateMatrix(); mesh.setMatrixAt(i, inside ? one.matrix.clone().multiply(inside) : one.matrix); });
    mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private addPlants() {
    const { terrain, kit } = this, sets = new Map<string, Spot[]>(), add = (name: string, spot: Spot) => { const set = sets.get(name); if (set) set.push(spot); else sets.set(name, [spot]); };
    const pick = (...names: string[]) => names[Math.floor(this.random() * names.length)];
    const fall = this.id === 'sunset';
    for (let i = 0; i < 9000; i++) {
      const x = (this.random() - .5) * 336, z = (this.random() - .5) * 310, near = terrain.fromRoad(x, z), y = terrain.height(x, z), turn = this.random() * 6.3;
      if (near < 11.6 || y < 1.9 || Math.hypot(x - LAGOON.x, z - LAGOON.z) < LAGOON.radius + 3) continue;
      const slope = terrain.slope(x, z), keep = this.random();
      if (Math.hypot(x - PEAK.x, z - PEAK.z) < 13) continue;
      if (near < 19 && slope < .5 && y > 3 && keep < .55) { add(pick('flower_redA', 'flower_yellowA', 'flower_purpleA', 'grass_large', 'grass_large'), [x, y - .05, z, 3.4 + this.random() * 1.8, turn]); continue; }
      if (near < 14.5 || slope > .55 || keep > .13) continue;
      if (y < 4.6) add(pick('tree_palmDetailedTall', 'tree_palmDetailedShort', 'tree_palmBend'), [x, y - .1, z, 7 + this.random() * 3.5, turn]);
      else if (keep < .012) add('mushroom_red', [x, y - .1, z, 9 + this.random() * 6, turn]);
      else if (keep < .03) add('plant_bushLarge', [x, y - .1, z, 6 + this.random() * 3, turn]);
      else add(y > 21 ? 'tree_cone' : pick('tree_fat', 'tree_oak', 'tree_default', 'tree_detailed'), [x, y - .2, z, 6 + this.random() * 4, turn]);
    }
    for (let i = 0; i < 15; i++) { const turn = i / 15 * 6.28 + this.random() * .3, away = 184 + this.random() * 60; add(pick('rock_tallA', 'rock_tallC', 'rock_tallH'), [Math.cos(turn) * away * 1.1, -3, Math.sin(turn) * away, 16 + this.random() * 16, turn * 3]); }
    for (let i = 0; i < 11; i++) { const turn = i / 11 * 6.28 + .3, away = LAGOON.radius + this.random() * 2, x = LAGOON.x + Math.cos(turn) * away, z = LAGOON.z + Math.sin(turn) * away; if (terrain.fromRoad(x, z) > 13) add(pick('rock_largeA', 'rock_largeC'), [x, terrain.height(x, z) - .5, z, 3 + this.random() * 2.5, turn * 5]); }
    const leaves = new Map<string, THREE.MeshStandardMaterial>(), tint = new THREE.Color();
    for (const [name, spots] of sets) for (const { geometry, material, matrix } of kit.parts(name)) {
      const leafy = material.name.startsWith('leafs'), small = name.startsWith('flower') || name === 'grass_large';
      let look = material;
      if (leafy) {
        // Darker at the foot and lighter at the top, so that a tree has some depth.
        look = leaves.get(material.name + name) ?? this.shaded(material, geometry, matrix);
        leaves.set(material.name + name, look);
      }
      const mesh = this.many(geometry, look, spots, !small, matrix);
      if (leafy) spots.forEach((_, i) => {
        const pickOne = this.random();
        if (fall) tint.setHex([0xffc24a, 0xff9156, 0x7ddc86, 0xf07fae, 0x58c79a][Math.floor(pickOne * 5)]); else tint.setHSL(.31 + (pickOne - .5) * .11, .68, .53 + (this.random() - .5) * .1);
        mesh.setColorAt(i, tint);
      });
    }
  }
  private shaded(material: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
    const copy = material.clone(), box = new THREE.Box3().setFromBufferAttribute(geometry.attributes.position as THREE.BufferAttribute);
    // The colour comes from each tree.
    copy.userData = {}; copy.color.set(0xffffff);
    const low = box.min.y, high = box.max.y; void matrix;
    copy.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float tall;').replace('#include <begin_vertex>', `#include <begin_vertex>\ntall=clamp((position.y-${low.toFixed(3)})/${(high - low).toFixed(3)},0.,1.);`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float tall;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=mix(vec3(.62,.82,.8),vec3(1.22,1.18,.95),tall);');
    };
    copy.customProgramCacheKey = () => `leaf${low.toFixed(3)}${high.toFixed(3)}`;
    return copy;
  }

  private addFalls() {
    const { terrain, look } = this, from = new V(FALLS.x - 3, 0, FALLS.z + 4), to = new V(LAGOON.x + 6, 0, LAGOON.z - 6), across = new V(to.z - from.z, 0, from.x - to.x).normalize(), rows = 60, places: number[] = [], uvs: number[] = [], index: number[] = [];
    let last = 1e9;
    for (let i = 0; i <= rows; i++) {
      const k = i / rows, at = from.clone().lerp(to, k), side = [-2.6, 0, 2.6];
      last = Math.max(LAGOON.level - .3, Math.min(last, Math.max(...side.map(w => terrain.height(at.x + across.x * w, at.z + across.z * w))) + .45));
      side.forEach((w, j) => { places.push(at.x + across.x * w * (1 + k * .4), last + (j === 1 ? .25 : 0), at.z + across.z * w * (1 + k * .4)); uvs.push(j / 2, k); });
      if (i < rows) for (const j of [0, 1]) { const n = i * 3 + j; index.push(n, n + 1, n + 3, n + 1, n + 4, n + 3); }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geometry.setIndex(index);
    const water = { shallow: { value: new THREE.Color(look.shallow) }, foam: { value: new THREE.Color(look.foam) }, time: this.time };
    this.far(new THREE.Mesh(geometry, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: water, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 u;uniform vec3 shallow,foam;uniform float time;void main(){float x=u.x*9.,f=sin(x*2.1+sin(x*.8)*2.)*.5+.5,m=fract(u.y*7.-time*.9+f*.7);
        float w=smoothstep(.25,.5,m)*smoothstep(1.,.75,m)*.75+smoothstep(.12,.0,min(u.x,1.-u.x))+smoothstep(.9,1.,u.y);gl_FragColor=vec4(mix(shallow,foam,clamp(w,0.,1.)),1.);}` })));
    const pool = new THREE.Mesh(new THREE.CircleGeometry(LAGOON.radius + 2.5, 40), new THREE.ShaderMaterial({ uniforms: { ...water, deep: { value: new THREE.Color(look.deep) } }, vertexShader: 'varying vec2 u;void main(){u=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 u;uniform vec3 shallow,deep,foam;uniform float time;void main(){float d=length(u-vec2(6.,6.)),e=length(u);vec3 c=mix(mix(shallow,deep,.35),shallow,smoothstep(4.,13.,e));
        float w=smoothstep(.8,1.,sin(d*1.5-time*3.))*smoothstep(13.,2.,d)+smoothstep(4.,2.,d);gl_FragColor=vec4(mix(c,foam,clamp(w,0.,1.)*.8),1.);}` }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(LAGOON.x, LAGOON.level, LAGOON.z);
    this.far(pool);
  }

  /** The landmark in the middle of the island: a rocket in the colours of both seats. */
  private addRocket() {
    const group = new THREE.Group(), white = lit(0xffffff, { roughness: .35 }), amber = lit(AMBER, { roughness: .35 }), cyan = lit(0x18c4ea, { roughness: .35 }), steel = lit(0xff6f61);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh; };
    add(new THREE.CylinderGeometry(9, 11, 5, 8), lit(0xdfe6f5), 0, -1.6);
    const body = new THREE.LatheGeometry([[0, 4], [2.6, 4], [3.6, 8], [3.9, 13], [3.5, 19], [2.6, 23.5], [2.55, 23.6]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
    add(body, white);
    add(new THREE.LatheGeometry([[2.6, 23.5], [1.5, 27], [.35, 29.6], [0, 30]].map(([x, y]) => new THREE.Vector2(x, y)), 28), amber);
    add(new THREE.CylinderGeometry(3.98, 3.86, 1.6, 28), cyan, 0, 11);
    add(new THREE.CylinderGeometry(2.1, 3, 2.6, 20), lit(0x3a4260), 0, 3);
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [4.2, -5], [4.2, -8], [0, -4.5]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: .5, bevelEnabled: false });
      fin.translate(3.2, 10, -.25); fin.rotateY(i * Math.PI / 2 + .4);
      add(fin, i % 2 ? amber : cyan);
    }
    for (const turn of [2.2, -1, 4.4]) {
      const x = Math.sin(turn) * 3.55, z = Math.cos(turn) * 3.55, frame = add(new THREE.TorusGeometry(1.05, .24, 10, 24), amber, x, 17, z), glass = add(new THREE.SphereGeometry(1, 20, 12), lit(0x123a66, { roughness: .1, emissive: 0x2aa9ff, emissiveIntensity: .35 }), x * .93, 17, z * .93);
      frame.rotation.y = turn; glass.scale.z = 1;
    }
    for (const x of [-6.6, -9.2]) for (const z of [-1.3, 1.3]) add(new THREE.BoxGeometry(.4, 24, .4), steel, x, 12, z);
    for (let y = 2; y < 25; y += 4) { add(new THREE.BoxGeometry(3, .35, 3), steel, -7.9, y); }
    add(new THREE.BoxGeometry(4, .5, 1.2), steel, -4.6, 18);
    group.position.set(PEAK.x, this.terrain.height(PEAK.x, PEAK.z) + 2, PEAK.z); group.rotation.y = .7;
    this.scene.add(group);
  }

  /** The crowd stands on steps beside the start line, and hops. */
  private addStands() {
    const { kit, road } = this, side = this.inside, crowd: Spot[][] = [[], [], [], []], colors = [AMBER, 0x25d5f5, 0xff6fae, 0x8b6bff];
    for (const [from, to] of [[-44, -14], [6, 36]] as const) {
      const steps: THREE.BufferGeometry[] = [];
      for (let row = 0; row < 4; row++) {
        const lateral = side * (13.4 + row * 1.7), across = 1.7;
        for (let s = from; s < to; s += 3) {
          const at = road.space.at(s + 1.5, lateral), step = new THREE.BoxGeometry(across, 7 + row * 1.1, 3.25);
          step.rotateY(at.heading); step.translate(at.x, at.y + .5 + row * .55 - 3.5, at.z); steps.push(step);
          for (const k of [.7, 2.1]) if (this.random() < .9) { const spot = road.space.at(s + k, lateral); crowd[Math.floor(this.random() * 4)].push([spot.x, spot.y + .9 + row * 1.1 + .02, spot.z, 1.25, spot.heading - side * Math.PI / 2 + (this.random() - .5) * .5]); }
        }
      }
      const stand = new THREE.Mesh(mergeGeometries(steps), lit(0xf3f6ff)); stand.castShadow = stand.receiveShadow = true; this.scene.add(stand);
      for (const geometry of steps) geometry.dispose();
      // A striped roof on poles.
      const roof = (piece: number) => piece % 4 < 2 ? AMBER : 0xffffff, w = (lateral: number, up: number): [number, number] => [lateral, up];
      const line = [w(side * 12.8, 6.9), w(side * 16.4, 7.7), w(side * 20.4, 7)];
      if (side < 0) line.reverse();
      this.sweep(line, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide }), { from, to, paint: roof, shadow: true });
      const poles: Spot[] = [];
      for (let s = from; s <= to; s += 10) { const at = road.space.at(s, side * 20.2); poles.push([at.x, at.y + 3, at.z, 1, 0]); }
      this.many(new THREE.CylinderGeometry(.14, .14, 8.4, 8), lit(0x2b3350), poles);
    }
    crowd.forEach((spots, i) => {
      const { geometry, material: suit } = part(kit.model(['kart-ooli', 'kart-oopi', 'kart-oodi', 'kart-oobi'][i]), 'character'), material = suit.clone();
      material.userData = {}; material.color.set(colors[i]).lerp(new THREE.Color(0xffffff), .25);
      const mesh = this.many(geometry, material, spots, false);
      mesh.receiveShadow = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.fans.push({ mesh, spots });
    });
  }

  private addSigns() {
    const { road } = this, { length } = road.space;
    // The start arch.
    const arch = new THREE.Group(), leg = (x: number) => { const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(.75, 7.4, 6, 16), lit(x < 0 ? 0xffb02e : 0x25c8f0, { roughness: .4 })); mesh.position.set(x, 3.6, 0); mesh.castShadow = true; arch.add(mesh); };
    leg(-11.6); leg(11.6);
    const name = drawn(2048, 256, context => {
      const fade = context.createLinearGradient(0, 0, 2048, 0); fade.addColorStop(0, '#ff9d1c'); fade.addColorStop(.42, '#ffb93f'); fade.addColorStop(.58, '#3fd8f5'); fade.addColorStop(1, '#14b4dd');
      context.fillStyle = fade; context.fillRect(0, 0, 2048, 256);
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, 2048, 14); context.fillRect(0, 242, 2048, 14);
      context.font = 'italic 800 190px "Barlow Condensed", sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.lineJoin = 'round';
      context.lineWidth = 26; context.strokeStyle = '#141a2e'; context.strokeText('TANDEM TURBO', 1024, 134); context.fillText('TANDEM TURBO', 1024, 134);
    });
    const side = lit(0x2b3350), front = lit(0xffffff, { map: name, emissive: 0xffffff, emissiveMap: name, emissiveIntensity: .25 }), board = new THREE.Mesh(new THREE.BoxGeometry(23.4, 2.9, .8), [side, side, side, side, front, front]);
    board.position.y = 8.6; board.castShadow = true; arch.add(board);
    // It is read from behind the line.
    this.put(arch, 0, 0).rotation.y += Math.PI;

    // Boards for shops that only this island has.
    const shops: Array<[string, string, string, string]> = [['SLICK SOAP', 'So clean, you slide', '#8b6bff', '#ffffff'], ['COMET CAFE', 'It finds you', '#ff4fa0', '#ffffff'], ['BOUNCER GUM', 'Comes right back', '#8be04e', '#10321a'], ['TANDEM TYRES', 'Two seats, four wheels', '#ffb02e', '#10192e'], ['CYAN AIR', 'Best seat: the back', '#25c8f0', '#0b1c30']];
    [.1, .2, .3, .42, .53, .6, .68, .8, .92].forEach((t, i) => {
      const [title, small, back, ink] = shops[i % shops.length], s = this.along(t), bend = Math.sign(road.space.gap(0, 1) * Math.sin(road.space.at(s + 12).heading - road.space.at(s).heading)) || 1;
      const map = drawn(1024, 384, context => {
        context.fillStyle = back; context.fillRect(0, 0, 1024, 384); context.fillStyle = 'rgba(255,255,255,.18)'; context.beginPath(); context.arc(940, 40, 230, 0, 7); context.fill();
        context.strokeStyle = '#ffffff'; context.lineWidth = 22; context.strokeRect(11, 11, 1002, 362);
        context.fillStyle = ink; context.textAlign = 'center'; context.textBaseline = 'middle'; context.font = 'italic 800 172px "Barlow Condensed", sans-serif'; context.fillText(title, 512, 160); context.font = '700 74px "Barlow Condensed", sans-serif'; context.fillText(small, 512, 300);
      });
      const face = lit(0xffffff, { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .2 }), sign = new THREE.Group(), panel = new THREE.Mesh(new THREE.BoxGeometry(8, 3, .3), [side, side, side, side, face, side]);
      panel.position.y = 3.6; panel.castShadow = true; sign.add(panel);
      for (const x of [-3, 3]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 8, 8), side); pole.position.set(x, -.4, -.1); pole.castShadow = true; sign.add(pole); }
      // On the outside of the bend, where the driver looks.
      this.put(sign, s, bend * 15.6).rotation.y += Math.PI + bend * .5;
    });

    // Flags on lines over the road.
    const flag = new THREE.BufferGeometry(); flag.setAttribute('position', new THREE.Float32BufferAttribute([-.42, 0, 0, .42, 0, 0, 0, -1, 0], 3)); flag.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    const spots: Spot[] = [], poles: Spot[] = [];
    for (const t of [.03, .15, .4, .56, .86]) for (let k = 0; k < 3; k++) {
      const s = this.along(t) + k * 9;
      for (const w of [-11.4, 11.4]) { const at = road.space.at(s, w); poles.push([at.x, at.y + 3.6, at.z, 1, 0]); }
      for (let i = 0; i < 17; i++) { const w = -10.7 + i * 1.34, at = road.space.at(s, w); spots.push([at.x, at.y + 6 + (w / 11) ** 2 * 1.6, at.z, 1, at.heading]); }
    }
    const flags = this.many(flag, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), spots), tint = new THREE.Color();
    spots.forEach((_, i) => flags.setColorAt(i, tint.setHex([AMBER, 0xffffff, 0x25c8f0, 0xff6fae][i % 4])));
    this.many(new THREE.CylinderGeometry(.13, .13, 8.6, 8), side, poles);

    // Marks for the sharp bends.
    const chevron = drawn(256, 256, context => { context.fillStyle = '#ff4b5c'; context.fillRect(0, 0, 256, 256); context.strokeStyle = '#ffffff'; context.lineWidth = 46; context.beginPath(); context.moveTo(90, 40); context.lineTo(176, 128); context.lineTo(90, 216); context.stroke(); });
    const face = new THREE.MeshStandardMaterial({ map: chevron, emissive: 0xffffff, emissiveMap: chevron, emissiveIntensity: .25, side: THREE.DoubleSide });
    let last = -99;
    for (let s = 20; s < length - 20; s += 5) {
      const turn = Math.sin(road.space.at(s + 7).heading - road.space.at(s - 7).heading);
      if (Math.abs(turn) < .5 || s - last < 5) continue;
      last = s;
      const out = Math.sign(turn), mark = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), face), at = road.space.at(s, out * 11.6);
      mark.position.set(at.x, at.y + 1.9, at.z); mark.rotation.y = at.heading + Math.PI + out * .75; mark.scale.x = out; mark.castShadow = true;
      this.scene.add(mark);
    }
  }

  /** Balloons, boats, and a stone arch to drive through. */
  private addToys() {
    const { kit, look } = this;
    const balloon = (color: number, x: number, y: number, z: number, size: number) => {
      const group = new THREE.Group(), skin = drawn(512, 64, context => { for (let i = 0; i < 12; i++) { context.fillStyle = i % 2 ? '#ffffff' : `#${new THREE.Color(color).getHexString()}`; context.fillRect(i * 512 / 12, 0, 44, 64); } });
      const bag = new THREE.Mesh(new THREE.LatheGeometry([[.12, -1.25], [.45, -.95], [.86, -.45], [1, .05], [.92, .45], [.66, .8], [.3, .97], [0, 1]].map(([r, h]) => new THREE.Vector2(r, h)), 28), lit(0xffffff, { map: skin, roughness: .6, fog: false, emissive: 0xffffff, emissiveMap: skin, emissiveIntensity: look.lamps ? .35 : .12 }));
      const basket = new THREE.Mesh(new THREE.CylinderGeometry(.17, .14, .22, 10), lit(0xa8643a)); basket.position.y = -1.62;
      group.add(bag, basket);
      for (let i = 0; i < 4; i++) { const rope = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .4, 4), lit(0x5b4636)); rope.position.set(Math.cos(i * 1.57) * .13, -1.38, Math.sin(i * 1.57) * .13); group.add(rope); }
      group.position.set(x, y, z); group.scale.setScalar(size);
      this.drifters.push({ thing: group, y, phase: x }); this.far(group);
    };
    balloon(AMBER, -190, 62, -120, 15); balloon(0x25c8f0, 60, 84, -215, 17); balloon(0xff6fae, 215, 58, 20, 14); balloon(0x8b6bff, 60, 74, 200, 15); balloon(0xff6f61, -160, 80, 150, 12); balloon(0x8be04e, -20, 82, 12, 7);

    // Little sailing boats, and canoes at the beach.
    for (const [x, z, turn, color] of [[-150, 118, .4, AMBER], [-100, 160, 2, 0xffffff], [-30, 176, 1.1, 0x25c8f0], [178, 60, .3, 0xff6fae], [186, -70, 2.6, 0xffffff], [-182, -20, 1.5, 0x8b6bff], [-168, 62, .8, 0xff6f61]] as const) {
      const boat = new THREE.Group(), hull = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lit(0xffffff, { roughness: .4, side: THREE.DoubleSide })); hull.scale.set(1.5, 1.2, 3.6);
      const deck = new THREE.Mesh(new THREE.CircleGeometry(1, 20), lit(0xd9995c)); deck.rotation.x = -Math.PI / 2; deck.scale.set(1.45, 3.5, 1);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, 7.5, 6), lit(0x8a4f30)); mast.position.y = 3.6;
      const cloth = new THREE.BufferGeometry(); cloth.setAttribute('position', new THREE.Float32BufferAttribute([0, 7, .1, 0, .9, .1, 0, .9, -3.3, 0, 6.2, .3, 0, 1, .3, 0, 1, 2.6], 3)); cloth.computeVertexNormals();
      boat.add(hull, deck, mast, new THREE.Mesh(cloth, lit(color, { side: THREE.DoubleSide })));
      boat.position.set(x, 1.7, z); boat.rotation.y = turn; boat.scale.setScalar(1.5);
      this.drifters.push({ thing: boat, y: 1.7, phase: z }); this.far(boat);
    }
    const parasols: Spot[] = [], poles: Spot[] = [];
    for (let i = 0; i < 200 && parasols.length < 16; i++) {
      const x = -118 + this.random() * 100, z = 104 + this.random() * 40, y = this.terrain.height(x, z);
      if (this.terrain.fromRoad(x, z) < 15 || y < 1.7 || y > 3.6 || parasols.some(([a, , b]) => Math.hypot(a - x, b - z) < 5)) continue;
      parasols.push([x, y + 2.9, z, 1, this.random() * 6]); poles.push([x, y + 1.5, z, 1, 0]);
      if (i % 4 === 0) { const canoe = kit.model('canoe'); canoe.position.set(x + 2.6, y + .1, z); canoe.scale.setScalar(4); canoe.rotation.y = this.random() * 6; this.scene.add(canoe); }
    }
    if (parasols.length) {
      const cone = new THREE.ConeGeometry(2, .9, 10, 1, true).toNonIndexed(), colors: number[] = [], paint = new THREE.Color();
      for (let i = 0; i < cone.attributes.position.count; i++) { paint.set(Math.floor(i / 6) % 2 ? 0xffffff : 0xff6f61); colors.push(paint.r, paint.g, paint.b); }
      cone.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      this.many(cone, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 }), parasols); this.many(new THREE.CylinderGeometry(.07, .07, 3, 6), lit(0xffffff), poles);
    }

    // The arch, with crystals that light up the road.
    const rough = (geometry: THREE.BufferGeometry, amount: number) => {
      const places = geometry.attributes.position, at = new V();
      for (let i = 0; i < places.count; i++) { at.fromBufferAttribute(places, i); const k = 1 + amount * Math.sin(at.x * 1.1 + at.z * 2.1) * Math.cos(at.y * 1.4 - at.z); places.setXYZ(i, at.x * k, at.y * k, at.z * (1 + amount * 2 * Math.sin(at.x + at.y * 1.3))); }
      const sharp = geometry.toNonIndexed(); sharp.computeVertexNormals(); geometry.dispose();
      return sharp;
    };
    for (const t of [.165, .52]) {
      const arch = new THREE.Group(), stone = new THREE.Mesh(rough(new THREE.TorusGeometry(15.4, 3.4, 8, 22, Math.PI * 1.16), .05), lit(look.rock, { roughness: .9 }));
      stone.rotation.z = -Math.PI * .08; stone.scale.z = 2; stone.castShadow = stone.receiveShadow = true; arch.add(stone);
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (.08 + i / 8 * .84), color = i % 2 ? CYAN : 0xff4fa0, gem = new THREE.Mesh(new THREE.OctahedronGeometry(.5 + (i % 3) * .2), lit(color, { emissive: color, emissiveIntensity: .8, roughness: .2 }));
        gem.position.set(Math.cos(a) * 12, Math.sin(a) * 12, (i % 3 - 1) * 2.6); gem.rotation.z = a; gem.scale.set(1.7, 1, 1); arch.add(gem);
      }
      this.put(arch, this.along(t), 0, -.5);
    }
  }

  private addGate() {
    const { gate } = COURSES[this.id], group = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(CYAN).multiplyScalar(1.4) });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.5, .2, 12, 40), glow); ring.position.y = 2;
    const film = new THREE.Mesh(new THREE.CircleGeometry(2.4, 32), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .22, side: THREE.DoubleSide, depthWrite: false })); film.position.y = 2;
    group.add(ring, film);
    const sign = drawn(512, 128, context => { context.fillStyle = '#0b1c30'; context.beginPath(); context.roundRect(4, 4, 504, 120, 34); context.fill(); context.strokeStyle = '#25e0ff'; context.lineWidth = 9; context.stroke(); context.fillStyle = '#ffffff'; context.font = 'italic 800 88px "Barlow Condensed", sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText('BOOST ONLY', 256, 70); });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), new THREE.MeshBasicMaterial({ map: sign, transparent: true, side: THREE.DoubleSide })); board.position.y = 5.4; board.rotation.y = Math.PI; group.add(board);
    this.put(group, gate.from * this.road.space.length, gate.lateral);
    const arrow = drawn(128, 128, context => { context.strokeStyle = '#25e0ff'; context.lineWidth = 24; context.beginPath(); context.moveTo(20, 96); context.lineTo(64, 40); context.lineTo(108, 96); context.stroke(); });
    for (let i = 0; i < 4; i++) {
      const s = gate.from * this.road.space.length - 4 - i * 3.4;
      this.sweep([[gate.lateral - 1.4, .05], [gate.lateral + 1.4, .05]], new THREE.MeshBasicMaterial({ map: arrow, transparent: true, depthWrite: false }), { from: s, to: s + 2.6, step: .65, tile: 2.6, back: s });
    }
    this.flat.push(film, board);
    return { group, ring, film };
  }

  // --- Every frame -----------------------------------------------------------------------------------------------

  update(dt: number, focus: { x: number; y: number; z: number }) {
    const time = this.time.value += dt, { sun, look } = this;
    // The shadow moves in whole steps, so that its edges stand still.
    const step = 116 / 2048 * 8, x = Math.round(focus.x / step) * step, y = Math.round(focus.y / step) * step, z = Math.round(focus.z / step) * step;
    sun.target.position.set(x, y, z);
    sun.position.set(...look.sun).normalize().multiplyScalar(170).add(sun.target.position);
    for (const material of this.pads) material.map!.offset.y = -time * 1.6 % 1;
    for (const { thing, y: base, phase } of this.drifters) { thing.position.y = base + Math.sin(time * .7 + phase) * (thing.scale.x > 5 ? 1.6 : .22); thing.rotation.z = Math.sin(time * .9 + phase) * (thing.scale.x > 5 ? .02 : .05); }
    const one = this.spinner;
    for (const { mesh, spots } of this.fans) {
      spots.forEach(([px, py, pz, scale, turn], i) => {
        const beat = Math.abs(Math.sin(time * (4 + i % 3 * .7) + i * 1.9));
        one.position.set(px, py + beat * beat * .45, pz); one.rotation.set(0, turn + Math.sin(time * 2 + i) * .2, 0); one.scale.set(scale * (1.06 - beat * .08), scale * (.94 + beat * .1), scale * (1.06 - beat * .08));
        one.updateMatrix(); mesh.setMatrixAt(i, one.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() { disposeTree(this.scene); this.sun.shadow.map?.dispose(); }
}
