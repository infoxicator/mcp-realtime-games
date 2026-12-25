import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import fpAk47GlbBytes from "../assets/fp-ak47.glb";
import fpCarbineGlbBytes from "../assets/fp-carbine.glb";
import operatorCtGlbBytes from "../assets/operator-ct.glb";
import operatorTGlbBytes from "../assets/operator-t.glb";
import {
  BOMB_SITES,
  CROUCH_EYE_HEIGHT,
  EYE_HEIGHT,
  MAP_BOXES,
  MAP_RAMPS,
  MAP_SIZE,
  dynamicObjectBoxes,
  raycastMapHit,
  type RampSurface,
} from "../shared/map";
import {
  AI_PLAYER_ID,
  type AtmosphereId,
  type CameraMode,
  type DynamicMapObject,
  type PlayerSnapshot,
  type Snapshot,
  type TracerStyle,
  type Vec3,
  type WeaponId,
} from "../shared/protocol";
import { createMaterialPalette, type MaterialPalette } from "./textures";

interface SoldierRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftKnee: THREE.Object3D | null;
  rightKnee: THREE.Object3D | null;
  weaponGroup: THREE.Group;
  muzzle: THREE.Mesh;
  label: THREE.Sprite;
  labelText: string;
  labelHp: number;
  team: string;
  weapon: WeaponId;
  isAi: boolean;
  hasGlb: boolean;
  hitMats: THREE.MeshStandardMaterial[];
  interpPos: THREE.Vector3;
  interpYaw: number;
}

interface TracerVisual {
  mesh: THREE.Mesh;
  born: number;
  life: number;
}

interface ExplosionVisual {
  group: THREE.Group;
  light: THREE.PointLight;
  born: number;
  life: number;
  radius: number;
  kind: string;
}

interface SparkBurst {
  points: THREE.Points;
  velocities: Float32Array;
  born: number;
  life: number;
}

interface AtmoConfig {
  fogColor: THREE.Color;
  fogDensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunPos: THREE.Vector3;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  nightLightIntensity: number;
}

const ATMO_CONFIGS: Record<AtmosphereId, AtmoConfig> = {
  sunfall: {
    fogColor: new THREE.Color("#e8d9c0"),
    fogDensity: 0.0075,
    sunColor: new THREE.Color("#fff3da"),
    sunIntensity: 2.35,
    sunPos: new THREE.Vector3(42, 58, 28),
    hemiSky: new THREE.Color("#d4ecff"),
    hemiGround: new THREE.Color("#d4b183"),
    hemiIntensity: 1.15,
    nightLightIntensity: 0,
  },
  sunset: {
    fogColor: new THREE.Color("#c9724b"),
    fogDensity: 0.011,
    sunColor: new THREE.Color("#ff9d5c"),
    sunIntensity: 2.3,
    sunPos: new THREE.Vector3(58, 20, 34),
    hemiSky: new THREE.Color("#ffc896"),
    hemiGround: new THREE.Color("#5a3742"),
    hemiIntensity: 0.92,
    nightLightIntensity: 12,
  },
  night_ops: {
    fogColor: new THREE.Color("#0d172e"),
    fogDensity: 0.014,
    sunColor: new THREE.Color("#93c5fd"),
    sunIntensity: 0.95,
    sunPos: new THREE.Vector3(-28, 48, -20),
    hemiSky: new THREE.Color("#4f74b3"),
    hemiGround: new THREE.Color("#1e293b"),
    hemiIntensity: 0.78,
    nightLightIntensity: 32,
  },
  cyber_neon: {
    fogColor: new THREE.Color("#170d33"),
    fogDensity: 0.013,
    sunColor: new THREE.Color("#38bdf8"),
    sunIntensity: 1.35,
    sunPos: new THREE.Vector3(24, 48, 24),
    hemiSky: new THREE.Color("#c084fc"),
    hemiGround: new THREE.Color("#0e4a66"),
    hemiIntensity: 1.05,
    nightLightIntensity: 26,
  },
  sandstorm: {
    fogColor: new THREE.Color("#cf9e60"),
    fogDensity: 0.036,
    sunColor: new THREE.Color("#ffe0a8"),
    sunIntensity: 1.75,
    sunPos: new THREE.Vector3(30, 36, 12),
    hemiSky: new THREE.Color("#ebd0a0"),
    hemiGround: new THREE.Color("#9e7442"),
    hemiIntensity: 1.05,
    nightLightIntensity: 0,
  },
};

function makeNameplateTexture(name: string, team: string, isAi: boolean, hp: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 52;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "rgba(8, 12, 22, 0.78)";
  ctx.beginPath();
  ctx.roundRect(14, 4, 228, 44, 8);
  ctx.fill();
  ctx.strokeStyle = isAi ? "#22d3ee" : team === "wardens" ? "#38bdf8" : "#fb923c";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = isAi ? "#67e8f9" : "#f8fafc";
  ctx.font = "800 19px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(name.slice(0, 18), 128, 24);

  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(30, 34, 196, 7);
  ctx.fillStyle = hp > 50 ? "#4ade80" : hp > 25 ? "#facc15" : "#f87171";
  ctx.fillRect(30, 34, Math.max(0, Math.min(1, hp / 100)) * 196, 7);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sleek sculpted weapon meshes (cylindrical barrels, rails, sights, RPG-7, Plasma Katana, sculpted arms). */
function buildWeaponMesh(weapon: WeaponId, withHands = true): THREE.Group {
  const g = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: "#364152", metalness: 0.42, roughness: 0.36 });
  const gunmetal = new THREE.MeshStandardMaterial({ color: "#64748b", metalness: 0.55, roughness: 0.3 });
  const wood = new THREE.MeshStandardMaterial({ color: "#a8622e", roughness: 0.62 });
  const glove = new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.85 });
  const sleeve = new THREE.MeshStandardMaterial({ color: "#2b4a73", roughness: 0.78 });
  const accentColor =
    weapon === "rocket_launcher"
      ? "#fb923c"
      : weapon === "laser_blade"
        ? "#22d3ee"
        : weapon === "sniper"
          ? "#a855f7"
          : "#22d3ee";
  const accent = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: weapon === "laser_blade" ? 1.4 : 0.45,
    roughness: 0.25,
  });

  if (withHands) {
    // Sculpted cylindrical tactical forearms & rounded gloves
    const rForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.28, 10), sleeve);
    rForearm.rotation.set(Math.PI / 2 - 0.22, 0, -0.15);
    rForearm.position.set(0.045, -0.13, 0.22);
    const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), glove);
    rHand.scale.set(0.95, 0.85, 1.25);
    rHand.position.set(0.01, -0.085, 0.07);
    g.add(rForearm, rHand);

    if (weapon !== "deagle" && weapon !== "laser_blade") {
      const lForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 0.32, 10), sleeve);
      lForearm.rotation.set(Math.PI / 2 - 0.25, 0.48, 0.1);
      lForearm.position.set(-0.14, -0.14, -0.06);
      const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), glove);
      lHand.scale.set(1.0, 0.85, 1.2);
      lHand.position.set(-0.045, -0.055, -0.23);
      g.add(lForearm, lHand);
    }
  }

  if (weapon === "laser_blade") {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.28, 10), gunmetal);
    hilt.position.set(0, -0.04, -0.05);
    hilt.rotation.x = -0.35;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.045), darkMetal);
    guard.position.set(0, 0.08, -0.1);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.72, 0.062), accent);
    blade.position.set(0, 0.42, -0.22);
    blade.rotation.x = -0.35;
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.01, 0.7, 0.03),
      new THREE.MeshBasicMaterial({ color: "#ecfeff" }),
    );
    core.position.copy(blade.position);
    core.rotation.copy(blade.rotation);
    g.add(hilt, guard, blade, core);
  } else if (weapon === "rocket_launcher") {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.92, 14),
      new THREE.MeshStandardMaterial({ color: "#4d6145", roughness: 0.55, metalness: 0.25 }),
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.04, -0.12);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.26, 12), accent);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(0, 0.04, -0.68);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.06, 14), darkMetal);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0.04, -0.42);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.14, 0.07), darkMetal);
    grip.position.set(0, -0.07, -0.05);
    g.add(tube, cone, band, grip);
  } else if (weapon === "deagle") {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.34), gunmetal);
    slide.position.set(0, 0.04, -0.05);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 10), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.045, -0.23);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.14, 0.076), darkMetal);
    grip.position.set(0, -0.05, 0.06);
    grip.rotation.x = 0.22;
    g.add(slide, barrel, grip);
  } else if (weapon === "sniper") {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.095, 0.54),
      new THREE.MeshStandardMaterial({ color: "#3d6b52", roughness: 0.52 }),
    );
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.7, 12), gunmetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.028, -0.52);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.32, 14), darkMetal);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.11, -0.08);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.015, 14), accent);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.11, 0.085);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.12, 0.1), darkMetal);
    mag.position.set(0, -0.08, -0.08);
    g.add(body, barrel, scope, lens, mag);
  } else if (weapon === "shotgun") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.09, 0.44), darkMetal);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.54, 12), gunmetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.032, -0.36);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.44, 10), darkMetal);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.006, -0.32);
    const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.22, 10), wood);
    pump.rotation.x = Math.PI / 2;
    pump.position.set(0, -0.008, -0.32);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.088, 0.25), wood);
    stock.position.set(0, -0.02, 0.28);
    g.add(body, barrel, tube, pump, stock);
  } else if (weapon === "carbine") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.095, 0.44), darkMetal);
    const handguard = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.28, 10), gunmetal);
    handguard.rotation.x = Math.PI / 2;
    handguard.position.set(0, 0.016, -0.32);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.014, 0.3), accent);
    stripe.position.set(0, 0.034, -0.06);
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.25, 12), darkMetal);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.018, -0.57);
    const holo = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.048, 0.08), darkMetal);
    holo.position.set(0, 0.078, -0.04);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.032, 0.028),
      new THREE.MeshBasicMaterial({ color: "#22d3ee", transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
    );
    glass.position.set(0, 0.082, -0.04);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.072), gunmetal);
    mag.position.set(0, -0.1, -0.1);
    mag.rotation.x = -0.16;
    g.add(body, handguard, stripe, suppressor, holo, glass, mag);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.092, 0.44), darkMetal);
    const handguard = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.26, 8), wood);
    handguard.rotation.x = Math.PI / 2;
    handguard.position.set(0, 0.008, -0.3);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.36, 12), gunmetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.024, -0.52);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.095, 0.26), wood);
    stock.position.set(0, -0.025, 0.28);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.19, 0.078), gunmetal);
    mag.position.set(0, -0.11, -0.12);
    mag.rotation.x = -0.28;
    g.add(body, handguard, barrel, stock, mag);
  }

  return g;
}

let operatorCtTemplate: THREE.Group | null = null;
let operatorTTemplate: THREE.Group | null = null;
let fpCarbineTemplate: THREE.Group | null = null;
let fpAk47Template: THREE.Group | null = null;
const operatorLoader = new GLTFLoader();
try {
  operatorLoader.parse(
    new Uint8Array(operatorCtGlbBytes).buffer,
    "",
    (gltf) => {
      operatorCtTemplate = gltf.scene;
    },
    (err) => {
      console.warn("Failed to parse operator-ct.glb:", err);
    },
  );
  operatorLoader.parse(
    new Uint8Array(operatorTGlbBytes).buffer,
    "",
    (gltf) => {
      operatorTTemplate = gltf.scene;
    },
    (err) => {
      console.warn("Failed to parse operator-t.glb:", err);
    },
  );
  operatorLoader.parse(
    new Uint8Array(fpCarbineGlbBytes).buffer,
    "",
    (gltf) => {
      fpCarbineTemplate = gltf.scene;
    },
    (err) => {
      console.warn("Failed to parse fp-carbine.glb:", err);
    },
  );
  operatorLoader.parse(
    new Uint8Array(fpAk47GlbBytes).buffer,
    "",
    (gltf) => {
      fpAk47Template = gltf.scene;
    },
    (err) => {
      console.warn("Failed to parse fp-ak47.glb:", err);
    },
  );
} catch (err) {
  console.warn("GLB preload skipped:", err);
}

/** Build articulated classic Counter-Strike CT (SAS/SEAL) or T (Phoenix Connexion) soldier from Blender GLB. */
function buildSoldierRig(p: PlayerSnapshot): SoldierRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const isWarden = p.team === "wardens";
  const isAi = p.id === AI_PLAYER_ID;

  // Classic CS authentic matte tactical palettes (CT navy BDU + charcoal-olive Kevlar vs T olive-khaki + slate cargo)
  const uniformMat = new THREE.MeshStandardMaterial({
    color: isWarden ? "#243f66" : "#6b6143",
    roughness: 0.78,
    metalness: 0.04,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: isWarden ? "#1e3657" : "#524e47",
    roughness: 0.82,
    metalness: 0.04,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    color: isAi ? "#1e3b46" : isWarden ? "#2a302b" : "#3a2d22",
    roughness: 0.68,
    metalness: 0.1,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: isAi ? "#234352" : "#2b393e",
    roughness: 0.56,
    metalness: 0.14,
  });
  const gearMat = new THREE.MeshStandardMaterial({ color: "#1c2026", roughness: 0.62, metalness: 0.16 });
  const gogglesMat = new THREE.MeshStandardMaterial({
    color: isAi ? "#22b8cf" : "#1c4b6e",
    emissive: isAi ? "#0891b2" : "#000000",
    emissiveIntensity: isAi ? 0.35 : 0,
    roughness: 0.16,
    metalness: 0.55,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: isAi ? "#22d3ee" : isWarden ? "#3b82f6" : "#c83b22",
    emissive: isAi ? "#06b6d4" : "#000000",
    emissiveIntensity: isAi ? 0.45 : 0,
    roughness: 0.58,
    metalness: 0.08,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: "#d4a37f", roughness: 0.72 });
  const eyesMat = new THREE.MeshStandardMaterial({ color: "#171412", roughness: 0.25, metalness: 0.35 });
  const hitMats = [uniformMat, vestMat, pantsMat];

  // Soft contact shadow disc on ground
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 18),
    new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.32, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  let head: THREE.Object3D;
  let leftLeg: THREE.Object3D;
  let rightLeg: THREE.Object3D;
  let leftKnee: THREE.Object3D | null = null;
  let rightKnee: THREE.Object3D | null = null;
  let hasGlb = false;

  const tmpl = isWarden ? operatorCtTemplate : operatorTTemplate;
  if (tmpl) {
    hasGlb = true;
    const model = tmpl.clone(true);
    // Apply classic Counter-Strike PBR materials and shadow flags to the Blender-sculpted meshes
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mName = (obj.material as THREE.Material | undefined)?.name ?? "";
        if (mName.startsWith("MatUniform")) obj.material = uniformMat;
        else if (mName.startsWith("MatPants")) obj.material = pantsMat;
        else if (mName.startsWith("MatVest")) obj.material = vestMat;
        else if (mName.startsWith("MatHelmet")) obj.material = helmetMat;
        else if (mName.startsWith("MatGear")) obj.material = gearMat;
        else if (mName.startsWith("MatGoggles")) obj.material = gogglesMat;
        else if (mName.startsWith("MatAccent")) obj.material = accentMat;
        else if (mName.startsWith("MatSkin")) obj.material = skinMat;
        else if (mName.startsWith("MatEyes")) obj.material = eyesMat;
      }
    });
    body.add(model);
    head = model.getObjectByName("HeadPivot") ?? new THREE.Group();
    leftLeg = model.getObjectByName("LeftLegPivot") ?? new THREE.Group();
    rightLeg = model.getObjectByName("RightLegPivot") ?? new THREE.Group();
    leftKnee = model.getObjectByName("LeftKneePivot") ?? null;
    rightKnee = model.getObjectByName("RightKneePivot") ?? null;
  } else {
    // Immediate fallback while GLTF finishes async microtask parse
    head = new THREE.Group();
    head.position.set(0, 1.56, 0);
    leftLeg = new THREE.Group();
    leftLeg.position.set(-0.12, 0.84, 0);
    rightLeg = new THREE.Group();
    rightLeg.position.set(0.12, 0.84, 0);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.52, 8, 12), vestMat);
    torso.position.y = 1.15;
    const hMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), gearMat);
    head.add(hMesh);
    body.add(torso, head, leftLeg, rightLeg);
  }

  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(0.14, 1.15, -0.44);
  const gun = buildWeaponMesh(p.weapon, false);
  gun.scale.setScalar(0.95);
  weaponGroup.add(gun);

  const muzzle = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    new THREE.MeshBasicMaterial({ color: "#fef08a" }),
  );
  muzzle.position.set(0, 0.02, -0.68);
  muzzle.visible = false;
  weaponGroup.add(muzzle);

  const labelMat = new THREE.SpriteMaterial({
    map: makeNameplateTexture(p.name, p.team, isAi, p.hp),
    transparent: true,
    depthTest: true,
  });
  const label = new THREE.Sprite(labelMat);
  label.position.set(0, 2.08, 0);
  label.scale.set(1.18, 0.24, 1);

  body.add(weaponGroup);
  root.add(body, label);

  return {
    root,
    body,
    head,
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    weaponGroup,
    muzzle,
    label,
    labelText: p.name,
    labelHp: p.hp,
    team: p.team,
    weapon: p.weapon,
    isAi,
    hasGlb,
    hitMats,
    interpPos: new THREE.Vector3(p.x, p.y, p.z),
    interpYaw: p.yaw,
  };
}

/** Build a walkable ramp or stepped staircase mesh oriented cleanly along rotY (local -Z low, +Z high). */
function buildRampMesh(r: RampSurface, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.position.set(r.x, r.y, r.z);
  g.rotation.y = r.rotY;

  if (r.stepped) {
    const steps = Math.max(5, Math.round(r.h * 3.5));
    const stepD = r.d / steps;
    const stepH = r.h / steps;
    for (let i = 0; i < steps; i++) {
      const h = (i + 1) * stepH;
      const m = new THREE.Mesh(new THREE.BoxGeometry(r.w, h, stepD + 0.04), mat);
      m.position.set(0, h / 2, -r.d / 2 + (i + 0.5) * stepD);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
  } else {
    // True right-triangle sloped ramp prism via ExtrudeGeometry!
    const shape = new THREE.Shape();
    shape.moveTo(-r.d / 2, 0);
    shape.lineTo(r.d / 2, 0);
    shape.lineTo(r.d / 2, r.h);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false });
    geo.translate(0, 0, -r.w / 2);
    geo.rotateY(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  // Subtle glowing safety edge strips on dynamic ramps
  const railMat = new THREE.MeshStandardMaterial({ color: "#38bdf8", emissive: "#0284c7", emissiveIntensity: 0.45 });
  const slopeLen = Math.hypot(r.d, r.h);
  const pitch = Math.atan2(r.h, r.d);
  for (const sx of [-r.w / 2 + 0.08, r.w / 2 - 0.08]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, slopeLen), railMat);
    rail.position.set(sx, r.h / 2 + 0.08, 0);
    rail.rotation.x = -pitch;
    g.add(rail);
  }
  return g;
}

export class SunfallRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private palette: MaterialPalette;
  private skyDome: THREE.Mesh;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private nightLights: THREE.PointLight[] = [];
  private radarDish: THREE.Group | null = null;
  private groundMesh: THREE.Mesh;
  private wallMeshes: { mesh: THREE.Mesh; defaultMat: THREE.Material }[] = [];
  private dustPoints: THREE.Points;

  private soldiers = new Map<string, SoldierRig>();
  private objectMeshes = new Map<string, { group: THREE.Group; wire: THREE.LineSegments; spawnedAt: number }>();
  private grenadeMeshes = new Map<string, THREE.Group>();
  private rocketMeshes = new Map<string, THREE.Group>();
  private pingMeshes = new Map<number, THREE.Group>();
  private decals: THREE.Mesh[] = [];
  private tracers: TracerVisual[] = [];
  private explosions: ExplosionVisual[] = [];
  private sparks: SparkBurst[] = [];
  private seenShots = new Set<number>();
  private seenExplosions = new Set<number>();

  private bombMesh: THREE.Group;
  private bombLed: THREE.Mesh;

  private viewmodelRoot = new THREE.Group();
  private viewmodelWeapon: WeaponId = "carbine";
  private viewmodelHasGlb = false;
  private viewmodelMuzzle: THREE.Mesh;
  private viewmodelLight: THREE.PointLight;
  private lastObjects: DynamicMapObject[] = [];
  private recoilKick = 0;
  private meleeSwing = 0;

  private currentAtmosphere: AtmosphereId = "sunfall";
  private targetAtmo: AtmoConfig = ATMO_CONFIGS.sunfall;
  private lastShotTick = 0;

  constructor(canvas: HTMLCanvasElement, options?: { width?: number; height?: number; shadows?: boolean }) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    if (options?.width && options?.height) {
      this.renderer.setSize(options.width, options.height, false);
    }
    this.renderer.shadowMap.enabled = options?.shadows ?? true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2("#e8d9c0", 0.0075);
    this.camera = new THREE.PerspectiveCamera(76, 16 / 9, 0.08, 260);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);

    this.palette = createMaterialPalette();

    // Procedural Gradient Sky Dome
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(185, 24, 16),
      new THREE.MeshBasicMaterial({ map: this.palette.skies.sunfall, side: THREE.BackSide, fog: false }),
    );
    this.scene.add(this.skyDome);

    // Rich indirect hemisphere + directional sun lighting
    this.hemiLight = new THREE.HemisphereLight("#d4ecff", "#d4b183", 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight("#fff3da", 2.35);
    this.sunLight.position.set(42, 58, 28);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 155;
    this.sunLight.shadow.camera.left = -46;
    this.sunLight.shadow.camera.right = 46;
    this.sunLight.shadow.camera.top = 46;
    this.sunLight.shadow.camera.bottom = -46;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Warm tactical lamps for Sunset / Night Ops / Cyber Neon
    for (const [x, y, z, color] of [
      [24, 6.8, -16, "#fb923c"],
      [-24, 6.8, -16, "#38bdf8"],
      [0, 6.8, 0, "#fde68a"],
      [0, 6.8, -28, "#60a5fa"],
      [0, 6.8, 28, "#f97316"],
    ] as [number, number, number, string][]) {
      const pt = new THREE.PointLight(color, 0, 34, 1.4);
      pt.position.set(x, y, z);
      this.scene.add(pt);
      this.nightLights.push(pt);
    }

    this.groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE + 2, MAP_SIZE + 2), this.palette.ground);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);

    this.buildSunfallArchitecture();

    // Floating sunlit dust motes
    const dustCount = 240;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * MAP_SIZE;
      dustPos[i * 3 + 1] = 0.5 + Math.random() * 8;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * MAP_SIZE;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: "#fff0d1", size: 0.13, transparent: true, opacity: 0.42 }),
    );
    this.scene.add(this.dustPoints);

    // Bomb C4 mesh
    this.bombMesh = new THREE.Group();
    const c4Body = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.18, 0.34),
      new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.5 }),
    );
    this.bombLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 8, 8),
      new THREE.MeshBasicMaterial({ color: "#ef4444" }),
    );
    this.bombLed.position.set(0, 0.12, 0);
    this.bombMesh.add(c4Body, this.bombLed);
    this.bombMesh.visible = false;
    this.scene.add(this.bombMesh);

    // First-person weapon viewmodel + subtle camera rim light
    const vmFill = new THREE.PointLight("#e8f4ff", 2.0, 3.6);
    vmFill.position.set(-0.28, 0.36, 0.18);
    this.camera.add(vmFill);

    this.viewmodelMuzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 8, 8),
      new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0.92 }),
    );
    this.viewmodelMuzzle.visible = false;
    this.viewmodelLight = new THREE.PointLight("#fbbf24", 0, 6);
    this.viewmodelRoot.position.set(0.24, -0.22, -0.44);
    this.viewmodelRoot.add(this.viewmodelMuzzle, this.viewmodelLight);
    this.camera.add(this.viewmodelRoot);
    this.setViewmodelWeapon("carbine");

    this.applyAtmosphere("sunfall", true);
  }

  private buildSunfallArchitecture() {
    const trimMat = new THREE.MeshStandardMaterial({ color: "#e8d4b2", roughness: 0.8 });

    for (const b of MAP_BOXES) {
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const d = b.maxZ - b.minZ;
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      const cz = (b.minZ + b.maxZ) / 2;

      let mat: THREE.Material = this.palette[b.material];
      if (b.material === "plaster" && b.siteMark === "A") mat = this.palette.plasterA;
      else if (b.material === "plaster" && b.siteMark === "B") mat = this.palette.plasterB;

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(cx, cy, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      if (b.material === "sandstone" || b.material === "plaster" || b.material === "arch" || b.material === "balcony") {
        this.wallMeshes.push({ mesh, defaultMat: mat });
      }

      // Architectural coping stone ledge on tall walls
      if ((b.material === "sandstone" || b.material === "plaster") && h >= 5) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.28, 0.24, d + 0.28), trimMat);
        cap.position.set(cx, b.maxY + 0.1, cz);
        this.scene.add(cap);
      }
    }

    // Playable static stone staircases leading up onto A Balcony and B Overlook Balcony!
    for (const r of MAP_RAMPS) {
      this.scene.add(buildRampMesh(r, this.palette.balcony));
    }

    // Curved Mediterranean stone archways framing Mid-to-A and Mid-to-B passages
    for (const [ax, az] of [
      [-12, -5.5],
      [12, -6],
    ]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.55, 8, 18, Math.PI), this.palette.arch);
      arch.rotation.y = Math.PI / 2;
      arch.position.set(ax, 2.5, az);
      this.scene.add(arch);
    }

    // Mid wooden pergola shade beams overhead
    const beamMat = new THREE.MeshStandardMaterial({ color: "#784c26", roughness: 0.82 });
    for (let z = -3; z <= 10; z += 2.2) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(20, 0.24, 0.3), beamMat);
      beam.position.set(0, 5.85, z);
      beam.castShadow = true;
      this.scene.add(beam);
    }

    // Colorful Mediterranean market awnings in Mid Bazaar and Long A!
    const awningSpecs: [number, number, number, number, number, number, boolean][] = [
      [-9.2, 3.6, 4, 4.2, 5.5, 0.26, true],
      [9.2, 3.6, 8, 4.2, 5.5, -0.26, false],
      [14.8, 3.8, 12, 4.4, 6.0, -0.25, true],
      [-14.8, 3.8, -18, 4.4, 5.5, 0.25, false],
    ];
    for (const [x, y, z, w, d, tiltZ, warm] of awningSpecs) {
      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        warm ? this.palette.awningWarm : this.palette.awningBlue,
      );
      cloth.rotation.x = -Math.PI / 2;
      cloth.rotation.y = tiltZ;
      cloth.position.set(x, y, z);
      cloth.castShadow = true;
      this.scene.add(cloth);
    }

    // Overhead café / tactical string lights across Mid Courtyard
    const bulbMat = new THREE.MeshBasicMaterial({ color: "#fef08a" });
    const cableMat = new THREE.LineBasicMaterial({ color: "#334155" });
    for (const z of [-16, -2, 12]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const x = -11 + t * 22;
        const sag = Math.sin(t * Math.PI) * 0.9;
        pts.push(new THREE.Vector3(x, 6.1 - sag, z));
        if (i > 0 && i < 10 && i % 2 === 0) {
          const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), bulbMat);
          bulb.position.set(x, 5.95 - sag, z);
          this.scene.add(bulb);
        }
      }
      this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
    }

    // SITE A LANDMARK: Sunlit Sandstone Bell Tower / Spire (East skyline — easy visual anchor!)
    const tower = new THREE.Group();
    tower.position.set(34.5, 0, -28);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(5.5, 19, 5.5), this.palette.sandstone);
    shaft.position.y = 9.5;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: "#d97706", roughness: 0.45, metalness: 0.3 }),
    );
    dome.position.y = 19;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.35, 3.2, 8), new THREE.MeshStandardMaterial({ color: "#facc15", metalness: 0.7 }));
    spire.position.y = 22.8;
    tower.add(shaft, dome, spire);
    this.scene.add(tower);

    // SITE B LANDMARK: Tactical Radar Mast & Rotating Dish (West skyline!)
    const mast = new THREE.Group();
    mast.position.set(-34.5, 0, -28);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.3, 15, 8), new THREE.MeshStandardMaterial({ color: "#475569", metalness: 0.5 }));
    base.position.y = 7.5;
    const dishGrp = new THREE.Group();
    dishGrp.position.y = 15.6;
    const dish = new THREE.Mesh(
      new THREE.ConeGeometry(2.8, 1.4, 14, 1, true),
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.4, roughness: 0.4, side: THREE.DoubleSide }),
    );
    dish.rotation.x = Math.PI / 2.6;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), new THREE.MeshBasicMaterial({ color: "#38bdf8" }));
    beacon.position.y = 1.6;
    dishGrp.add(dish, beacon);
    mast.add(base, dishGrp);
    this.scene.add(mast);
    this.radarDish = dishGrp;

    // Courtyard Mediterranean potted cypress trees
    const potMat = new THREE.MeshStandardMaterial({ color: "#b4532a", roughness: 0.85 });
    const leafMat = new THREE.MeshStandardMaterial({ color: "#3d6b3d", roughness: 0.9 });
    for (const [px, pz] of [
      [-9.8, -26],
      [9.8, -26],
      [-9.8, 26],
      [9.8, 26],
      [33, -8],
      [-33, -8],
    ]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.5, 0.85, 10), potMat);
      pot.position.set(px, 0.42, pz);
      const tree = new THREE.Mesh(new THREE.ConeGeometry(0.75, 3.6, 10), leafMat);
      tree.position.set(px, 2.5, pz);
      tree.castShadow = true;
      this.scene.add(pot, tree);
    }

    // Distant Mediterranean skyline buildings outside perimeter
    const skylineMat = new THREE.MeshStandardMaterial({ color: "#d5bc96", roughness: 0.92 });
    for (const [tx, th, tz, tw, td] of [
      [-52, 22, -46, 14, 12],
      [52, 25, -48, 14, 14],
      [54, 17, 18, 12, 16],
      [-54, 19, 26, 14, 14],
      [0, 16, -54, 24, 12],
      [0, 15, 54, 22, 12],
    ]) {
      const bldg = new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), skylineMat);
      bldg.position.set(tx, th / 2, tz);
      this.scene.add(bldg);
    }

    // Glowing Bombsite A & B floor boundary rings
    for (const [key, site] of Object.entries(BOMB_SITES) as ["A" | "B", { x: number; z: number; radius: number }][]) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(site.radius - 0.25, site.radius, 36),
        new THREE.MeshBasicMaterial({
          color: key === "A" ? "#f97316" : "#38bdf8",
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(site.x, 0.03, site.z);
      this.scene.add(ring);
    }
  }

  private setViewmodelWeapon(weapon: WeaponId) {
    this.viewmodelWeapon = weapon;
    for (const child of [...this.viewmodelRoot.children]) {
      if (child !== this.viewmodelMuzzle && child !== this.viewmodelLight) {
        this.viewmodelRoot.remove(child);
      }
    }
    if (weapon === "carbine" && fpCarbineTemplate) {
      this.viewmodelHasGlb = true;
      const clone = fpCarbineTemplate.clone(true);
      clone.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const m = (o.material as THREE.MeshStandardMaterial).clone();
          if (m.name.startsWith("FpSleeve")) m.color.set("#1e3454");
          else if (m.name.startsWith("FpBody")) m.color.set("#232830");
          else if (m.name.startsWith("FpSteel")) m.color.set("#3a424d");
          else if (m.name.startsWith("FpGlove")) m.color.set("#16191f");
          o.material = m;
        }
      });
      this.viewmodelRoot.add(clone);
    } else if (weapon === "rifle" && fpAk47Template) {
      this.viewmodelHasGlb = true;
      const clone = fpAk47Template.clone(true);
      clone.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const m = (o.material as THREE.MeshStandardMaterial).clone();
          if (m.name.startsWith("FpSleeve")) m.color.set("#1e3454");
          else if (m.name.startsWith("FpGlove")) m.color.set("#16191f");
          o.material = m;
        }
      });
      this.viewmodelRoot.add(clone);
    } else {
      this.viewmodelHasGlb = false;
      this.viewmodelRoot.add(buildWeaponMesh(weapon, true));
    }
    this.viewmodelMuzzle.position.set(0, 0.03, weapon === "sniper" ? -0.9 : weapon === "deagle" ? -0.3 : -0.74);
    this.viewmodelLight.position.copy(this.viewmodelMuzzle.position);
  }

  applyAtmosphere(atmo: AtmosphereId, immediate = false) {
    this.currentAtmosphere = atmo;
    this.targetAtmo = ATMO_CONFIGS[atmo];
    const isNeon = atmo === "cyber_neon";
    this.groundMesh.material = isNeon ? this.palette.neonGround : this.palette.ground;
    for (const { mesh, defaultMat } of this.wallMeshes) {
      mesh.material = isNeon ? this.palette.neonWall : defaultMat;
    }
    (this.skyDome.material as THREE.MeshBasicMaterial).map = this.palette.skies[atmo];
    (this.skyDome.material as THREE.MeshBasicMaterial).needsUpdate = true;

    if (immediate) {
      const fog = this.scene.fog as THREE.FogExp2;
      fog.color.copy(this.targetAtmo.fogColor);
      fog.density = this.targetAtmo.fogDensity;
      this.sunLight.color.copy(this.targetAtmo.sunColor);
      this.sunLight.intensity = this.targetAtmo.sunIntensity;
      this.sunLight.position.copy(this.targetAtmo.sunPos);
      this.hemiLight.color.copy(this.targetAtmo.hemiSky);
      this.hemiLight.groundColor.copy(this.targetAtmo.hemiGround);
      this.hemiLight.intensity = this.targetAtmo.hemiIntensity;
      for (const l of this.nightLights) l.intensity = this.targetAtmo.nightLightIntensity;
    }
  }

  private lerpAtmosphere(dt: number) {
    const t = Math.min(1, dt * 3.5);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.lerp(this.targetAtmo.fogColor, t);
    fog.density += (this.targetAtmo.fogDensity - fog.density) * t;
    this.sunLight.color.lerp(this.targetAtmo.sunColor, t);
    this.sunLight.intensity += (this.targetAtmo.sunIntensity - this.sunLight.intensity) * t;
    this.sunLight.position.lerp(this.targetAtmo.sunPos, t);
    this.hemiLight.color.lerp(this.targetAtmo.hemiSky, t);
    this.hemiLight.groundColor.lerp(this.targetAtmo.hemiGround, t);
    this.hemiLight.intensity += (this.targetAtmo.hemiIntensity - this.hemiLight.intensity) * t;
    for (const l of this.nightLights) {
      l.intensity += (this.targetAtmo.nightLightIntensity - l.intensity) * t;
    }
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Compute exact 3D world hit point under the player's crosshair against REAL map boxes & roofs! */
  getCrosshairAimPoint(): Vec3 | null {
    const origin = this.camera.position;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const hit = raycastMapHit(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z },
      32,
      dynamicObjectBoxes(this.lastObjects),
    );
    return {
      x: Number(Math.max(-33, Math.min(33, hit.point.x)).toFixed(2)),
      y: Number(Math.max(0, Math.min(10, hit.point.y)).toFixed(2)),
      z: Number(Math.max(-33, Math.min(33, hit.point.z)).toFixed(2)),
    };
  }

  private syncDynamicObjects(objects: DynamicMapObject[], snapNow: number, nowSec: number) {
    const alive = new Set<string>();
    for (const obj of objects) {
      alive.add(obj.id);
      let entry = this.objectMeshes.get(obj.id);
      if (!entry) {
        const group = this.createObjectMesh(obj);
        const wireGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(obj.w + 0.15, obj.h + 0.15, obj.d + 0.15));
        const wire = new THREE.LineSegments(
          wireGeo,
          new THREE.LineBasicMaterial({ color: "#22d3ee", transparent: true, opacity: 0.9 }),
        );
        wire.position.y = obj.h / 2;
        group.add(wire);
        this.scene.add(group);
        entry = { group, wire, spawnedAt: snapNow };
        this.objectMeshes.set(obj.id, entry);
      }

      // Theatrical holographic materialization animation over 0.6s!
      const age = Math.max(0, snapNow - obj.spawnedAt);
      const matProgress = Math.min(1, age / 0.6);
      const ease = 1 - (1 - matProgress) ** 3;
      entry.group.position.set(obj.x, obj.y, obj.z);
      entry.group.scale.set(1, Math.max(0.05, ease), 1);
      entry.wire.visible = matProgress < 0.98;
      (entry.wire.material as THREE.LineBasicMaterial).opacity = Math.max(0, 1 - matProgress);

      if (obj.kind === "jump_pad") {
        const ring = entry.group.getObjectByName("pulse");
        if (ring) {
          const p = (nowSec * 1.8) % 1;
          ring.position.y = 0.15 + p * 1.4;
          ring.scale.setScalar(0.8 + p * 0.45);
        }
      } else if (obj.kind === "heal_zone") {
        const cross = entry.group.getObjectByName("cross");
        if (cross) cross.rotation.y = nowSec * 1.6;
      } else if (obj.kind === "turret") {
        const head = entry.group.getObjectByName("head");
        if (head) head.rotation.y = Math.sin(nowSec * 1.5) * 1.25;
      }
    }

    for (const [id, entry] of this.objectMeshes) {
      if (!alive.has(id)) {
        this.scene.remove(entry.group);
        this.objectMeshes.delete(id);
      }
    }
  }

  private createObjectMesh(obj: DynamicMapObject): THREE.Group {
    if (obj.kind === "ramp" || obj.kind === "stairs") {
      const mat = obj.color
        ? new THREE.MeshStandardMaterial({ color: obj.color, roughness: 0.65 })
        : this.palette.balcony;
      return buildRampMesh(
        { id: obj.id, x: 0, y: 0, z: 0, w: obj.w, h: obj.h, d: obj.d, rotY: obj.rotY, stepped: obj.kind === "stairs" },
        mat,
      );
    }

    const g = new THREE.Group();
    g.rotation.y = obj.rotY;

    if (obj.kind === "platform") {
      const mat = obj.color
        ? new THREE.MeshStandardMaterial({ color: obj.color, roughness: 0.6 })
        : this.palette.balcony;
      const m = new THREE.Mesh(new THREE.BoxGeometry(obj.w, obj.h, obj.d), mat);
      m.position.y = obj.h / 2;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    } else if (obj.kind === "crate") {
      const m = new THREE.Mesh(new THREE.BoxGeometry(obj.w, obj.h, obj.d), this.palette.crate);
      m.position.y = obj.h / 2;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    } else if (obj.kind === "wall") {
      const mat = obj.color
        ? new THREE.MeshStandardMaterial({ color: obj.color, roughness: 0.72 })
        : this.palette.concrete;
      const m = new THREE.Mesh(new THREE.BoxGeometry(obj.w, obj.h, obj.d), mat);
      m.position.y = obj.h / 2;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    } else if (obj.kind === "jump_pad") {
      const r = obj.w * 0.5;
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r * 1.1, 0.22, 8),
        new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.65, roughness: 0.3 }),
      );
      base.position.y = 0.11;
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.76, r * 0.76, 0.24, 8),
        new THREE.MeshBasicMaterial({ color: obj.color || "#22d3ee" }),
      );
      core.position.y = 0.12;
      const pulse = new THREE.Mesh(
        new THREE.TorusGeometry(r * 0.72, 0.06, 8, 24),
        new THREE.MeshBasicMaterial({ color: "#67e8f9", transparent: true, opacity: 0.85 }),
      );
      pulse.name = "pulse";
      pulse.rotation.x = Math.PI / 2;
      g.add(base, core, pulse);
    } else if (obj.kind === "heal_zone") {
      const r = obj.w * 0.5;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.35, r, 32),
        new THREE.MeshBasicMaterial({ color: "#22c55e", side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      const cross = new THREE.Group();
      cross.name = "cross";
      cross.position.y = 1.25;
      const mat = new THREE.MeshBasicMaterial({ color: "#4ade80" });
      cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 0.22), mat));
      cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, 0.22), mat));
      g.add(ring, cross);
    } else if (obj.kind === "turret") {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.62, 0.9, 8),
        new THREE.MeshStandardMaterial({ color: "#334155", metalness: 0.65, roughness: 0.3 }),
      );
      base.position.y = 0.45;
      const head = new THREE.Group();
      head.name = "head";
      head.position.y = 1.15;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.36, 0.62),
        new THREE.MeshStandardMaterial({ color: obj.team === "raiders" ? "#c2410c" : "#0284c7", metalness: 0.45, roughness: 0.38 }),
      );
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.72, 10),
        new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.75 }),
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0, -0.5);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: "#22d3ee" }));
      eye.position.set(0, 0.12, -0.25);
      head.add(box, barrel, eye);
      g.add(base, head);
    } else if (obj.kind === "explosive_barrel") {
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.46, 1.32, 14),
        new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.45, metalness: 0.35 }),
      );
      drum.position.y = 0.66;
      drum.castShadow = true;
      const stripe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.475, 0.475, 0.24, 14),
        new THREE.MeshBasicMaterial({ color: "#facc15" }),
      );
      stripe.position.y = 0.75;
      g.add(drum, stripe);
    }
    return g;
  }

  /** Leave persistent scorch/chip bullet decals + spark/dust bursts on walls and ground! */
  private spawnImpactEvidence(pos: THREE.Vector3, surface: "wall" | "ground" | "player" | "object", nowSec: number) {
    if (surface === "wall" || surface === "ground") {
      const decal = new THREE.Mesh(
        new THREE.CircleGeometry(0.09, 8),
        new THREE.MeshBasicMaterial({ color: "#1c1917", transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
      );
      decal.position.copy(pos);
      if (surface === "ground") {
        decal.rotation.x = -Math.PI / 2;
        decal.position.y = 0.03;
      } else {
        decal.lookAt(this.camera.position);
      }
      this.scene.add(decal);
      this.decals.push(decal);
      if (this.decals.length > 60) {
        const old = this.decals.shift()!;
        this.scene.remove(old);
        old.geometry.dispose();
        (old.material as THREE.Material).dispose();
      }
    }

    // Impact spark / sandstone dust burst
    const count = surface === "player" ? 8 : 10;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;
      velocities[i * 3] = (Math.random() - 0.5) * 4.5;
      velocities[i * 3 + 1] = 1.2 + Math.random() * 3.5;
      velocities[i * 3 + 2] = (Math.random() - 0.5) * 4.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const color = surface === "player" ? "#fca5a5" : surface === "object" ? "#fde047" : "#e7d3b0";
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color, size: 0.16, transparent: true, opacity: 0.95 }),
    );
    this.scene.add(points);
    this.sparks.push({ points, velocities, born: nowSec, life: 0.35 });
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, style: TracerStyle, team: string, nowSec: number) {
    const dist = from.distanceTo(to);
    if (dist < 0.2) return;
    const thickness = style === "plasma" ? 0.068 : style === "neon_laser" ? 0.042 : 0.022;
    const geo = new THREE.CylinderGeometry(thickness, thickness, dist, 6);
    geo.rotateX(Math.PI / 2);
    let color = team === "wardens" ? "#bae6fd" : "#fed7aa";
    if (style === "neon_laser") color = team === "wardens" ? "#22d3ee" : "#f43f5e";
    else if (style === "plasma") color = "#c084fc";
    else if (style === "rainbow") color = `hsl(${Math.floor((nowSec * 360) % 360)}, 95%, 62%)`;

    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);
    this.tracers.push({ mesh, born: nowSec, life: style === "classic" ? 0.09 : 0.22 });
  }

  /** Multi-stage fiery explosion with billowing puffs, embers, and dynamic flash light! */
  private spawnExplosion(x: number, y: number, z: number, radius: number, kind: string, nowSec: number) {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const coreColor =
      kind === "flash" ? "#ffffff" : kind === "impulse" ? "#22d3ee" : kind === "smoke" ? "#cbd5e1" : "#fff7ed";
    const outerColor =
      kind === "flash" ? "#e0f2fe" : kind === "impulse" ? "#06b6d4" : kind === "smoke" ? "#94a3b8" : "#f97316";

    // Layered multi-puff fireball / shockwave
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.65, 12, 12),
      new THREE.MeshBasicMaterial({ color: coreColor, transparent: true, opacity: 0.92 }),
    );
    group.add(core);
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI * 2) / 6;
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.55 + (i % 2) * 0.2, 10, 10),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? outerColor : "#475569", transparent: true, opacity: 0.78 }),
      );
      puff.position.set(Math.cos(ang) * 0.55, 0.2 + (i % 3) * 0.35, Math.sin(ang) * 0.55);
      group.add(puff);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 1.0, 28),
      new THREE.MeshBasicMaterial({ color: "#fef08a", side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    const light = new THREE.PointLight(outerColor, kind === "smoke" ? 0 : 18, radius * 2.4);
    light.position.set(x, y + 0.8, z);
    this.scene.add(group, light);
    this.explosions.push({ group, light, born: nowSec, life: kind === "smoke" ? 0.75 : 0.58, radius, kind });
  }

  private lastFrameSec = 0;

  render(
    snap: Snapshot | null,
    options?: {
      localYaw?: number;
      localPitch?: number;
      cameraMode?: CameraMode;
      nowMs?: number;
      spectatePlayerId?: string | null;
    },
  ) {
    const nowSec = (options?.nowMs ?? performance.now()) / 1000;
    const dt = this.lastFrameSec ? Math.min(0.1, Math.max(0.005, nowSec - this.lastFrameSec)) : 0.016;
    this.lastFrameSec = nowSec;

    this.lerpAtmosphere(dt);
    if (this.radarDish) this.radarDish.rotation.y = nowSec * 0.7;

    if (!snap) {
      const ang = nowSec * 0.14;
      this.camera.position.set(Math.cos(ang) * 28, 16, Math.sin(ang) * 28);
      this.camera.lookAt(0, 2, 0);
      this.viewmodelRoot.visible = false;
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.lastObjects = snap.objects;

    if (snap.mods.atmosphere !== this.currentAtmosphere) {
      this.applyAtmosphere(snap.mods.atmosphere);
    }

    const selfPlayer = snap.players.find((p) => p.id === snap.youId) ?? snap.players[0] ?? null;
    const spectateTarget =
      options?.spectatePlayerId && selfPlayer && !selfPlayer.alive
        ? snap.players.find((p) => p.id === options.spectatePlayerId && p.alive) ?? null
        : null;
    const viewer = spectateTarget ?? selfPlayer;
    const camMode = options?.cameraMode ?? snap.cameraMode ?? "first_person";

    // Update soldiers with smooth 60fps interpolation, crouch, hit flash & death fall!
    const activeIds = new Set<string>();
    for (const p of snap.players) {
      activeIds.add(p.id);
      let rig = this.soldiers.get(p.id);
      const expectedTmpl = p.team === "wardens" ? operatorCtTemplate : operatorTTemplate;
      if (!rig || rig.team !== p.team || rig.weapon !== p.weapon || (!rig.hasGlb && expectedTmpl)) {
        if (rig) this.scene.remove(rig.root);
        rig = buildSoldierRig(p);
        this.scene.add(rig.root);
        this.soldiers.set(p.id, rig);
      }

      const hideSelf = camMode === "first_person" && viewer && p.id === viewer.id;
      const showCorpse = !p.alive && p.deathTime < 2.2;
      rig.root.visible = (p.alive || showCorpse) && !hideSelf;
      if (!rig.root.visible) continue;

      // Smooth interpolation for remote players
      const targetPos = new THREE.Vector3(p.x, p.y, p.z);
      if (rig.interpPos.distanceTo(targetPos) > 6) rig.interpPos.copy(targetPos);
      else rig.interpPos.lerp(targetPos, Math.min(1, dt * 16));
      rig.root.position.copy(rig.interpPos);

      let dyaw = p.yaw - rig.interpYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      rig.interpYaw += dyaw * Math.min(1, dt * 16);
      rig.root.rotation.y = rig.interpYaw;

      // Scale (tiny/giant live mod!) + crouch + falling death animation
      rig.root.scale.setScalar(p.scale || 1);
      rig.body.position.y = p.crouching ? -0.32 : 0;
      rig.body.rotation.x = p.alive ? 0 : Math.min(Math.PI / 2, p.deathTime * 4.2);

      // Hit-flash emissive pulse
      for (const hm of rig.hitMats) {
        hm.emissive.set(p.hitFlash > 0.1 ? "#ffffff" : "#000000");
        hm.emissiveIntensity = p.hitFlash * 0.65;
      }

      // Articulated bent-knee Counter-Strike stride & crouch animation!
      const speed = Math.hypot(p.vx, p.vz);
      const stride = p.alive && speed > 0.4 ? Math.sin(nowSec * 12 + p.x) * Math.min(0.62, speed * 0.08) : 0;
      const crouchHip = p.crouching ? -0.52 : 0;
      const crouchKnee = p.crouching ? 0.92 : 0;
      rig.leftLeg.rotation.x = stride + crouchHip;
      rig.rightLeg.rotation.x = -stride + crouchHip;
      if (rig.leftKnee) rig.leftKnee.rotation.x = crouchKnee + Math.max(0, -stride * 1.15);
      if (rig.rightKnee) rig.rightKnee.rotation.x = crouchKnee + Math.max(0, stride * 1.15);

      rig.head.scale.setScalar(snap.mods.bigHeadMode ? 2.15 : 1.0);
      rig.muzzle.visible = p.alive && p.muzzleFlash > 0.25;

      // Nameplates: teammates stay visible (depthTest=false), enemies respect walls & smoke; clamp scale at close range!
      const isAlly = selfPlayer ? p.team === selfPlayer.team : false;
      rig.label.visible = p.alive && (isAlly || p.spotted);
      const camDist = rig.root.position.distanceTo(this.camera.position);
      const labelScale = Math.min(1.05, Math.max(0.45, camDist * 0.12));
      rig.label.scale.set(labelScale, labelScale * 0.21, 1);
      const spriteMat = rig.label.material as THREE.SpriteMaterial;
      spriteMat.depthTest = !isAlly;
      if (rig.labelHp !== p.hp || rig.labelText !== p.name) {
        rig.labelHp = p.hp;
        rig.labelText = p.name;
        spriteMat.map?.dispose();
        spriteMat.map = makeNameplateTexture(p.name, p.team, rig.isAi, p.hp);
        spriteMat.needsUpdate = true;
      }
    }

    for (const [id, rig] of this.soldiers) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        this.soldiers.delete(id);
      }
    }

    this.syncDynamicObjects(snap.objects, snap.now, nowSec);

    // Grenades + layered billowing 7-puff volumetric smoke clouds!
    const activeGrenades = new Set<string>();
    for (const g of snap.grenades) {
      activeGrenades.add(g.id);
      let mesh = this.grenadeMeshes.get(g.id);
      if (!mesh) {
        mesh = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 10, 10),
          new THREE.MeshStandardMaterial({
            color: g.kind === "cluster" ? "#ef4444" : g.kind === "impulse" ? "#22d3ee" : g.kind === "smoke" ? "#94a3b8" : "#4d7c0f",
            roughness: 0.4,
          }),
        );
        body.name = "body";
        const smokeGroup = new THREE.Group();
        smokeGroup.name = "smoke";
        const smokeMat = new THREE.MeshStandardMaterial({
          color: "#cbd5e1",
          transparent: true,
          opacity: 0.72,
          roughness: 1,
        });
        const puffOffsets: [number, number, number, number][] = [
          [0, 1.4, 0, 2.8],
          [2.0, 1.1, 0.8, 2.3],
          [-2.0, 1.2, -0.7, 2.4],
          [0.7, 1.3, -2.0, 2.2],
          [-0.8, 1.1, 2.0, 2.3],
          [0.4, 2.7, 0.3, 2.1],
          [-0.6, 2.4, -0.5, 2.0],
        ];
        for (const [px, py, pz, pr] of puffOffsets) {
          const pf = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), smokeMat);
          pf.position.set(px, py, pz);
          smokeGroup.add(pf);
        }
        smokeGroup.visible = false;
        mesh.add(body, smokeGroup);
        this.scene.add(mesh);
        this.grenadeMeshes.set(g.id, mesh);
      }
      mesh.position.set(g.x, g.y, g.z);
      const body = mesh.getObjectByName("body")!;
      const smoke = mesh.getObjectByName("smoke")!;
      body.visible = !g.detonated;
      smoke.visible = g.detonated && g.smokeLeft > 0;
      if (smoke.visible) {
        const fade = Math.min(1, g.smokeLeft / 1.8);
        smoke.rotation.y = nowSec * 0.18;
        smoke.scale.setScalar(0.85 + 0.18 * fade);
      }
    }
    for (const [id, m] of this.grenadeMeshes) {
      if (!activeGrenades.has(id)) {
        this.scene.remove(m);
        this.grenadeMeshes.delete(id);
      }
    }

    // Flying 3D Rockets!
    const activeRockets = new Set<string>();
    for (const rk of snap.rockets) {
      activeRockets.add(rk.id);
      let m = this.rocketMeshes.get(rk.id);
      if (!m) {
        m = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 0.62, 10),
          new THREE.MeshStandardMaterial({ color: "#fb923c", emissive: "#ea580c", emissiveIntensity: 0.6 }),
        );
        body.rotation.x = Math.PI / 2;
        const plume = new THREE.Mesh(
          new THREE.ConeGeometry(0.16, 0.55, 8),
          new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0.88 }),
        );
        plume.rotation.x = Math.PI / 2;
        plume.position.z = 0.52;
        const glow = new THREE.PointLight("#fb923c", 8, 9);
        m.add(body, plume, glow);
        this.scene.add(m);
        this.rocketMeshes.set(rk.id, m);
      }
      m.position.set(rk.x, rk.y, rk.z);
      m.lookAt(rk.x + rk.vx, rk.y + rk.vy, rk.z + rk.vz);
    }
    for (const [id, m] of this.rocketMeshes) {
      if (!activeRockets.has(id)) {
        this.scene.remove(m);
        this.rocketMeshes.delete(id);
      }
    }

    // 3D Squad Pings
    const activePings = new Set<number>();
    for (const ping of snap.pings) {
      activePings.add(ping.id);
      let grp = this.pingMeshes.get(ping.id);
      if (!grp) {
        grp = new THREE.Group();
        const color = ping.team === "wardens" ? "#22d3ee" : "#fb923c";
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.1, 0.22, 10, 8),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.34 }),
        );
        beam.position.y = 5;
        const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshBasicMaterial({ color }));
        diamond.name = "diamond";
        diamond.position.y = 2.6;
        grp.add(beam, diamond);
        this.scene.add(grp);
        this.pingMeshes.set(ping.id, grp);
      }
      grp.position.set(ping.x, ping.y, ping.z);
      const d = grp.getObjectByName("diamond");
      if (d) {
        d.rotation.y = nowSec * 3.5;
        d.position.y = 2.5 + Math.sin(nowSec * 5) * 0.35;
      }
    }
    for (const [id, grp] of this.pingMeshes) {
      if (!activePings.has(id)) {
        this.scene.remove(grp);
        this.pingMeshes.delete(id);
      }
    }

    // Bomb C4
    if (snap.bomb && (snap.bomb.status === "planted" || !snap.bomb.carrierId)) {
      this.bombMesh.visible = true;
      this.bombMesh.position.set(snap.bomb.x, snap.bomb.y + 0.1, snap.bomb.z);
      this.bombLed.visible = snap.bomb.status === "planted" ? Math.floor(nowSec * (snap.bomb.timer < 10 ? 8 : 3)) % 2 === 0 : true;
    } else {
      this.bombMesh.visible = false;
    }

    // Shots: tracers + bullet impact decals + sparks!
    for (const shot of snap.shots) {
      if (this.seenShots.has(shot.id)) continue;
      this.seenShots.add(shot.id);
      const from = new THREE.Vector3(shot.from.x, shot.from.y, shot.from.z);
      const to = new THREE.Vector3(shot.to.x, shot.to.y, shot.to.z);
      this.spawnTracer(from, to, shot.tracer, shot.team, nowSec);
      if (shot.hitSurface) this.spawnImpactEvidence(to, shot.hitSurface, nowSec);
      if (viewer && shot.shooterId === viewer.id && shot.id > this.lastShotTick) {
        this.lastShotTick = shot.id;
        this.recoilKick = Math.min(0.15, this.recoilKick + 0.075);
        if (shot.weapon === "laser_blade") this.meleeSwing = 1.0;
      }
    }
    if (this.seenShots.size > 240) this.seenShots.clear();

    for (const exp of snap.explosions) {
      if (this.seenExplosions.has(exp.id)) continue;
      this.seenExplosions.add(exp.id);
      this.spawnExplosion(exp.x, exp.y, exp.z, exp.radius, exp.kind, nowSec);
    }
    if (this.seenExplosions.size > 80) this.seenExplosions.clear();

    // Update tracers, sparks, explosions
    this.tracers = this.tracers.filter((t) => {
      const age = nowSec - t.born;
      if (age >= t.life) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        return false;
      }
      (t.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - age / t.life;
      return true;
    });

    this.sparks = this.sparks.filter((s) => {
      const age = nowSec - s.born;
      if (age >= s.life) {
        this.scene.remove(s.points);
        s.points.geometry.dispose();
        (s.points.material as THREE.Material).dispose();
        return false;
      }
      const attr = s.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        s.velocities[i * 3 + 1] -= 9.8 * dt;
        attr.setXYZ(
          i,
          attr.getX(i) + s.velocities[i * 3] * dt,
          Math.max(0.05, attr.getY(i) + s.velocities[i * 3 + 1] * dt),
          attr.getZ(i) + s.velocities[i * 3 + 2] * dt,
        );
      }
      attr.needsUpdate = true;
      (s.points.material as THREE.PointsMaterial).opacity = 1 - age / s.life;
      return true;
    });

    this.explosions = this.explosions.filter((e) => {
      const age = nowSec - e.born;
      if (age >= e.life) {
        this.scene.remove(e.group, e.light);
        return false;
      }
      const p = age / e.life;
      e.group.scale.setScalar(0.5 + p * (e.radius * 0.42));
      e.light.intensity = Math.max(0, (1 - p) * 18);
      for (const ch of e.group.children) {
        const m = (ch as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = Math.max(0, (1 - p) * 0.85);
      }
      return true;
    });

    this.dustPoints.rotation.y = nowSec * 0.015;

    // Camera positioning (supports local predicted movement + teammate spectating!)
    if (viewer) {
      const vScale = viewer.scale || 1;
      if (camMode === "tactical_drone") {
        this.viewmodelRoot.visible = false;
        this.camera.fov = 68;
        this.camera.updateProjectionMatrix();
        this.camera.position.set(viewer.x, viewer.y + 22, viewer.z + 15);
        this.camera.lookAt(viewer.x, viewer.y + 1, viewer.z);
      } else {
        const isLocalLive = selfPlayer && viewer.id === selfPlayer.id && viewer.alive;
        const yaw = isLocalLive && options?.localYaw !== undefined ? options.localYaw : viewer.yaw;
        const pitch = isLocalLive && options?.localPitch !== undefined ? options.localPitch : viewer.pitch;
        const eyeH = (viewer.crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT) * vScale;

        if (viewer.alive) {
          this.camera.position.set(viewer.x, viewer.y + eyeH, viewer.z);
          this.camera.rotation.set(pitch, yaw, 0, "YXZ");
        } else {
          this.camera.position.set(viewer.x + 2.4, viewer.y + 4.2, viewer.z + 2.4);
          this.camera.lookAt(viewer.x, viewer.y + 0.5, viewer.z);
        }

        const targetFov = viewer.scoped ? 28 : 76;
        if (Math.abs(this.camera.fov - targetFov) > 0.5) {
          this.camera.fov += (targetFov - this.camera.fov) * 0.35;
          this.camera.updateProjectionMatrix();
        }

        this.viewmodelRoot.visible = viewer.alive && !viewer.scoped;
        if (
          viewer.weapon !== this.viewmodelWeapon ||
          (viewer.weapon === "carbine" && !this.viewmodelHasGlb && fpCarbineTemplate) ||
          (viewer.weapon === "rifle" && !this.viewmodelHasGlb && fpAk47Template)
        ) {
          this.setViewmodelWeapon(viewer.weapon);
        }
        const speed = Math.hypot(viewer.vx, viewer.vz);
        const bobX = speed > 0.4 ? Math.cos(nowSec * 9.5) * 0.012 : 0;
        const bobY = speed > 0.4 ? Math.abs(Math.sin(nowSec * 9.5)) * 0.014 : 0;
        const reloadDip = viewer.reloading > 0 ? Math.sin(Math.min(1, viewer.reloading) * Math.PI) * -0.26 : 0;
        const reloadRoll = viewer.reloading > 0 ? Math.sin(Math.min(1, viewer.reloading) * Math.PI) * 0.45 : 0;
        this.recoilKick *= 0.78;
        this.meleeSwing = Math.max(0, this.meleeSwing - dt * 4.5);

        this.viewmodelRoot.position.set(
          0.24 + bobX - this.meleeSwing * 0.22,
          -0.22 - bobY + reloadDip,
          -0.44 + this.recoilKick - this.meleeSwing * 0.16,
        );
        this.viewmodelRoot.rotation.set(this.recoilKick * 1.4 - this.meleeSwing * 0.7, this.meleeSwing * 0.65, reloadRoll);
        this.viewmodelMuzzle.visible = viewer.muzzleFlash > 0.3 && viewer.weapon !== "laser_blade";
        this.viewmodelLight.intensity = viewer.muzzleFlash > 0.3 ? 3.8 : 0;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
