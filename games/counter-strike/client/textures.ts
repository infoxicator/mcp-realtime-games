import * as THREE from "three";
import type { AtmosphereId } from "../shared/protocol";

export interface MaterialPalette {
  sandstone: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  plasterA: THREE.MeshStandardMaterial;
  plasterB: THREE.MeshStandardMaterial;
  arch: THREE.MeshStandardMaterial;
  balcony: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  container_olive: THREE.MeshStandardMaterial;
  container_rust: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  sandbags: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  awningWarm: THREE.MeshStandardMaterial;
  awningBlue: THREE.MeshStandardMaterial;
  neonGround: THREE.MeshStandardMaterial;
  neonWall: THREE.MeshStandardMaterial;
  skies: Record<AtmosphereId, THREE.CanvasTexture>;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function toTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function addOrganicGrain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.08, seed = 42) {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < (w * h) / 9; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = rand() > 0.5 ? 255 : 0;
    const sz = 1 + Math.floor(rand() * 3);
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rand()})`;
    ctx.fillRect(x, y, sz, sz);
  }
}

function createSkyTexture(atmo: AtmosphereId): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);

  if (atmo === "sunfall") {
    grad.addColorStop(0.0, "#1d63b8");
    grad.addColorStop(0.42, "#5ba8e5");
    grad.addColorStop(0.68, "#d4e6f2");
    grad.addColorStop(0.84, "#f4dec1");
    grad.addColorStop(1.0, "#c8ae89");
  } else if (atmo === "sunset") {
    grad.addColorStop(0.0, "#1e1b4b");
    grad.addColorStop(0.35, "#7c2d52");
    grad.addColorStop(0.65, "#e06d44");
    grad.addColorStop(0.85, "#fbbf67");
    grad.addColorStop(1.0, "#8c4a32");
  } else if (atmo === "night_ops") {
    grad.addColorStop(0.0, "#030712");
    grad.addColorStop(0.5, "#0b1630");
    grad.addColorStop(0.82, "#17294d");
    grad.addColorStop(1.0, "#0a1120");
  } else if (atmo === "cyber_neon") {
    grad.addColorStop(0.0, "#050312");
    grad.addColorStop(0.45, "#190a38");
    grad.addColorStop(0.76, "#581c87");
    grad.addColorStop(0.88, "#0e7490");
    grad.addColorStop(1.0, "#080d1f");
  } else {
    grad.addColorStop(0.0, "#9e7342");
    grad.addColorStop(0.5, "#c99a5d");
    grad.addColorStop(0.82, "#e0bc84");
    grad.addColorStop(1.0, "#b88952");
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle clouds / stars / horizon glow
  if (atmo === "sunfall" || atmo === "sunset") {
    // Sun halo
    const sunGrad = ctx.createRadialGradient(350, 96, 4, 350, 96, 86);
    sunGrad.addColorStop(0, "rgba(255,252,235,0.95)");
    sunGrad.addColorStop(0.22, "rgba(255,232,175,0.45)");
    sunGrad.addColorStop(1, "rgba(255,220,150,0)");
    ctx.fillStyle = sunGrad;
    ctx.fillRect(250, 10, 200, 180);

    // Wispy clouds
    ctx.fillStyle = atmo === "sunset" ? "rgba(255,196,158,0.22)" : "rgba(255,255,255,0.28)";
    for (let i = 0; i < 14; i++) {
      const cx = (i * 47 + 30) % 512;
      const cy = 58 + (i % 4) * 16;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 42 + (i % 3) * 18, 8 + (i % 2) * 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (atmo === "night_ops" || atmo === "cyber_neon") {
    // Crisp starfield
    let s = 313;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 180; i++) {
      const x = rand() * 512;
      const y = rand() * 145;
      const a = 0.35 + rand() * 0.65;
      ctx.fillStyle = `rgba(224,242,254,${a})`;
      ctx.fillRect(x, y, rand() > 0.85 ? 2 : 1, rand() > 0.85 ? 2 : 1);
    }
    if (atmo === "night_ops") {
      const moon = ctx.createRadialGradient(140, 72, 2, 140, 72, 34);
      moon.addColorStop(0, "rgba(226,238,255,0.95)");
      moon.addColorStop(0.3, "rgba(147,197,253,0.35)");
      moon.addColorStop(1, "rgba(147,197,253,0)");
      ctx.fillStyle = moon;
      ctx.fillRect(100, 32, 80, 80);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSandstone(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  // Warm stucco base with varied Mediterranean stone ashlar
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0, "#e5d0ad");
  baseGrad.addColorStop(0.6, "#d7bc91");
  baseGrad.addColorStop(1, "#b4966a");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#555";
  bctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const rowH = 512 / rows;
  const tones = ["#dec59b", "#d4b689", "#e4cda5", "#cbb084", "#d9be92", "#e8d4b0"];

  let seed = 109;
  const rand = () => {
    sRand();
    return seed / 4294967296;
  };
  const sRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
  };

  for (let r = 0; r < rows; r++) {
    let x = -((r % 3) * 44);
    const y = r * rowH;
    while (x < 512) {
      const w = 96 + Math.floor(rand() * 76);
      const tone = tones[Math.floor(rand() * tones.length)];
      ctx.fillStyle = tone;
      ctx.fillRect(x + 2, y + 2, w - 4, rowH - 4);
      // Sunlit top chamfer + subtle weathered bottom shadow
      ctx.fillStyle = "rgba(255,250,235,0.22)";
      ctx.fillRect(x + 2, y + 2, w - 4, 4);
      ctx.fillStyle = "rgba(92,66,38,0.16)";
      ctx.fillRect(x + 2, y + rowH - 6, w - 4, 4);

      const bv = 165 + Math.floor(rand() * 65);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x + 2, y + 2, w - 4, rowH - 4);
      x += w;
    }
  }

  // Weathered stucco patches, dark desert water streaks & subtle hairline cracks (classic Dust II / Mirage character!)
  for (let i = 0; i < 6; i++) {
    const px = rand() * 440 + 20;
    const py = rand() * 340 + 40;
    const pr = 22 + rand() * 48;
    const patch = ctx.createRadialGradient(px, py, 4, px, py, pr);
    patch.addColorStop(0, i % 2 === 0 ? "rgba(244,230,204,0.34)" : "rgba(116,84,50,0.22)");
    patch.addColorStop(1, "rgba(180,150,110,0)");
    ctx.fillStyle = patch;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(82, 58, 34, 0.28)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    let cx = rand() * 460 + 25;
    let cy = rand() * 360 + 30;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let seg = 0; seg < 4; seg++) {
      cx += (rand() - 0.5) * 38;
      cy += 14 + rand() * 24;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Plaster patches & subtle base AO
  const ao = ctx.createLinearGradient(0, 330, 0, 512);
  ao.addColorStop(0, "rgba(68,46,24,0)");
  ao.addColorStop(1, "rgba(68,46,24,0.38)");
  ctx.fillStyle = ao;
  ctx.fillRect(0, 330, 512, 182);

  // Subtle upper cornice band
  ctx.fillStyle = "rgba(255,248,230,0.24)";
  ctx.fillRect(0, 0, 512, 18);

  addOrganicGrain(ctx, 512, 512, 0.065, 17);
  addOrganicGrain(bctx, 512, 512, 0.13, 19);
  return { map: toTex(c, 2, 1, true), bumpMap: toTex(b, 2, 1, false) };
}

function createPlaster(siteMark?: "A" | "B"): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#eee0c6");
  grad.addColorStop(0.65, "#dfc9a3");
  grad.addColorStop(1, "#be9f74");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = "#cbb084";
  ctx.fillRect(0, 0, 512, 24);
  ctx.fillStyle = "#a38358";
  ctx.fillRect(0, 466, 512, 46);
  addOrganicGrain(ctx, 512, 512, 0.06, 73);

  if (siteMark) {
    ctx.save();
    ctx.translate(256, 232);
    ctx.fillStyle = siteMark === "A" ? "rgba(217, 70, 40, 0.88)" : "rgba(28, 138, 214, 0.88)";
    ctx.beginPath();
    ctx.moveTo(0, -110);
    ctx.lineTo(110, 0);
    ctx.lineTo(0, 110);
    ctx.lineTo(-110, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255,248,236,0.92)";
    ctx.lineWidth = 9;
    ctx.stroke();

    ctx.fillStyle = "#fff8eb";
    ctx.font = "900 132px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(siteMark, 0, 6);

    ctx.font = "800 30px system-ui, sans-serif";
    ctx.fillStyle = "rgba(52,36,20,0.85)";
    ctx.fillText(`BOMBSITE ${siteMark}`, 0, 148);
    ctx.restore();
  }
  return toTex(c, 1, 1, true);
}

/** Oversized distressed Counter-Strike spray-painted directional bombsite stencil decal! */
export function createCalloutDecal(title: string, subtitle: string, color: string): THREE.MeshBasicMaterial {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);

  const halo = ctx.createRadialGradient(256, 122, 16, 256, 122, 195);
  halo.addColorStop(0, "rgba(22, 16, 10, 0.34)");
  halo.addColorStop(1, "rgba(22, 16, 10, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = color;
  ctx.strokeStyle = "rgba(24, 16, 10, 0.72)";
  ctx.lineWidth = 10;
  ctx.font = "900 132px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.strokeText(title, 256, 108);
  ctx.fillText(title, 256, 108);

  ctx.font = "900 38px system-ui, sans-serif";
  ctx.fillStyle = "#f8eedc";
  ctx.strokeText(subtitle, 256, 198);
  ctx.fillText(subtitle, 256, 198);

  // Stencil weathering speckles so paint looks sun-faded onto sandstone
  ctx.globalCompositeOperation = "destination-out";
  let s = title.charCodeAt(0) * 97 + 13;
  for (let i = 0; i < 420; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const rx = (s / 4294967296) * 512;
    s = (s * 1664525 + 1013904223) >>> 0;
    const ry = (s / 4294967296) * 256;
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(rx, ry, 4, 4);
  }
  ctx.globalCompositeOperation = "source-over";

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

/** Organic Mediterranean desert courtyard ground — NO checkerboard! */
function createGround(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  ctx.fillStyle = "#d5be94";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#828282";
  bctx.fillRect(0, 0, 512, 512);

  // Large soft wind-swept sand patches
  let seed = 808;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 65; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 24 + rand() * 68;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const warm = rand() > 0.5 ? "rgba(232,212,175,0.28)" : "rgba(176,144,102,0.22)";
    g.addColorStop(0, warm);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Subtle worn travertine stone seams (very low contrast, irregular)
  ctx.strokeStyle = "rgba(130,104,72,0.14)";
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    for (let x = (y % 256 === 0 ? 0 : 64); x < 512; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 128);
      ctx.stroke();
    }
  }

  addOrganicGrain(ctx, 512, 512, 0.08, 88);
  addOrganicGrain(bctx, 512, 512, 0.14, 89);
  return { map: toTex(c, 12, 12, true), bumpMap: toTex(b, 12, 12, false) };
}

function createCrate(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(256, 256);
  const [b, bctx] = makeCanvas(256, 256);

  ctx.fillStyle = "#ae7c46";
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = "#888";
  bctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 6; i++) {
    const y = 26 + i * 34;
    ctx.fillStyle = i % 2 === 0 ? "#bc8950" : "#a87641";
    ctx.fillRect(24, y, 208, 31);
    ctx.fillStyle = "rgba(48,28,12,0.4)";
    ctx.fillRect(24, y + 31, 208, 3);
    bctx.fillStyle = "#333";
    bctx.fillRect(24, y + 31, 208, 3);
  }

  ctx.strokeStyle = "#8a5c2c";
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 234, 234);
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(22, 22);
  ctx.lineTo(234, 234);
  ctx.stroke();

  bctx.strokeStyle = "#ececec";
  bctx.lineWidth = 20;
  bctx.strokeRect(11, 11, 234, 234);

  ctx.fillStyle = "#4b5563";
  for (const [cx, cy] of [
    [0, 0],
    [226, 0],
    [0, 226],
    [226, 226],
  ]) {
    ctx.fillRect(cx, cy, 30, 30);
  }

  ctx.fillStyle = "rgba(255,244,214,0.75)";
  ctx.font = "900 22px ui-monospace, monospace";
  ctx.fillText("OPS-07", 78, 134);
  addOrganicGrain(ctx, 256, 256, 0.07, 31);
  return { map: toTex(c, 1, 1, true), bumpMap: toTex(b, 1, 1, false) };
}

function createContainer(baseHex: string, darkHex: string, lightHex: string): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(256, 256);
  const [b, bctx] = makeCanvas(256, 256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = lightHex;
    ctx.fillRect(x + 2, 14, 5, 228);
    ctx.fillStyle = darkHex;
    ctx.fillRect(x + 9, 14, 5, 228);
    bctx.fillStyle = "#e0e0e0";
    bctx.fillRect(x + 2, 14, 6, 228);
    bctx.fillStyle = "#282828";
    bctx.fillRect(x + 9, 14, 6, 228);
  }
  ctx.fillStyle = darkHex;
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillRect(0, 240, 256, 16);
  addOrganicGrain(ctx, 256, 256, 0.08, 55);
  return { map: toTex(c, 2, 1, true), bumpMap: toTex(b, 2, 1, false) };
}

function createConcrete(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#aeb5bc";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#eab308";
  ctx.fillRect(0, 0, 256, 22);
  ctx.fillStyle = "#1e293b";
  for (let x = -32; x < 288; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 18, 0);
    ctx.lineTo(x + 4, 22);
    ctx.lineTo(x - 14, 22);
    ctx.closePath();
    ctx.fill();
  }
  addOrganicGrain(ctx, 256, 256, 0.09, 11);
  return toTex(c, 1, 1, true);
}

/** Sunlit warm cedar double-doors — crisp wood grain without crushing to black! */
function createWoodDoor(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#966032";
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = x % 64 === 0 ? "#a86f3d" : "#8e5a2e";
    ctx.fillRect(x + 1, 0, 30, 256);
    ctx.fillStyle = "rgba(55,32,14,0.35)";
    ctx.fillRect(x, 0, 2, 256);
  }
  ctx.fillStyle = "#3b424d";
  ctx.fillRect(0, 44, 256, 16);
  ctx.fillRect(0, 196, 256, 16);
  // Rivets
  ctx.fillStyle = "#94a3b8";
  for (let x = 16; x < 256; x += 32) {
    ctx.fillRect(x - 2, 50, 4, 4);
    ctx.fillRect(x - 2, 202, 4, 4);
  }
  addOrganicGrain(ctx, 256, 256, 0.07, 61);
  return toTex(c, 1, 1, true);
}

function createSandbags(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#8a785c";
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 6; r++) {
    const off = (r % 2) * 32;
    for (let col = -1; col < 5; col++) {
      const x = col * 64 + off;
      const y = r * 42;
      ctx.fillStyle = r % 2 === 0 ? "#beab89" : "#b09c79";
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, 58, 36, 14);
      ctx.fill();
      ctx.strokeStyle = "rgba(55,42,26,0.38)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  addOrganicGrain(ctx, 256, 256, 0.07, 44);
  return toTex(c, 1, 1, true);
}

function createStripedAwning(c1: string, c2: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? c1 : c2;
    ctx.fillRect(x, 0, 32, 256);
  }
  addOrganicGrain(ctx, 256, 256, 0.05, 92);
  return toTex(c, 2, 1, true);
}

function createNeonGrid(lineColor: string, bg: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 252);
  ctx.strokeStyle = `${lineColor}88`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();
  return toTex(c, 14, 14, true);
}

export function createMaterialPalette(): MaterialPalette {
  const sand = createSandstone();
  const crate = createCrate();
  const olive = createContainer("#526948", "#384a31", "#6b8460");
  const rust = createContainer("#a64f3b", "#753425", "#bf624c");
  const ground = createGround();

  return {
    sandstone: new THREE.MeshStandardMaterial({ map: sand.map, bumpMap: sand.bumpMap, bumpScale: 0.055, roughness: 0.86 }),
    plaster: new THREE.MeshStandardMaterial({ map: createPlaster(), roughness: 0.82 }),
    plasterA: new THREE.MeshStandardMaterial({ map: createPlaster("A"), roughness: 0.8 }),
    plasterB: new THREE.MeshStandardMaterial({ map: createPlaster("B"), roughness: 0.8 }),
    arch: new THREE.MeshStandardMaterial({ map: sand.map, bumpMap: sand.bumpMap, bumpScale: 0.04, color: "#e8cfa6", roughness: 0.82 }),
    balcony: new THREE.MeshStandardMaterial({ map: sand.map, color: "#d4b588", roughness: 0.84 }),
    crate: new THREE.MeshStandardMaterial({ map: crate.map, bumpMap: crate.bumpMap, bumpScale: 0.05, roughness: 0.74 }),
    container_olive: new THREE.MeshStandardMaterial({ map: olive.map, bumpMap: olive.bumpMap, bumpScale: 0.08, roughness: 0.52, metalness: 0.25 }),
    container_rust: new THREE.MeshStandardMaterial({ map: rust.map, bumpMap: rust.bumpMap, bumpScale: 0.08, roughness: 0.58, metalness: 0.22 }),
    concrete: new THREE.MeshStandardMaterial({ map: createConcrete(), roughness: 0.88 }),
    wood: new THREE.MeshStandardMaterial({ map: createWoodDoor(), roughness: 0.72 }),
    sandbags: new THREE.MeshStandardMaterial({ map: createSandbags(), roughness: 0.92 }),
    ground: new THREE.MeshStandardMaterial({ map: ground.map, bumpMap: ground.bumpMap, bumpScale: 0.035, roughness: 0.92 }),
    awningWarm: new THREE.MeshStandardMaterial({ map: createStripedAwning("#c85032", "#f4e6ce"), roughness: 0.88, side: THREE.DoubleSide }),
    awningBlue: new THREE.MeshStandardMaterial({ map: createStripedAwning("#2563eb", "#eef6ff"), roughness: 0.88, side: THREE.DoubleSide }),
    neonGround: new THREE.MeshStandardMaterial({
      map: createNeonGrid("#22d3ee", "#101833"),
      emissive: new THREE.Color("#0e7490"),
      emissiveIntensity: 0.48,
      roughness: 0.42,
    }),
    neonWall: new THREE.MeshStandardMaterial({
      map: createNeonGrid("#f472b6", "#1d1438"),
      emissive: new THREE.Color("#86198f"),
      emissiveIntensity: 0.38,
      roughness: 0.48,
    }),
    skies: {
      sunfall: createSkyTexture("sunfall"),
      sunset: createSkyTexture("sunset"),
      night_ops: createSkyTexture("night_ops"),
      cyber_neon: createSkyTexture("cyber_neon"),
      sandstorm: createSkyTexture("sandstorm"),
    },
  };
}
