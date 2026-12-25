import * as THREE from 'three';
import type { Kart } from './kart';

type Kind = 'dust' | 'spark' | 'burst' | 'smoke' | 'star' | 'confetti' | 'splash';
interface Look { life: number; size: number; grow: number; speed: number; lift: number; gravity: number; drag: number; glow: number; alpha: number; colors: number[] }
/** `glow` 1 adds light, and 0 covers what is behind. */
const LOOKS: Record<Kind, Look> = {
  dust: { life: .7, size: .5, grow: 1.5, speed: 1.2, lift: 1, gravity: 0, drag: 2, glow: 0, alpha: .34, colors: [0xffffff, 0xf3ead8] },
  smoke: { life: 1, size: .9, grow: 2.6, speed: 3, lift: 2, gravity: 0, drag: 3, glow: 0, alpha: .5, colors: [0xffffff, 0xffd9c7, 0x9aa3bd] },
  spark: { life: .38, size: .24, grow: -.2, speed: 4, lift: 2.6, gravity: 12, drag: .5, glow: 1, alpha: 1, colors: [0xffb020, 0xff8a1a] },
  burst: { life: .75, size: .5, grow: -.3, speed: 11, lift: 6, gravity: 16, drag: 1.2, glow: .85, alpha: 1, colors: [0xff4fa0, 0xffb347, 0xffffff] },
  star: { life: .6, size: .34, grow: -.2, speed: 5, lift: 4, gravity: 4, drag: 1.6, glow: .9, alpha: 1, colors: [0x25e0ff, 0xffffff] },
  confetti: { life: 2.4, size: .26, grow: 0, speed: 9, lift: 13, gravity: 11, drag: 1.1, glow: 0, alpha: 1, colors: [0xffb02e, 0x25e0ff, 0xff4fa0, 0x8be04e, 0xffffff] },
  splash: { life: .55, size: .4, grow: .4, speed: 3, lift: 3, gravity: 9, drag: 1, glow: 0, alpha: .8, colors: [0x8b6bff, 0xb59bff] },
};
const COUNT = 1400;

/** Sparks, dust and stars: one draw for all of them. */
export class Particles {
  readonly points: THREE.Points;
  private readonly place = new Float32Array(COUNT * 3);
  private readonly color = new Float32Array(COUNT * 4);
  private readonly shape = new Float32Array(COUNT * 2);
  private readonly live = Array.from({ length: COUNT }, () => ({ age: 1, life: 0, vx: 0, vy: 0, vz: 0, look: LOOKS.dust, size: 0 }));
  private next = 0;
  private readonly tint = new THREE.Color();

  constructor() {
    const geometry = new THREE.BufferGeometry(), half = { value: 360 };
    for (const [name, data, size] of [['position', this.place, 3], ['color', this.color, 4], ['shape', this.shape, 2]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(data, size).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: { halfHeight: half }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 color;attribute vec2 shape;uniform float halfHeight;varying vec4 c;varying float g;void main(){c=color;g=shape.y;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=min(shape.x*projectionMatrix[1][1]*halfHeight/max(.4,-p.z),420.);if(color.a<=0.)gl_Position=vec4(2.,2.,2.,1.);}',
      fragmentShader: 'varying vec4 c;varying float g;void main(){float r=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,mix(.35,.05,g),r)*c.a;if(a<.004)discard;gl_FragColor=vec4(c.rgb*a*(1.+g*.7),a*(1.-g));}',
    }));
    this.points.frustumCulled = false;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = renderer => { half.value = (renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(size).y) / 2; };
  }

  emit(kind: Kind, x: number, y: number, z: number, { count = 1, spread = .2, color, vx = 0, vz = 0, size = 1 }: { count?: number; spread?: number; color?: number; vx?: number; vz?: number; size?: number } = {}) {
    const look = LOOKS[kind], some = (wide: number) => (Math.random() - .5) * 2 * wide;
    for (let n = 0; n < count; n++) {
      const i = this.next = (this.next + 1) % COUNT, turn = Math.random() * Math.PI * 2, push = look.speed * (.35 + Math.random() * .65), one = this.live[i];
      this.place.set([x + some(spread), y + some(spread * .5), z + some(spread)], i * 3);
      Object.assign(one, { age: 0, life: look.life * (.7 + Math.random() * .6), vx: vx + Math.cos(turn) * push, vy: look.lift * (.4 + Math.random() * .8), vz: vz + Math.sin(turn) * push, look, size: look.size * size * (.65 + Math.random() * .7) });
      this.tint.set(color ?? look.colors[Math.floor(Math.random() * look.colors.length)]).toArray(this.color, i * 4);
      this.color[i * 4 + 3] = look.alpha; this.shape[i * 2] = one.size; this.shape[i * 2 + 1] = look.glow;
    }
  }

  update(dt: number) {
    this.live.forEach((one, i) => {
      if (one.age >= one.life) { this.color[i * 4 + 3] = 0; return; }
      one.age += dt;
      const { look } = one, k = one.age / one.life, slow = Math.exp(-look.drag * dt);
      one.vx *= slow; one.vz *= slow; one.vy = one.vy * slow - look.gravity * dt;
      this.place[i * 3] += one.vx * dt; this.place[i * 3 + 1] += one.vy * dt; this.place[i * 3 + 2] += one.vz * dt;
      this.shape[i * 2] = Math.max(.02, one.size * (1 + look.grow * k)); this.color[i * 4 + 3] = k >= 1 ? 0 : look.alpha * (1 - k * k);
    });
    for (const attribute of Object.values(this.points.geometry.attributes)) (attribute as THREE.BufferAttribute).needsUpdate = true;
  }
}

const MARKS = 900;
/** Dark lines that a drift leaves on the road. The oldest go first. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly places = new Float32Array(MARKS * 12);
  private next = 0;
  private readonly last = new Map<string, [number, number, number, number, number, number]>();

  constructor() {
    const geometry = new THREE.BufferGeometry(), index: number[] = [];
    geometry.setAttribute('position', new THREE.BufferAttribute(this.places, 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x15132a, transparent: true, opacity: .34, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }

  leave(kart: Kart, id: number) {
    const { state } = kart, on = state.drifting && !state.airborne, slip = state.heading - state.driftSide * .45, x = Math.sin(slip), z = Math.cos(slip);
    for (const side of [-1, 1]) {
      const key = `${id}${side}`;
      if (!on) { this.last.delete(key); continue; }
      const wx = state.position.x - x * .75 - z * side * .6, wz = state.position.z - z * .75 + x * side * .6, y = state.position.y + .045;
      const edge: [number, number, number, number, number, number] = [wx - z * .17, y, wz + x * .17, wx + z * .17, y, wz - x * .17], before = this.last.get(key);
      this.last.set(key, edge);
      if (!before || Math.hypot(before[0] - edge[0], before[2] - edge[2]) > 5) continue;
      this.places.set([...before, ...edge], this.next * 12); this.next = (this.next + 1) % MARKS;
    }
    (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
  clear() { this.places.fill(0); this.last.clear(); (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; }
}
