import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import armsCtGlb from "../assets/arms-ct.glb";
import armsTGlb from "../assets/arms-t.glb";
import operatorCtColor from "../assets/operator-ct-color.webp";
import operatorCtNormal from "../assets/operator-ct-normal.webp";
import operatorCtRough from "../assets/operator-ct-rough.webp";
import operatorCtGlb from "../assets/operator-ct.glb";
import operatorTColor from "../assets/operator-t-color.webp";
import operatorTNormal from "../assets/operator-t-normal.webp";
import operatorTRough from "../assets/operator-t-rough.webp";
import operatorTGlb from "../assets/operator-t.glb";
import weaponsGlb from "../assets/weapons.glb";
import { AI_PLAYER_ID, type PlayerSnapshot, type WeaponId } from "../shared/protocol";
import { WEAPON_SPECS } from "../shared/weapons";

/**
 * Skinned Counter-Strike-style operators, their weapons and first-person arms.
 * Assets come from scripts/characters (Blender). Models face +Z, the game looks down -Z.
 */
type Side = "ct" | "t";
type BodyClip = "idle" | "run" | "crouch" | "crouchwalk" | "death";
type ArmClip = "arms_rifle" | "arms_pistol" | "arms_reload" | "arms_death";
const BODY_CLIPS: BodyClip[] = ["idle", "run", "crouch", "crouchwalk", "death"];
const ARM_CLIPS: ArmClip[] = ["arms_rifle", "arms_pistol", "arms_reload", "arms_death"];
const ARM_BONE = /^(Clavicle|UpperArm|ForeArm|Hand|Index|Middle|Ring|Pinky|Thumb)/;
const FACE_FORWARD = Math.PI;
/** Ground speed, in m/s, at which a clip played at normal rate does not slide. */
const RUN_CLIP_SPEED = 2.6;
const CROUCH_CLIP_SPEED = 1.05;
const MUZZLE_Z: Record<WeaponId, number> = {
  carbine: -0.66,
  rifle: -0.69,
  deagle: -0.21,
  sniper: -0.89,
  shotgun: -0.63,
  rocket_launcher: -0.72,
  laser_blade: -0.4,
};

interface OperatorTemplate {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  /** Undo the rest orientation of a bone, so a delta can be read in model space. */
  restInverse: Record<"Weapon" | "Head", THREE.Quaternion>;
}

const operators: Partial<Record<Side, OperatorTemplate>> = {};
const materials: Partial<Record<Side, THREE.MeshStandardMaterial>> = {};
const arms: Partial<Record<Side, THREE.Object3D>> = {};
let weapons: THREE.Object3D | null = null;

const sideOf = (team: string): Side => (team === "wardens" ? "ct" : "t");
const holdsPistol = (weapon: WeaponId) => weapon === "deagle" || weapon === "laser_blade";

/** Decode straight from bytes: an MCP App's CSP may block blob: and data: URLs. */
async function texture(bytes: Uint8Array, srgb: boolean): Promise<THREE.Texture> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/webp" }), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

async function load(): Promise<void> {
  const loader = new GLTFLoader();
  const parse = (bytes: Uint8Array) => loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const operator = async (
    side: Side,
    glb: Uint8Array,
    armsGlb: Uint8Array,
    color: Uint8Array,
    normal: Uint8Array,
    rough: Uint8Array,
  ) => {
    const [gltf, armsGltf, map, normalMap, roughnessMap] = await Promise.all([
      parse(glb),
      parse(armsGlb),
      texture(color, true),
      texture(normal, false),
      texture(rough, false),
    ]);
    materials[side] = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      roughnessMap,
      metalness: 0,
      // A little self-light keeps players readable in deep shade; hits flash through the same channel.
      emissiveMap: map,
      emissive: "#ffffff",
      emissiveIntensity: BASE_GLOW,
    });
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const restInverse = (name: string) =>
      scene.getObjectByName(name)!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const clips = new Map<string, THREE.AnimationClip>();
    for (const clip of gltf.animations) {
      const wantsArms = clip.name.startsWith("arms_");
      const tracks = clip.tracks.filter((t) => ARM_BONE.test(t.name) === wantsArms && !t.name.startsWith("Weapon."));
      clips.set(clip.name, new THREE.AnimationClip(clip.name, clip.duration, tracks));
    }
    arms[side] = armsGltf.scene;
    operators[side] = { scene, clips, restInverse: { Weapon: restInverse("Weapon"), Head: restInverse("Head") } };
  };
  await Promise.all([
    operator("ct", operatorCtGlb, armsCtGlb, operatorCtColor, operatorCtNormal, operatorCtRough),
    operator("t", operatorTGlb, armsTGlb, operatorTColor, operatorTNormal, operatorTRough),
    parse(weaponsGlb).then((gltf) => {
      gltf.scene.traverse((o) => {
        // No environment map to reflect, so full metalness would render black.
        if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).metalness *= 0.4;
      });
      weapons = gltf.scene;
    }),
  ]);
}
const BASE_GLOW = 0.16;
load().catch((err) => console.warn("Character assets failed to load:", err));

export const soldierAssetsReady = (team: string) => Boolean(operators[sideOf(team)] && weapons);

let shadowTexture: THREE.CanvasTexture | null = null;
/** Soft ground contact, so feet stay planted even where the sun shadow is faint. */
function contactShadow(): THREE.CanvasTexture {
  if (!shadowTexture) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d")!;
    const fade = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    fade.addColorStop(0, "rgba(0,0,0,.9)");
    fade.addColorStop(0.45, "rgba(0,0,0,.45)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
    shadowTexture = new THREE.CanvasTexture(c);
  }
  return shadowTexture;
}

let flashTexture: THREE.CanvasTexture | null = null;
/** Star-shaped additive muzzle flash. */
export function createMuzzleFlash(size: number): THREE.Sprite {
  if (!flashTexture) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d")!;
    ctx.translate(64, 64);
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 40);
    glow.addColorStop(0, "rgba(255,250,225,1)");
    glow.addColorStop(0.35, "rgba(255,205,110,.75)");
    glow.addColorStop(1, "rgba(255,120,20,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(-64, -64, 128, 128);
    for (let i = 0; i < 7; i++) {
      ctx.rotate((Math.PI * 2) / 7);
      const len = 38 + ((i * 37) % 24);
      const ray = ctx.createLinearGradient(0, 0, len, 0);
      ray.addColorStop(0, "rgba(255,240,190,.95)");
      ray.addColorStop(1, "rgba(255,140,30,0)");
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, 7);
      ctx.fill();
    }
    flashTexture = new THREE.CanvasTexture(c);
    flashTexture.colorSpace = THREE.SRGBColorSpace;
  }
  const flash = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: flashTexture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  );
  flash.scale.setScalar(size);
  flash.visible = false;
  return flash;
}

/** RPG-7 and Plasma Katana: live-mod weapons without a real-world Counter-Strike model. */
function buildModWeapon(weapon: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: "#2b3138", metalness: 0.3, roughness: 0.5 });
  if (weapon === "laser_blade") {
    const glow = new THREE.MeshStandardMaterial({ color: "#22d3ee", emissive: "#22d3ee", emissiveIntensity: 1.4 });
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.24, 12), dark);
    hilt.position.set(0, -0.045, 0.02);
    hilt.rotation.x = -0.35;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.74, 0.045), glow);
    blade.position.set(0, 0.42, -0.14);
    blade.rotation.x = -0.35;
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.72, 0.016), new THREE.MeshBasicMaterial({ color: "#ecfeff" }));
    core.position.copy(blade.position);
    core.rotation.copy(blade.rotation);
    g.add(hilt, blade, core);
    return g;
  }
  const olive = new THREE.MeshStandardMaterial({ color: "#4a5638", roughness: 0.7 });
  const wood = new THREE.MeshStandardMaterial({ color: "#6b3f22", roughness: 0.6 });
  const tubeZ = (r0: number, r1: number, len: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 18), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.055, z);
    g.add(m);
  };
  tubeZ(0.02, 0.02, 0.86, -0.02, dark);
  tubeZ(0.03, 0.03, 0.26, 0.05, wood);
  tubeZ(0.055, 0.022, 0.12, 0.45, dark);
  tubeZ(0.042, 0.018, 0.12, -0.5, olive);
  tubeZ(0.008, 0.042, 0.2, -0.66, olive);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.042), wood);
  grip.position.set(0, -0.045, 0.02);
  grip.rotation.x = -0.25;
  g.add(grip);
  return g;
}

/** A weapon with its grip at the origin and its barrel along -Z. */
function buildWeapon(weapon: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const source = weapons?.getObjectByName(weapon);
  if (source) {
    const turned = new THREE.Group();
    turned.rotation.y = FACE_FORWARD;
    turned.add(source.clone(true));
    g.add(turned);
  } else {
    g.add(buildModWeapon(weapon));
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return g;
}

/** First-person weapon held by the viewer's own sleeves and gloves. */
export function buildViewmodel(weapon: WeaponId, team: string): THREE.Group {
  const side = sideOf(team);
  const g = buildWeapon(weapon);
  const source = arms[side]?.getObjectByName(`Arms_${side}_${holdsPistol(weapon) ? "pistol" : "rifle"}`);
  if (source) {
    const held = new THREE.Group();
    held.rotation.y = FACE_FORWARD;
    const mesh = source.clone(true);
    mesh.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = materials[side]!;
    });
    held.add(mesh);
    g.add(held);
  }
  return g;
}
export const muzzleOffset = (weapon: WeaponId) => new THREE.Vector3(0, 0.045, MUZZLE_Z[weapon]);

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qc = new THREE.Quaternion();
const IDENTITY = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class Soldier {
  readonly root = new THREE.Group();
  readonly hasModel: boolean;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly model = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly bones: Record<string, THREE.Object3D> = {};
  private readonly template: OperatorTemplate | undefined;
  private readonly gunMount = new THREE.Group();
  private readonly muzzle = createMuzzleFlash(0.5);
  private gun: THREE.Object3D | null = null;
  private legYaw = 0;
  private dropped = false;

  constructor(
    p: PlayerSnapshot,
    private weapon: WeaponId = p.weapon,
  ) {
    const side = sideOf(p.team);
    this.template = operators[side];
    this.hasModel = soldierAssetsReady(p.team);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.55, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    this.model.rotation.y = FACE_FORWARD;
    this.root.add(shadow, this.model);

    if (!this.hasModel || !this.template) {
      // Only on screen for the moment the embedded assets take to decode.
      this.material = new THREE.MeshStandardMaterial({ color: side === "ct" ? "#2a3950" : "#59573a" });
      const stand = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.25, 6, 12), this.material);
      stand.position.y = 0.85;
      this.model.add(stand);
      return;
    }

    this.material = materials[side]!.clone();
    const body = cloneSkinned(this.template.scene);
    body.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) {
        o.material = this.material;
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false; // bounds are measured in the rest pose
      }
    });
    this.model.add(body);
    for (const name of ["Hips", "Spine", "Chest", "Head", "Weapon"]) this.bones[name] = body.getObjectByName(name)!;

    if (p.id === AI_PLAYER_ID) {
      // Infrared strobe on the back of the helmet marks the AI teammate without breaking the kit.
      const strobe = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.018, 0.012),
        new THREE.MeshStandardMaterial({ color: "#0e3a44", emissive: "#22d3ee", emissiveIntensity: 1.6 }),
      );
      const holder = new THREE.Group();
      holder.quaternion.copy(this.template.restInverse.Head);
      strobe.position.set(0, 0.125, -0.115);
      holder.add(strobe);
      this.bones.Head.add(holder);
    }

    this.gunMount.quaternion.copy(this.template.restInverse.Weapon);
    this.bones.Weapon.add(this.gunMount);
    this.gunMount.add(this.muzzle);
    this.setWeapon(p.weapon);

    this.mixer = new THREE.AnimationMixer(body);
    for (const name of [...BODY_CLIPS, ...ARM_CLIPS]) {
      const clip = this.template.clips.get(name);
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      const scrubbed = name === "death" || name === "arms_death" || name === "arms_reload";
      if (scrubbed) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.timeScale = 0;
      }
      action.play();
      action.setEffectiveWeight(name === "idle" || name === (holdsPistol(p.weapon) ? "arms_pistol" : "arms_rifle") ? 1 : 0);
      this.actions.set(name, action);
    }
    const idle = this.actions.get("idle");
    if (idle) idle.time = Math.random() * idle.getClip().duration;
  }

  setWeapon(weapon: WeaponId) {
    if (!this.hasModel || (this.gun && weapon === this.weapon)) return;
    this.weapon = weapon;
    if (this.gun) this.gun.removeFromParent();
    this.gun = buildWeapon(weapon);
    this.gun.rotation.y = FACE_FORWARD;
    this.gunMount.add(this.gun);
    this.muzzle.position.set(0, 0.045, -MUZZLE_Z[weapon] + 0.05);
  }

  dispose() {
    this.root.removeFromParent();
    this.mixer?.stopAllAction();
    this.material.dispose();
  }

  update(p: PlayerSnapshot, dt: number, bigHead: boolean) {
    this.material.emissive.set("#ffffff");
    this.material.emissiveIntensity = (this.material.emissiveMap ? BASE_GLOW : 0) + p.hitFlash * 1.5;
    this.muzzle.visible = p.alive && p.muzzleFlash > 0.25 && p.weapon !== "laser_blade";
    if (this.muzzle.visible) this.muzzle.material.rotation = Math.random() * Math.PI * 2;
    if (!this.mixer) return;
    this.setWeapon(p.weapon);

    // Travel direction relative to where the player looks; legs turn, the rifle does not.
    const speed = p.alive ? Math.hypot(p.vx, p.vz) : 0;
    const moving = speed > 0.4;
    const forward = -p.vx * Math.sin(p.yaw) - p.vz * Math.cos(p.yaw);
    const strafe = p.vx * Math.cos(p.yaw) - p.vz * Math.sin(p.yaw);
    let heading = moving ? Math.atan2(-strafe, forward) : 0;
    let direction = 1;
    if (Math.abs(heading) > Math.PI * 0.56) {
      heading -= Math.sign(heading) * Math.PI;
      direction = -1;
    }
    this.legYaw += (heading - this.legYaw) * damp(10, dt);

    const body: BodyClip = !p.alive ? "death" : p.crouching ? (moving ? "crouchwalk" : "crouch") : moving ? "run" : "idle";
    const hold: ArmClip = holdsPistol(p.weapon) ? "arms_pistol" : "arms_rifle";
    const armClip: ArmClip = !p.alive ? "arms_death" : p.reloading > 0 && hold === "arms_rifle" ? "arms_reload" : hold;
    const ease = damp(p.alive ? 12 : 30, dt);
    for (const [name, action] of this.actions) {
      const target = name === body || name === armClip ? 1 : 0;
      const w = action.getEffectiveWeight();
      action.setEffectiveWeight(Math.abs(target - w) < 0.004 ? target : w + (target - w) * ease);
    }
    // A respawned player snaps out of the death pose rather than rising from the floor.
    if (p.alive && this.dropped) for (const [name, a] of this.actions) a.setEffectiveWeight(name === body || name === armClip ? 1 : 0);

    const rate = (clipSpeed: number) => direction * THREE.MathUtils.clamp(speed / clipSpeed / (p.scale || 1), 0.6, 1.9);
    this.actions.get("run")?.setEffectiveTimeScale(rate(RUN_CLIP_SPEED));
    this.actions.get("crouchwalk")?.setEffectiveTimeScale(rate(CROUCH_CLIP_SPEED));
    const scrub = (name: string, t: number) => {
      const a = this.actions.get(name);
      if (a) a.time = THREE.MathUtils.clamp(t, 0, 0.999) * a.getClip().duration;
    };
    scrub("death", p.deathTime);
    scrub("arms_death", p.deathTime);
    scrub("arms_reload", 1 - p.reloading / Math.max(0.1, WEAPON_SPECS[p.weapon].reloadTime));
    this.mixer.update(dt);

    this.bones.Head.scale.setScalar(bigHead ? 2.15 : 1);
    if (p.alive) this.aim(p.pitch + p.muzzleFlash * 0.03);
    this.updateDroppedGun(p);
  }

  /** Turn the hips into the stride, then bring the spine back until the weapon points along the view. */
  private aim(pitch: number) {
    const { Hips, Spine, Chest, Head, Weapon } = this.bones;
    Hips.quaternion.premultiply(qa.setFromAxisAngle(UP, this.legYaw));
    const want = qc.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -THREE.MathUtils.clamp(pitch, -1.15, 1.15));
    this.steer(Spine, Weapon, "Weapon", want, 0.45);
    this.steer(Chest, Weapon, "Weapon", want, 1);
    this.steer(Head, Head, "Head", want, 0.85);
  }

  /** Rotate `joint` so that `bone`'s offset from rest approaches `want`, all in model space. */
  private steer(joint: THREE.Object3D, bone: THREE.Object3D, rest: "Weapon" | "Head", want: THREE.Quaternion, amount: number) {
    this.root.updateWorldMatrix(true, false);
    this.model.updateMatrixWorld(true);
    const toModel = this.model.getWorldQuaternion(new THREE.Quaternion()).invert();
    const current = bone.getWorldQuaternion(qa).premultiply(toModel).multiply(this.template!.restInverse[rest]);
    const delta = current.invert().premultiply(want);
    const part = new THREE.Quaternion().slerpQuaternions(IDENTITY, delta, amount);
    const parent = joint.parent!.getWorldQuaternion(qb).premultiply(toModel);
    joint.quaternion.premultiply(parent.clone().invert().multiply(part).multiply(parent));
  }

  /** The weapon leaves the hands on death and settles flat on the ground. */
  private updateDroppedGun(p: PlayerSnapshot) {
    if (!p.alive && p.deathTime > 0.12) {
      if (!this.dropped) {
        this.dropped = true;
        this.root.attach(this.gunMount);
      }
      const t = Math.min(1, (p.deathTime - 0.12) / 0.45);
      this.gunMount.position.y += (0.05 - this.gunMount.position.y) * t * t;
      this.gunMount.quaternion.slerp(qa.setFromEuler(new THREE.Euler(0, 0.7, Math.PI / 2)), t * t);
    } else if (p.alive && this.dropped) {
      this.dropped = false;
      this.bones.Weapon.add(this.gunMount);
      this.gunMount.position.set(0, 0, 0);
      this.gunMount.quaternion.copy(this.template!.restInverse.Weapon);
      this.gunMount.scale.setScalar(1);
    }
  }
}
