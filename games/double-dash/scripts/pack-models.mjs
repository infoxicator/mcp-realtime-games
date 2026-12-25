// Puts the chosen Kenney models (CC0) into one file: node scripts/pack-models.mjs <folder with the unpacked kits>
// The kits are "car", "toycar" and "nature". Their pictures stay out of the file, because an app in a chat may not
// load the blob: links that three.js would make for them. src/game/kit.ts loads the two colour maps instead.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const kits = process.argv[2], out = new URL('../src/assets/', import.meta.url).pathname;
if (!kits) throw new Error('Give the folder that holds the kits.');
const CHOICE = {
  car: ['Models/GLB format', ['kart-ooli', 'kart-oozi', 'kart-oopi', 'kart-oobi', 'kart-oodi']],
  toycar: ['Models/GLB format', ['item-box', 'gate-finish']],
  nature: ['Models/GLTF format', ['tree_fat', 'tree_oak', 'tree_default', 'tree_detailed', 'tree_cone', 'tree_palmDetailedTall', 'tree_palmDetailedShort', 'tree_palmBend',
    'plant_bushLarge', 'grass_large', 'flower_redA', 'flower_yellowA', 'flower_purpleA', 'mushroom_red', 'rock_largeA', 'rock_largeC', 'rock_tallA', 'rock_tallC', 'rock_tallH', 'canoe']],
};
const all = { asset: { version: '2.0', generator: 'pack-models' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
const chunks = []; let size = 0;

for (const [kit, [folder, names]] of Object.entries(CHOICE)) for (const name of names) {
  const file = readFileSync(join(kits, kit, folder, `${name}.glb`)), jsonSize = file.readUInt32LE(12), gltf = JSON.parse(file.subarray(20, 20 + jsonSize)), at = 28 + jsonSize;
  const from = { node: all.nodes.length, mesh: all.meshes.length, material: all.materials.length, accessor: all.accessors.length, view: all.bufferViews.length };
  const data = file.subarray(at, at + file.readUInt32LE(at - 8)), pad = Buffer.alloc((4 - data.length % 4) % 4);
  for (const view of gltf.bufferViews) all.bufferViews.push({ ...view, buffer: 0, byteOffset: (view.byteOffset ?? 0) + size });
  chunks.push(data, pad); size += data.length + pad.length;
  for (const accessor of gltf.accessors) all.accessors.push({ ...accessor, bufferView: accessor.bufferView + from.view });
  for (const material of gltf.materials) all.materials.push({ name: kit === 'nature' ? material.name : kit });
  for (const mesh of gltf.meshes) all.meshes.push({ primitives: mesh.primitives.map(({ attributes, indices, material }) => ({
    attributes: Object.fromEntries(Object.entries(attributes).filter(([key]) => key === 'POSITION' || key === 'NORMAL' || (key === 'TEXCOORD_0' && kit !== 'nature')).map(([key, value]) => [key, value + from.accessor])),
    ...(indices === undefined ? {} : { indices: indices + from.accessor }), material: material + from.material })) });
  for (const node of gltf.nodes) all.nodes.push({ ...node, ...(node.mesh === undefined ? {} : { mesh: node.mesh + from.mesh }), ...(node.children ? { children: node.children.map(child => child + from.node) } : {}) });
  all.scenes[0].nodes.push(all.nodes.push({ name: `model:${name}`, children: gltf.scenes[gltf.scene ?? 0].nodes.map(node => node + from.node) }) - 1);
}
all.buffers.push({ byteLength: size });
const json = Buffer.from(JSON.stringify(all)), text = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
const head = Buffer.alloc(20), dataHead = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + size, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
dataHead.writeUInt32LE(size, 0); dataHead.write('BIN\0', 4);
writeFileSync(join(out, 'models.glb'), Buffer.concat([head, text, dataHead, ...chunks]));
for (const kit of ['car', 'toycar']) copyFileSync(join(kits, kit, 'Models/GLB format/Textures/colormap.png'), join(out, `${kit}-colors.png`));
console.log(`models.glb: ${(size / 1024).toFixed(0)} KB, ${all.scenes[0].nodes.length} models`);
