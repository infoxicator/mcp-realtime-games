import * as THREE from "three";
import { BOMB_SITES, CROUCH_EYE_HEIGHT, EYE_HEIGHT, MAP_BOXES, MAP_SIZE } from "../shared/map";
import {
  AI_PLAYER_ID,
  type AtmosphereId,
  type CameraMode,
  type DynamicMapObject,
  type PlayerSnapshot,
  type Snapshot,
  type TracerStyle,
  type WeaponId,
} from "../shared/protocol";
import { createMaterialPalette, type MaterialPalette } from "./textures";

interface SoldierRig {
  root: THREE.Group;
  head: THREE.Group;
  torso: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  weaponGroup: THREE.Group;
  muzzle: THREE.Mesh;
  label: THREE.Sprite;
  labelText: string;
  labelHp: number;
  team: string;
  isAi: boolean;
}

interface TracerVisual {
  mesh: THREE.Mesh;
  born: number;
  life: number;
}

interface ExplosionVisual {
  group: THREE.Group;
  born: number;
  life: number;
  radius: number;
  kind: string;
}

function makeNameplateTexture(name: string, team: string, isAi: boolean, hp: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "rgba(8, 12, 22, 0.78)";
  ctx.beginPath();
  ctx.roundRect(8, 6, 240, 52, 10);
  ctx.fill();
  ctx.strokeStyle = isAi ? "#22d3ee" : team === "wardens" ? "#38bdf8" : "#fb923c";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = isAi ? "#67e8f9" : "#f8fafc";
  ctx.font = "800 22px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(name.slice(0, 16), 128, 30);

  // HP bar
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(26, 40, 204, 10);
  ctx.fillStyle = hp > 50 ? "#4ade80" : hp > 25 ? "#facc15" : "#f87171";
  ctx.fillRect(26, 40, Math.max(0, Math.min(1, hp / 100)) * 204, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildWeaponMesh(weapon: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: "#3b4657", metalness: 0.35, roughness: 0.42 });
  const steel = new THREE.MeshStandardMaterial({ color: "#64748b", metalness: 0.45, roughness: 0.35 });
  const wood = new THREE.MeshStandardMaterial({ color: "#a45d2a", roughness: 0.65 });
  const glove = new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.85 });
  const sleeve = new THREE.MeshStandardMaterial({ color: "#274166", roughness: 0.8 });
  const accent = new THREE.MeshStandardMaterial({
    color: weapon === "sniper" ? "#38bdf8" : weapon === "deagle" ? "#e2e8f0" : "#22d3ee",
    emissive: weapon === "deagle" ? "#000000" : "#0891b2",
    emissiveIntensity: 0.45,
    metalness: 0.3,
    roughness: 0.3,
  });

  // Tactical gloved hands + forearm holding weapon
  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.08, 0.12), glove);
  rightHand.position.set(0.01, -0.09, 0.08);
  const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.28), sleeve);
  rightArm.position.set(0.04, -0.14, 0.25);
  rightArm.rotation.x = 0.25;
  g.add(rightHand, rightArm);

  if (weapon !== "deagle") {
    const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.11), glove);
    leftHand.position.set(-0.04, -0.05, -0.24);
    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.3), sleeve);
    leftArm.position.set(-0.14, -0.14, -0.08);
    leftArm.rotation.set(0.28, -0.45, 0.12);
    g.add(leftHand, leftArm);
  }

  if (weapon === "deagle") {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.074, 0.36), accent);
    slide.position.set(0, 0.04, -0.05);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.14, 0.08), darkMetal);
    grip.position.set(0, -0.05, 0.06);
    grip.rotation.x = 0.22;
    g.add(slide, grip);
  } else if (weapon === "sniper") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.105, 0.56), new THREE.MeshStandardMaterial({ color: "#3d6b52", roughness: 0.55 }));
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.68, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.52);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.028, 0.3, 12), darkMetal);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.115, -0.08);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 12), accent);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.115, 0.07);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.11), darkMetal);
    mag.position.set(0, -0.08, -0.08);
    g.add(body, barrel, scope, lens, mag);
  } else if (weapon === "shotgun") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.098, 0.44), darkMetal);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.54, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.36);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.074, 0.22), wood);
    pump.position.set(0, -0.01, -0.32);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.09, 0.25), wood);
    stock.position.set(0, -0.02, 0.28);
    g.add(body, barrel, pump, stock);
  } else if (weapon === "carbine") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.105, 0.44), darkMetal);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.068, 0.28), steel);
    rail.position.set(0, 0.015, -0.32);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.018, 0.34), accent);
    stripe.position.set(0, 0.035, -0.06);
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.24, 10), steel);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.02, -0.56);
    const holo = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.052, 0.085), darkMetal);
    holo.position.set(0, 0.082, -0.04);
    const dot = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.016, 0.01),
      new THREE.MeshBasicMaterial({ color: "#22d3ee" }),
    );
    dot.position.set(0, 0.086, -0.04);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.16, 0.075), steel);
    mag.position.set(0, -0.1, -0.1);
    mag.rotation.x = -0.15;
    g.add(body, rail, stripe, suppressor, holo, dot, mag);
  } else {
    // Classic AK-47 rifle
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.098, 0.44), darkMetal);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.08, 0.26), wood);
    handguard.position.set(0, 0.005, -0.3);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.36, 10), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.022, -0.52);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.1, 0.26), wood);
    stock.position.set(0, -0.025, 0.28);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.19, 0.082), steel);
    mag.position.set(0, -0.11, -0.12);
    mag.rotation.x = -0.28;
    g.add(body, handguard, barrel, stock, mag);
  }

  return g;
}

function buildSoldierRig(p: PlayerSnapshot): SoldierRig {
  const root = new THREE.Group();
  const isWarden = p.team === "wardens";
  const isAi = p.id === AI_PLAYER_ID;

  const uniformColor = isWarden ? "#1e3a5f" : "#5c4a38";
  const vestColor = isAi ? "#0f4c5c" : isWarden ? "#172554" : "#7c2d12";
  const accentColor = isAi ? "#22d3ee" : isWarden ? "#38bdf8" : "#f97316";
  const helmetColor = isWarden ? "#1e293b" : "#3f3226";

  const uniformMat = new THREE.MeshStandardMaterial({ color: uniformColor, roughness: 0.82 });
  const vestMat = new THREE.MeshStandardMaterial({ color: vestColor, roughness: 0.65, metalness: 0.15 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: isAi ? 0.8 : 0.25,
    roughness: 0.35,
  });
  const helmetMat = new THREE.MeshStandardMaterial({ color: helmetColor, roughness: 0.55, metalness: 0.2 });
  const skinMat = new THREE.MeshStandardMaterial({ color: "#d6a582", roughness: 0.78 });

  // Articulated legs
  const legGeo = new THREE.BoxGeometry(0.22, 0.74, 0.24);
  const leftLeg = new THREE.Mesh(legGeo, uniformMat);
  leftLeg.position.set(-0.14, 0.37, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(legGeo, uniformMat);
  rightLeg.position.set(0.14, 0.37, 0);
  rightLeg.castShadow = true;

  // Armored torso + shoulder pads
  const torso = new THREE.Group();
  torso.position.set(0, 1.04, 0);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.64, 0.3), vestMat);
  chest.castShadow = true;
  const pauldronL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.22, 0.28), accentMat);
  pauldronL.position.set(-0.32, 0.18, 0);
  const pauldronR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.22, 0.28), accentMat);
  pauldronR.position.set(0.32, 0.18, 0);
  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.16), helmetMat);
  backpack.position.set(0, 0.04, 0.21);
  torso.add(chest, pauldronL, pauldronR, backpack);

  // Head + ballistic helmet + glowing tactical visor
  const head = new THREE.Group();
  head.position.set(0, 1.54, 0);
  const cranium = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), skinMat);
  cranium.castShadow = true;
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.38), helmetMat);
  helmet.position.set(0, 0.09, 0);
  helmet.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.08), accentMat);
  visor.position.set(0, 0.03, -0.17);
  head.add(cranium, helmet, visor);

  if (isAi) {
    // Glowing cyan tactical comms ring above AGENT-1
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.025, 8, 24),
      new THREE.MeshBasicMaterial({ color: "#22d3ee" }),
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 0.27, 0);
    head.add(halo);
  }

  // Weapon held forward
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(0.26, 1.15, -0.25);
  const gun = buildWeaponMesh(p.weapon);
  gun.scale.setScalar(0.95);
  weaponGroup.add(gun);

  const muzzle = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 8),
    new THREE.MeshBasicMaterial({ color: "#fde047" }),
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
  label.position.set(0, 2.18, 0);
  label.scale.set(1.5, 0.38, 1);

  root.add(leftLeg, rightLeg, torso, head, weaponGroup, label);
  return {
    root,
    head,
    torso,
    leftLeg,
    rightLeg,
    weaponGroup,
    muzzle,
    label,
    labelText: p.name,
    labelHp: p.hp,
    team: p.team,
    isAi,
  };
}

export class SunfallRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private palette: MaterialPalette;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private nightLights: THREE.PointLight[] = [];
  private groundMesh: THREE.Mesh;
  private wallMeshes: { mesh: THREE.Mesh; defaultMat: THREE.Material }[] = [];
  private dustPoints: THREE.Points;

  private soldiers = new Map<string, SoldierRig>();
  private objectMeshes = new Map<string, THREE.Group>();
  private grenadeMeshes = new Map<string, THREE.Group>();
  private pingMeshes = new Map<number, THREE.Group>();
  private tracers: TracerVisual[] = [];
  private explosions: ExplosionVisual[] = [];
  private seenShots = new Set<number>();
  private seenExplosions = new Set<number>();

  private bombMesh: THREE.Group;
  private bombLed: THREE.Mesh;

  private viewmodelRoot = new THREE.Group();
  private viewmodelWeapon: WeaponId = "carbine";
  private viewmodelMuzzle: THREE.Mesh;
  private viewmodelLight: THREE.PointLight;
  private recoilKick = 0;

  private currentAtmosphere: AtmosphereId = "sunfall";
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
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(76, 16 / 9, 0.08, 220);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);

    this.palette = createMaterialPalette();

    // Lighting
    this.hemiLight = new THREE.HemisphereLight("#cbe8ff", "#c49d6c", 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight("#fff1d6", 2.2);
    this.sunLight.position.set(36, 56, 24);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 150;
    this.sunLight.shadow.camera.left = -45;
    this.sunLight.shadow.camera.right = 45;
    this.sunLight.shadow.camera.top = 45;
    this.sunLight.shadow.camera.bottom = -45;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    // Night-ops tactical site lamps
    for (const [x, y, z, color] of [
      [24, 6.5, -16, "#fb923c"],
      [-24, 6.5, -16, "#38bdf8"],
      [0, 6.5, 0, "#fde68a"],
      [0, 6.5, -28, "#60a5fa"],
      [0, 6.5, 28, "#f97316"],
    ] as [number, number, number, string][]) {
      const pt = new THREE.PointLight(color, 0, 32, 1.5);
      pt.position.set(x, y, z);
      this.scene.add(pt);
      this.nightLights.push(pt);
    }

    // Courtyard ground
    this.groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE + 2, MAP_SIZE + 2), this.palette.ground);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);

    // Build Sunfall static map geometry
    this.buildStaticMap();

    // Floating desert dust motes
    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * MAP_SIZE;
      dustPos[i * 3 + 1] = 0.4 + Math.random() * 8;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * MAP_SIZE;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: "#f6e3c2", size: 0.14, transparent: true, opacity: 0.45 }),
    );
    this.scene.add(this.dustPoints);

    // Planted Bomb C4 mesh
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

    // First-person 3D weapon viewmodel attached to camera (+ dedicated rim fill light for crisp weapon readability)
    const vmFill = new THREE.PointLight("#e2f1ff", 1.8, 3.2);
    vmFill.position.set(-0.3, 0.35, 0.15);
    this.camera.add(vmFill);

    this.viewmodelMuzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 8, 8),
      new THREE.MeshBasicMaterial({ color: "#fef08a", transparent: true, opacity: 0.92 }),
    );
    this.viewmodelMuzzle.visible = false;
    this.viewmodelLight = new THREE.PointLight("#fbbf24", 0, 5);
    this.viewmodelRoot.position.set(0.24, -0.22, -0.44);
    this.viewmodelRoot.add(this.viewmodelMuzzle, this.viewmodelLight);
    this.camera.add(this.viewmodelRoot);
    this.setViewmodelWeapon("carbine");

    this.applyAtmosphere("sunfall");
  }

  private buildStaticMap() {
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
      if (b.material === "sandstone" || b.material === "plaster" || b.material === "arch") {
        this.wallMeshes.push({ mesh, defaultMat: mat });
      }
    }

    // Architectural details: Sun disc, sandstone rooftop trim ledges, and Mid pergola beams
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(7, 16, 16),
      new THREE.MeshBasicMaterial({ color: "#fff7d6" }),
    );
    sunDisc.position.set(85, 92, 55);
    this.scene.add(sunDisc);

    // Distant Mediterranean towers outside the perimeter walls for skyline depth
    const towerMat = new THREE.MeshStandardMaterial({ color: "#c9ad85", roughness: 0.9 });
    for (const [tx, th, tz, tw] of [
      [-48, 22, -44, 10],
      [48, 26, -46, 12],
      [52, 18, 22, 11],
      [-50, 20, 34, 10],
    ]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, th, tw), towerMat);
      tower.position.set(tx, th / 2, tz);
      this.scene.add(tower);
    }

    const beamMat = new THREE.MeshStandardMaterial({ color: "#5e3d21", roughness: 0.85 });
    for (let z = -4; z <= 10; z += 2.3) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(20, 0.25, 0.32), beamMat);
      beam.position.set(0, 5.85, z);
      beam.castShadow = true;
      this.scene.add(beam);
    }

    // Glowing Bombsite A & B tactical floor zones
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
    const mesh = buildWeaponMesh(weapon);
    this.viewmodelRoot.add(mesh);
    this.viewmodelMuzzle.position.set(0, 0.03, weapon === "sniper" ? -0.9 : weapon === "deagle" ? -0.3 : -0.68);
    this.viewmodelLight.position.copy(this.viewmodelMuzzle.position);
  }

  applyAtmosphere(atmo: AtmosphereId) {
    this.currentAtmosphere = atmo;
    const isNeon = atmo === "cyber_neon";
    this.groundMesh.material = isNeon ? this.palette.neonGround : this.palette.ground;
    for (const { mesh, defaultMat } of this.wallMeshes) {
      mesh.material = isNeon ? this.palette.neonWall : defaultMat;
    }

    const nightIntensity = atmo === "night_ops" ? 28 : atmo === "cyber_neon" ? 24 : 0;
    for (const l of this.nightLights) l.intensity = nightIntensity;

    switch (atmo) {
      case "sunfall":
        this.scene.background = new THREE.Color("#73b8e8");
        this.scene.fog = new THREE.FogExp2("#d6c2a0", 0.009);
        this.sunLight.color.set("#fff0d1");
        this.sunLight.intensity = 2.3;
        this.sunLight.position.set(36, 56, 24);
        this.hemiLight.color.set("#cce8ff");
        this.hemiLight.groundColor.set("#c49d6c");
        this.hemiLight.intensity = 0.92;
        break;
      case "sunset":
        this.scene.background = new THREE.Color("#c96b43");
        this.scene.fog = new THREE.FogExp2("#b8613d", 0.013);
        this.sunLight.color.set("#ff9b54");
        this.sunLight.intensity = 2.4;
        this.sunLight.position.set(55, 18, 35);
        this.hemiLight.color.set("#ffbe88");
        this.hemiLight.groundColor.set("#4a2d36");
        this.hemiLight.intensity = 0.72;
        break;
      case "night_ops":
        this.scene.background = new THREE.Color("#070d1c");
        this.scene.fog = new THREE.FogExp2("#091124", 0.018);
        this.sunLight.color.set("#7aa7e8");
        this.sunLight.intensity = 0.75;
        this.sunLight.position.set(-28, 48, -20);
        this.hemiLight.color.set("#38568a");
        this.hemiLight.groundColor.set("#111827");
        this.hemiLight.intensity = 0.55;
        break;
      case "cyber_neon":
        this.scene.background = new THREE.Color("#09061a");
        this.scene.fog = new THREE.FogExp2("#140929", 0.016);
        this.sunLight.color.set("#22d3ee");
        this.sunLight.intensity = 1.1;
        this.sunLight.position.set(20, 45, 20);
        this.hemiLight.color.set("#a855f7");
        this.hemiLight.groundColor.set("#082f49");
        this.hemiLight.intensity = 0.85;
        break;
      case "sandstorm":
        this.scene.background = new THREE.Color("#c9985a");
        this.scene.fog = new THREE.FogExp2("#c79454", 0.044);
        this.sunLight.color.set("#ffd99c");
        this.sunLight.intensity = 1.6;
        this.sunLight.position.set(30, 35, 10);
        this.hemiLight.color.set("#e5be84");
        this.hemiLight.groundColor.set("#8f6737");
        this.hemiLight.intensity = 0.9;
        break;
    }
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private syncDynamicObjects(objects: DynamicMapObject[], nowSec: number) {
    const alive = new Set<string>();
    for (const obj of objects) {
      alive.add(obj.id);
      let grp = this.objectMeshes.get(obj.id);
      if (!grp) {
        grp = this.createObjectMesh(obj);
        this.scene.add(grp);
        this.objectMeshes.set(obj.id, grp);
      }
      grp.position.set(obj.x, obj.y, obj.z);
      if (obj.kind === "jump_pad") {
        const ring = grp.getObjectByName("pulse");
        if (ring) {
          const p = (nowSec * 1.8) % 1;
          ring.position.y = 0.15 + p * 1.2;
          ring.scale.setScalar(0.8 + p * 0.45);
        }
      } else if (obj.kind === "heal_zone") {
        const cross = grp.getObjectByName("cross");
        if (cross) cross.rotation.y = nowSec * 1.6;
      } else if (obj.kind === "turret") {
        const head = grp.getObjectByName("head");
        if (head) head.rotation.y = Math.sin(nowSec * 1.3) * 1.2;
      }
    }
    for (const [id, grp] of this.objectMeshes) {
      if (!alive.has(id)) {
        this.scene.remove(grp);
        this.objectMeshes.delete(id);
      }
    }
  }

  private createObjectMesh(obj: DynamicMapObject): THREE.Group {
    const g = new THREE.Group();
    if (obj.kind === "crate") {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.1, 2.2), this.palette.crate);
      m.position.y = 1.05;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    } else if (obj.kind === "wall") {
      const m = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.8, 0.9), this.palette.concrete);
      m.position.y = 1.4;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    } else if (obj.kind === "jump_pad") {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.55, 0.22, 6),
        new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.7, roughness: 0.3 }),
      );
      base.position.y = 0.11;
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.05, 0.24, 6),
        new THREE.MeshBasicMaterial({ color: "#22d3ee" }),
      );
      core.position.y = 0.12;
      const pulse = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.06, 8, 24),
        new THREE.MeshBasicMaterial({ color: "#67e8f9", transparent: true, opacity: 0.8 }),
      );
      pulse.name = "pulse";
      pulse.rotation.x = Math.PI / 2;
      g.add(base, core, pulse);
    } else if (obj.kind === "heal_zone") {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.8, 3.2, 32),
        new THREE.MeshBasicMaterial({ color: "#22c55e", side: THREE.DoubleSide, transparent: true, opacity: 0.75 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      const cross = new THREE.Group();
      cross.name = "cross";
      cross.position.y = 1.25;
      const mat = new THREE.MeshBasicMaterial({ color: "#4ade80" });
      cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.22, 0.22), mat));
      cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.8, 0.22), mat));
      g.add(ring, cross);
    } else if (obj.kind === "turret") {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.65, 0.9, 8),
        new THREE.MeshStandardMaterial({ color: "#334155", metalness: 0.7, roughness: 0.3 }),
      );
      base.position.y = 0.45;
      const head = new THREE.Group();
      head.name = "head";
      head.position.y = 1.15;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.36, 0.62),
        new THREE.MeshStandardMaterial({ color: obj.team === "raiders" ? "#c2410c" : "#0284c7", metalness: 0.5, roughness: 0.4 }),
      );
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.7, 8),
        new THREE.MeshStandardMaterial({ color: "#0f172a", metalness: 0.8 }),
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

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, style: TracerStyle, team: string, nowSec: number) {
    const dist = from.distanceTo(to);
    if (dist < 0.2) return;
    const thickness = style === "plasma" ? 0.075 : style === "neon_laser" ? 0.045 : 0.025;
    const geo = new THREE.CylinderGeometry(thickness, thickness, dist, 6);
    geo.rotateX(Math.PI / 2);
    let color = team === "wardens" ? "#7dd3fc" : "#fdba74";
    if (style === "neon_laser") color = team === "wardens" ? "#22d3ee" : "#f43f5e";
    else if (style === "plasma") color = "#c084fc";
    else if (style === "rainbow") color = `hsl(${Math.floor((nowSec * 360) % 360)}, 95%, 62%)`;

    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);
    this.tracers.push({ mesh, born: nowSec, life: style === "classic" ? 0.09 : 0.22 });
  }

  private spawnExplosion(x: number, y: number, z: number, radius: number, kind: string, nowSec: number) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const color = kind === "flash" ? "#ffffff" : kind === "impulse" ? "#22d3ee" : kind === "smoke" ? "#cbd5e1" : "#fb923c";
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 14, 14),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82 }),
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.95, 24),
      new THREE.MeshBasicMaterial({ color: "#fef08a", side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    group.add(sphere, ring);
    this.scene.add(group);
    this.explosions.push({ group, born: nowSec, life: kind === "smoke" ? 0.7 : 0.48, radius, kind });
  }

  render(
    snap: Snapshot | null,
    options?: {
      localYaw?: number;
      localPitch?: number;
      cameraMode?: CameraMode;
      nowMs?: number;
    },
  ) {
    const nowSec = (options?.nowMs ?? performance.now()) / 1000;

    if (!snap) {
      // Idle scenic flyover of Sunfall before joining
      const ang = nowSec * 0.14;
      this.camera.position.set(Math.cos(ang) * 26, 15, Math.sin(ang) * 26);
      this.camera.lookAt(0, 1.5, 0);
      this.viewmodelRoot.visible = false;
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (snap.mods.atmosphere !== this.currentAtmosphere) {
      this.applyAtmosphere(snap.mods.atmosphere);
    }

    const viewer = snap.players.find((p) => p.id === snap.youId) ?? snap.players[0] ?? null;
    const camMode = options?.cameraMode ?? snap.cameraMode ?? "first_person";

    // Update soldiers
    const activeIds = new Set<string>();
    for (const p of snap.players) {
      activeIds.add(p.id);
      let rig = this.soldiers.get(p.id);
      if (!rig || rig.team !== p.team) {
        if (rig) this.scene.remove(rig.root);
        rig = buildSoldierRig(p);
        this.scene.add(rig.root);
        this.soldiers.set(p.id, rig);
      }

      const hideSelf = camMode === "first_person" && viewer && p.id === viewer.id;
      rig.root.visible = p.alive && !hideSelf;
      if (!rig.root.visible) continue;

      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.y = p.yaw;

      // Leg stride animation
      const speed = Math.hypot(p.vx, p.vz);
      const stride = speed > 0.4 ? Math.sin(nowSec * 12 + p.x) * Math.min(0.65, speed * 0.08) : 0;
      rig.leftLeg.rotation.x = stride;
      rig.rightLeg.rotation.x = -stride;

      // Big Head mode live scaling!
      rig.head.scale.setScalar(snap.mods.bigHeadMode ? 2.15 : 1.0);
      rig.muzzle.visible = p.muzzleFlash > 0.25;

      // Refresh nameplate when HP or name changes; teammates stay visible through walls for squad cohesion, enemies respect depth!
      const isAlly = viewer ? p.team === viewer.team : false;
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

    // Dynamic mod objects
    this.syncDynamicObjects(snap.objects, nowSec);

    // Grenades & volumetric smoke clouds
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
        const smoke = new THREE.Mesh(
          new THREE.SphereGeometry(4.6, 16, 14),
          new THREE.MeshStandardMaterial({ color: "#cbd5e1", transparent: true, opacity: 0.78, roughness: 1 }),
        );
        smoke.name = "smoke";
        smoke.visible = false;
        mesh.add(body, smoke);
        this.scene.add(mesh);
        this.grenadeMeshes.set(g.id, mesh);
      }
      mesh.position.set(g.x, g.y, g.z);
      const body = mesh.getObjectByName("body")!;
      const smoke = mesh.getObjectByName("smoke")!;
      body.visible = !g.detonated;
      smoke.visible = g.detonated && g.smokeLeft > 0;
      if (smoke.visible) {
        const s = Math.min(1, g.smokeLeft / 1.5);
        smoke.scale.setScalar(0.85 + Math.sin(nowSec * 2) * 0.05 * s);
      }
    }
    for (const [id, m] of this.grenadeMeshes) {
      if (!activeGrenades.has(id)) {
        this.scene.remove(m);
        this.grenadeMeshes.delete(id);
      }
    }

    // 3D Tactical Pings
    const activePings = new Set<number>();
    for (const ping of snap.pings) {
      activePings.add(ping.id);
      let grp = this.pingMeshes.get(ping.id);
      if (!grp) {
        grp = new THREE.Group();
        const color = ping.team === "wardens" ? "#22d3ee" : "#fb923c";
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.25, 10, 8),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35 }),
        );
        beam.position.y = 5;
        const diamond = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.55),
          new THREE.MeshBasicMaterial({ color }),
        );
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

    // Planted Bomb C4
    if (snap.bomb && snap.bomb.status === "planted") {
      this.bombMesh.visible = true;
      this.bombMesh.position.set(snap.bomb.x, snap.bomb.y + 0.1, snap.bomb.z);
      this.bombLed.visible = Math.floor(nowSec * (snap.bomb.timer < 10 ? 8 : 3)) % 2 === 0;
    } else {
      this.bombMesh.visible = false;
    }

    // New shot tracers
    for (const shot of snap.shots) {
      if (this.seenShots.has(shot.id)) continue;
      this.seenShots.add(shot.id);
      this.spawnTracer(
        new THREE.Vector3(shot.from.x, shot.from.y, shot.from.z),
        new THREE.Vector3(shot.to.x, shot.to.y, shot.to.z),
        shot.tracer,
        shot.team,
        nowSec,
      );
      if (viewer && shot.shooterId === viewer.id && shot.id > this.lastShotTick) {
        this.lastShotTick = shot.id;
        this.recoilKick = Math.min(0.14, this.recoilKick + 0.07);
      }
    }
    if (this.seenShots.size > 200) this.seenShots.clear();

    // New explosions
    for (const exp of snap.explosions) {
      if (this.seenExplosions.has(exp.id)) continue;
      this.seenExplosions.add(exp.id);
      this.spawnExplosion(exp.x, exp.y, exp.z, exp.radius, exp.kind, nowSec);
    }
    if (this.seenExplosions.size > 80) this.seenExplosions.clear();

    // Animate & expire tracers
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

    // Animate & expire explosions
    this.explosions = this.explosions.filter((e) => {
      const age = nowSec - e.born;
      if (age >= e.life) {
        this.scene.remove(e.group);
        return false;
      }
      const p = age / e.life;
      e.group.scale.setScalar(0.5 + p * (e.radius * 0.42));
      for (const ch of e.group.children) {
        const m = (ch as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = Math.max(0, (1 - p) * 0.85);
      }
      return true;
    });

    // Subtle dust drift
    this.dustPoints.rotation.y = nowSec * 0.015;

    // Camera positioning
    if (viewer) {
      if (camMode === "tactical_drone") {
        this.viewmodelRoot.visible = false;
        this.camera.fov = 68;
        this.camera.updateProjectionMatrix();
        this.camera.position.set(viewer.x, viewer.y + 22, viewer.z + 15);
        this.camera.lookAt(viewer.x, viewer.y + 1, viewer.z);
      } else {
        const yaw = options?.localYaw ?? viewer.yaw;
        const pitch = options?.localPitch ?? viewer.pitch;
        const eyeH = viewer.crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
        if (viewer.alive) {
          this.camera.position.set(viewer.x, viewer.y + eyeH, viewer.z);
          this.camera.rotation.set(pitch, yaw, 0, "YXZ");
        } else {
          // Death cam looking down slightly from above body
          this.camera.position.set(viewer.x + 2.2, viewer.y + 4.2, viewer.z + 2.2);
          this.camera.lookAt(viewer.x, viewer.y + 0.6, viewer.z);
        }

        const targetFov = viewer.scoped ? 28 : 76;
        if (Math.abs(this.camera.fov - targetFov) > 0.5) {
          this.camera.fov += (targetFov - this.camera.fov) * 0.35;
          this.camera.updateProjectionMatrix();
        }

        // First-person weapon viewmodel
        this.viewmodelRoot.visible = viewer.alive && !viewer.scoped;
        if (viewer.weapon !== this.viewmodelWeapon) this.setViewmodelWeapon(viewer.weapon);
        const speed = Math.hypot(viewer.vx, viewer.vz);
        const bobX = speed > 0.4 ? Math.cos(nowSec * 9.5) * 0.012 : 0;
        const bobY = speed > 0.4 ? Math.abs(Math.sin(nowSec * 9.5)) * 0.014 : 0;
        const reloadDip = viewer.reloading > 0 ? Math.sin(Math.min(1, viewer.reloading) * Math.PI) * -0.18 : 0;
        this.recoilKick *= 0.78;
        this.viewmodelRoot.position.set(0.24 + bobX, -0.22 - bobY + reloadDip, -0.44 + this.recoilKick);
        this.viewmodelRoot.rotation.set(this.recoilKick * 1.4, 0, 0);
        this.viewmodelMuzzle.visible = viewer.muzzleFlash > 0.3;
        this.viewmodelLight.intensity = viewer.muzzleFlash > 0.3 ? 3.5 : 0;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
