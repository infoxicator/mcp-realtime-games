import * as THREE from 'three';
import type { Item } from './race';

export const ITEM_COLORS: Record<Item, number> = { comet: 0xff4fa0, bouncer: 0x8be04e, slick: 0x8b6bff, boost: 0xff8a2a };

const glossy = (color: number, glow = .25, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: .3, ...extra });

let glowPicture: THREE.Texture | undefined;
export function halo(color: number, size: number, strength = 1) {
  glowPicture ??= (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!, fade = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,255,255,.85)'); fade.addColorStop(.4, 'rgba(255,255,255,.28)'); fade.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = fade; context.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  })();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowPicture, color, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sprite.scale.setScalar(size);
  return sprite;
}
const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) => { const made = new THREE.Mesh(geometry, material); made.position.set(x, y, z); made.castShadow = true; return made; };

/** A small planet with a ring. It hunts. */
function comet() {
  const group = new THREE.Group(), ring = mesh(new THREE.TorusGeometry(.78, .08, 8, 36), glossy(0xffffff, .4), 0, .6);
  ring.rotation.set(1.2, .3, 0); ring.name = 'ring';
  group.add(mesh(new THREE.IcosahedronGeometry(.48, 1), glossy(ITEM_COLORS.comet, .75, { flatShading: true }), 0, .6), ring);
  return group;
}
/** A rubber ball with studs. It flies straight. */
function bouncer() {
  const group = new THREE.Group(), rubber = glossy(ITEM_COLORS.bouncer, .3), stud = glossy(0xffffff, .2), way = new THREE.Vector3();
  group.add(mesh(new THREE.SphereGeometry(.5, 24, 16), rubber, 0, .6));
  const corners = new THREE.IcosahedronGeometry(.52, 0).attributes.position, seen = new Set<string>();
  for (let i = 0; i < corners.count; i++) {
    way.fromBufferAttribute(corners, i);
    const key = way.toArray().map(value => value.toFixed(2)).join();
    if (seen.has(key)) continue;
    seen.add(key); group.add(mesh(new THREE.SphereGeometry(.14, 10, 8), stud, way.x, way.y + .6, way.z));
  }
  return group;
}
/** A blob of slippery slime with eyes on it. It waits. */
function slick() {
  const group = new THREE.Group(), slime = glossy(ITEM_COLORS.slick, .35, { roughness: .12 });
  const puddle = mesh(new THREE.SphereGeometry(.72, 24, 10), slime, 0, .06), dome = mesh(new THREE.SphereGeometry(.46, 24, 16), slime, 0, .32);
  puddle.scale.y = .2; dome.scale.y = .95; group.add(puddle, dome);
  for (const [x, z, size] of [[.72, .2, .2], [-.62, .42, .16], [-.35, -.68, .2], [.4, -.6, .13]]) { const drop = mesh(new THREE.SphereGeometry(size, 12, 8), slime, x, .06, z); drop.scale.y = .5; group.add(drop); }
  // One pair for each side, because it is mostly seen from behind.
  for (const side of [1, -1]) for (const x of [-.17, .17]) group.add(mesh(new THREE.SphereGeometry(.12, 12, 8), glossy(0xffffff, .3), x, .52, side * .34), mesh(new THREE.SphereGeometry(.06, 10, 8), glossy(0x1a1440, 0), x, .52, side * .435));
  return group;
}
function booster() {
  const group = new THREE.Group(), flame = mesh(new THREE.ConeGeometry(.2, .45, 12), new THREE.MeshBasicMaterial({ color: 0xffe66b }), 0, -.02);
  flame.rotation.x = Math.PI;
  group.add(mesh(new THREE.CylinderGeometry(.27, .3, .74, 18), glossy(ITEM_COLORS.boost, .35), 0, .55), mesh(new THREE.SphereGeometry(.27, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.5, 1), glossy(0xffffff, .2), 0, .92), mesh(new THREE.CylinderGeometry(.31, .31, .14, 18), glossy(0xffffff, .2), 0, .5), flame);
  for (let i = 0; i < 3; i++) { const fin = mesh(new THREE.BoxGeometry(.07, .34, .3), glossy(0xffffff, .2), Math.sin(i * 2.094) * .36, .3, Math.cos(i * 2.094) * .36); fin.rotation.y = i * 2.094; group.add(fin); }
  return group;
}
export const itemModel = (item: Item): THREE.Group => ({ comet, bouncer, slick, boost: booster })[item]();

/** The comet from behind. It is large, and it burns, so that it stands out in a small picture. */
export function threatModel() {
  const group = new THREE.Group(), core = new THREE.Group(), ring = mesh(new THREE.TorusGeometry(1.3, .13, 8, 36), glossy(0xffffff, .5), 0, 1.1);
  core.position.y = 1.1; core.add(mesh(new THREE.IcosahedronGeometry(.82, 1), glossy(0xff2f55, 1, { flatShading: true })));
  ring.rotation.x = 1.25;
  const glow = halo(0xff3048, 7), tail = mesh(new THREE.ConeGeometry(.8, 4.2, 18, 1, true).rotateX(-Math.PI / 2).translate(0, 1.1, -2.3), new THREE.MeshBasicMaterial({ color: 0xff7a3c, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide }));
  glow.position.y = 1.1; tail.castShadow = false;
  group.add(core, ring, tail, glow);
  return { group, core, ring, glow, tail };
}
