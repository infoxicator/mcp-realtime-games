import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import carColors from '../assets/car-colors.png';
import modelsFile from '../assets/models.glb?url';
import toyColors from '../assets/toycar-colors.png';

/** The nature kit has no pictures, only named materials. These are our colours for them. */
const NATURE: Record<string, number> = {
  leafsGreen: 0x4fcf4a, leafsDark: 0x23a24d, leafsFall: 0xffa63d, grass: 0x5fd043, wood: 0xc07c46, woodBark: 0xa8643a, woodDark: 0x8a4f30,
  stone: 0xe9cda6, stoneDark: 0xcfa67c, dirt: 0xd99a66, _defaultMat: 0xe0b488, colorRed: 0xff5a5f, colorYellow: 0xffd23f, colorPurple: 0xb07bff,
};
export interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; matrix: THREE.Matrix4 }

/** Every model, loaded once and shared by all races. */
export class Kit {
  private constructor(private readonly models: Map<string, THREE.Object3D>) {}

  static async load(): Promise<Kit> {
    const pictures = new THREE.TextureLoader(), picture = async (url: string) => {
      const texture = await pictures.loadAsync(url);
      texture.flipY = false; texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const [file, car, toycar] = await Promise.all([new GLTFLoader().loadAsync(modelsFile), picture(carColors), picture(toyColors)]);
    const materials = new Map<string, THREE.MeshStandardMaterial>(), models = new Map<string, THREE.Object3D>();
    file.scene.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const { name } = part.material as THREE.Material;
      let material = materials.get(name);
      if (!material) {
        const map = name === 'car' ? car : name === 'toycar' ? toycar : null;
        material = new THREE.MeshStandardMaterial({ name, map, color: map ? 0xffffff : NATURE[name] ?? 0xffffff, roughness: map ? .5 : .9, side: map ? THREE.DoubleSide : THREE.FrontSide });
        materials.set(name, material);
      }
      part.material = material; part.geometry.userData.shared = material.userData.shared = true;
      part.castShadow = part.receiveShadow = true;
    });
    // GLTFLoader takes the colon out of a name.
    for (const child of file.scene.children) { child.updateMatrixWorld(true); models.set(child.name.replace(/^model:?/, ''), child); }
    return new Kit(models);
  }

  model(name: string): THREE.Object3D {
    const model = this.models.get(name);
    if (!model) throw new Error(`No model ${name}`);
    return model.clone(true);
  }
  /** The meshes of a model, for drawing many of it at once. */
  parts(name: string): Part[] {
    const parts: Part[] = [], model = this.models.get(name);
    if (!model) throw new Error(`No model ${name}`);
    model.traverse(part => { if (part instanceof THREE.Mesh) parts.push({ geometry: part.geometry, material: part.material as THREE.MeshStandardMaterial, matrix: part.matrixWorld.clone() }); });
    return parts;
  }
}

/** A mesh inside a model. GLTFLoader puts a number behind a name that is used twice. */
export function part(model: THREE.Object3D, name: string) {
  let found: THREE.Object3D | undefined;
  model.traverse(child => { if (child.name.startsWith(name)) found ??= child; });
  if (!found) throw new Error(`No part ${name}`);
  return found as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

/** Frees what one race made, and leaves the shared models alone. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse(part => {
    const { geometry, material } = part as Partial<THREE.Mesh>;
    if (geometry && !geometry.userData.shared) geometry.dispose();
    for (const one of [material ?? []].flat()) if (!one.userData.shared) { (one as THREE.MeshStandardMaterial).map?.userData.own && (one as THREE.MeshStandardMaterial).map!.dispose(); one.dispose(); }
    if (part instanceof THREE.InstancedMesh) part.dispose();
  });
}

/** A picture drawn in code. */
export function drawn(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; texture.userData.own = true;
  return texture;
}
