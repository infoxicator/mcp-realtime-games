import * as THREE from "three";

export interface MaterialPalette {
  sandstone: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  plasterA: THREE.MeshStandardMaterial;
  plasterB: THREE.MeshStandardMaterial;
  arch: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  container_olive: THREE.MeshStandardMaterial;
  container_rust: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  sandbags: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  neonGround: THREE.MeshStandardMaterial;
  neonWall: THREE.MeshStandardMaterial;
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

function addNoise(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.08, seed = 42) {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < (w * h) / 10; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rand()})`;
    ctx.fillRect(x, y, 2, 2);
  }
}

function createSandstone(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  // Warm mortar base
  ctx.fillStyle = "#8a7558";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#353535";
  bctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const rowH = 512 / rows;
  const tones = ["#d4b88c", "#cbb084", "#dec399", "#c4a576", "#d8be92", "#bfa072"];

  let seed = 101;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * 64;
    const cols = 4;
    const colW = 512 / cols;
    for (let col = -1; col <= cols; col++) {
      const x = col * colW + offset;
      const y = r * rowH;
      const pad = 3;
      const tone = tones[Math.floor(rand() * tones.length)];
      ctx.fillStyle = tone;
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, rowH - pad * 2);

      // Subtle top highlight & bottom bevel on each stone block
      ctx.fillStyle = "rgba(255,248,230,0.16)";
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, 5);
      ctx.fillStyle = "rgba(60,40,20,0.18)";
      ctx.fillRect(x + pad, y + rowH - pad - 5, colW - pad * 2, 5);

      bctx.fillStyle = `rgb(${180 + Math.floor(rand() * 55)},${180 + Math.floor(rand() * 55)},${180 + Math.floor(rand() * 55)})`;
      bctx.fillRect(x + pad, y + pad, colW - pad * 2, rowH - pad * 2);
    }
  }

  // Bottom ambient occlusion grime gradient
  const grad = ctx.createLinearGradient(0, 320, 0, 512);
  grad.addColorStop(0, "rgba(75,55,35,0)");
  grad.addColorStop(1, "rgba(65,48,30,0.34)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 320, 512, 192);

  addNoise(ctx, 512, 512, 0.08, 17);
  addNoise(bctx, 512, 512, 0.14, 19);
  return { map: toTex(c, 2, 1, true), bumpMap: toTex(b, 2, 1, false) };
}

function createPlaster(siteMark?: "A" | "B"): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#e6d2b1");
  grad.addColorStop(0.7, "#d9be94");
  grad.addColorStop(1, "#b8996e");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Architectural trim bands
  ctx.fillStyle = "#c2a274";
  ctx.fillRect(0, 0, 512, 26);
  ctx.fillStyle = "#9c7e56";
  ctx.fillRect(0, 466, 512, 46);
  addNoise(ctx, 512, 512, 0.07, 73);

  if (siteMark) {
    // Painted CS-style red/amber tactical site stencil
    ctx.save();
    ctx.translate(256, 236);
    ctx.fillStyle = siteMark === "A" ? "rgba(217, 70, 40, 0.88)" : "rgba(32, 148, 224, 0.88)";
    ctx.beginPath();
    ctx.moveTo(0, -115);
    ctx.lineTo(115, 0);
    ctx.lineTo(0, 115);
    ctx.lineTo(-115, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(255,244,224,0.92)";
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.fillStyle = "#fff8eb";
    ctx.font = "900 138px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(siteMark, 0, 8);

    ctx.font = "800 32px system-ui, sans-serif";
    ctx.fillStyle = "rgba(45,30,18,0.85)";
    ctx.fillText(`SITE ${siteMark}`, 0, 152);
    ctx.restore();
  }
  return toTex(c, 1, 1, true);
}

function createCrate(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(256, 256);
  const [b, bctx] = makeCanvas(256, 256);

  ctx.fillStyle = "#9a6c3a";
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = "#888";
  bctx.fillRect(0, 0, 256, 256);

  // Horizontal planks
  for (let i = 0; i < 6; i++) {
    const y = 26 + i * 34;
    ctx.fillStyle = i % 2 === 0 ? "#a87640" : "#966634";
    ctx.fillRect(24, y, 208, 31);
    ctx.fillStyle = "rgba(40,24,10,0.45)";
    ctx.fillRect(24, y + 31, 208, 3);
    bctx.fillStyle = "#333";
    bctx.fillRect(24, y + 31, 208, 3);
  }

  // Outer timber frame & diagonal brace
  ctx.strokeStyle = "#7a5126";
  ctx.lineWidth = 24;
  ctx.strokeRect(12, 12, 232, 232);
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(22, 22);
  ctx.lineTo(234, 234);
  ctx.stroke();

  bctx.strokeStyle = "#ececec";
  bctx.lineWidth = 22;
  bctx.strokeRect(12, 12, 232, 232);
  bctx.lineWidth = 16;
  bctx.beginPath();
  bctx.moveTo(22, 22);
  bctx.lineTo(234, 234);
  bctx.stroke();

  // Steel corner brackets
  ctx.fillStyle = "#464c54";
  for (const [cx, cy] of [
    [0, 0],
    [224, 0],
    [0, 224],
    [224, 224],
  ]) {
    ctx.fillRect(cx, cy, 32, 32);
  }

  // Stencil mark
  ctx.fillStyle = "rgba(255,244,214,0.68)";
  ctx.font = "900 22px ui-monospace, monospace";
  ctx.fillText("OPS-07", 78, 134);
  addNoise(ctx, 256, 256, 0.08, 31);
  return { map: toTex(c, 1, 1, true), bumpMap: toTex(b, 1, 1, false) };
}

function createContainer(baseHex: string, darkHex: string, lightHex: string): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(256, 256);
  const [b, bctx] = makeCanvas(256, 256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, 256, 256);

  // Vertical corrugated ribs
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

  // Top/bottom steel beam rails
  ctx.fillStyle = darkHex;
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillRect(0, 240, 256, 16);
  addNoise(ctx, 256, 256, 0.09, 55);
  return { map: toTex(c, 2, 1, true), bumpMap: toTex(b, 2, 1, false) };
}

function createGround(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bctx] = makeCanvas(512, 512);

  ctx.fillStyle = "#c9b086";
  ctx.fillRect(0, 0, 512, 512);
  bctx.fillStyle = "#888";
  bctx.fillRect(0, 0, 512, 512);

  // Subtle Mediterranean flagstone paving + sand drifts
  const step = 64;
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const shade = ((x * 7 + y * 13) % 24) - 12;
      ctx.fillStyle = `rgb(${202 + shade},${178 + shade},${138 + shade})`;
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      bctx.fillStyle = `rgb(${150 + shade * 2},${150 + shade * 2},${150 + shade * 2})`;
      bctx.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }
  addNoise(ctx, 512, 512, 0.1, 88);
  addNoise(bctx, 512, 512, 0.15, 89);
  return { map: toTex(c, 18, 18, true), bumpMap: toTex(b, 18, 18, false) };
}

function createConcrete(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#9da3a8";
  ctx.fillRect(0, 0, 256, 256);
  // Subtle hazard stripe along top edge
  ctx.fillStyle = "#eab308";
  ctx.fillRect(0, 0, 256, 24);
  ctx.fillStyle = "#1e293b";
  for (let x = -32; x < 288; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 18, 0);
    ctx.lineTo(x + 4, 24);
    ctx.lineTo(x - 14, 24);
    ctx.closePath();
    ctx.fill();
  }
  addNoise(ctx, 256, 256, 0.1, 11);
  return toTex(c, 1, 1, true);
}

function createWoodDoor(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#6c4524";
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = x % 64 === 0 ? "#774d28" : "#623d1e";
    ctx.fillRect(x + 1, 0, 30, 256);
  }
  // Iron reinforcement bands
  ctx.fillStyle = "#2b3036";
  ctx.fillRect(0, 42, 256, 16);
  ctx.fillRect(0, 198, 256, 16);
  addNoise(ctx, 256, 256, 0.08, 61);
  return toTex(c, 1, 1, true);
}

function createSandbags(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#6f6048";
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 6; r++) {
    const off = (r % 2) * 32;
    for (let col = -1; col < 5; col++) {
      const x = col * 64 + off;
      const y = r * 42;
      ctx.fillStyle = r % 2 === 0 ? "#a99674" : "#9c8866";
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, 58, 36, 14);
      ctx.fill();
      ctx.strokeStyle = "rgba(45,35,22,0.4)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  addNoise(ctx, 256, 256, 0.08, 44);
  return toTex(c, 1, 1, true);
}

function createNeonGrid(lineColor: string, bg: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 252, 252);
  ctx.strokeStyle = `${lineColor}66`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();
  return toTex(c, 18, 18, true);
}

export function createMaterialPalette(): MaterialPalette {
  const sand = createSandstone();
  const crate = createCrate();
  const olive = createContainer("#4a5d41", "#33422c", "#5d7353");
  const rust = createContainer("#8e4332", "#622c20", "#a65441");
  const ground = createGround();

  return {
    sandstone: new THREE.MeshStandardMaterial({ map: sand.map, bumpMap: sand.bumpMap, bumpScale: 0.06, roughness: 0.88 }),
    plaster: new THREE.MeshStandardMaterial({ map: createPlaster(), roughness: 0.84 }),
    plasterA: new THREE.MeshStandardMaterial({ map: createPlaster("A"), roughness: 0.82 }),
    plasterB: new THREE.MeshStandardMaterial({ map: createPlaster("B"), roughness: 0.82 }),
    arch: new THREE.MeshStandardMaterial({ map: sand.map, bumpMap: sand.bumpMap, bumpScale: 0.04, color: "#dfc49b", roughness: 0.85 }),
    crate: new THREE.MeshStandardMaterial({ map: crate.map, bumpMap: crate.bumpMap, bumpScale: 0.05, roughness: 0.78 }),
    container_olive: new THREE.MeshStandardMaterial({ map: olive.map, bumpMap: olive.bumpMap, bumpScale: 0.08, roughness: 0.55, metalness: 0.32 }),
    container_rust: new THREE.MeshStandardMaterial({ map: rust.map, bumpMap: rust.bumpMap, bumpScale: 0.08, roughness: 0.62, metalness: 0.28 }),
    concrete: new THREE.MeshStandardMaterial({ map: createConcrete(), roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ map: createWoodDoor(), roughness: 0.8 }),
    sandbags: new THREE.MeshStandardMaterial({ map: createSandbags(), roughness: 0.94 }),
    ground: new THREE.MeshStandardMaterial({ map: ground.map, bumpMap: ground.bumpMap, bumpScale: 0.04, roughness: 0.94 }),
    neonGround: new THREE.MeshStandardMaterial({
      map: createNeonGrid("#22d3ee", "#090d1f"),
      emissive: new THREE.Color("#0e7490"),
      emissiveIntensity: 0.35,
      roughness: 0.4,
    }),
    neonWall: new THREE.MeshStandardMaterial({
      map: createNeonGrid("#ec4899", "#131026"),
      emissive: new THREE.Color("#701a75"),
      emissiveIntensity: 0.28,
      roughness: 0.5,
    }),
  };
}
