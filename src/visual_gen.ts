/**
 * Procedural PBR Texture Generator & SVG Emblem/Portrait Library.
 * Zero external image/file dependencies; all albedo, normal, roughness, AO,
 * decal, and crest assets are synthesized in code.
 */
import * as THREE from 'three';

function hash2D(ix: number, iy: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + seed * 1442695041;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, period: number, seed: number): number {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const ux = tx * tx * (3 - 2 * tx);
  const uy = ty * ty * (3 - 2 * ty);

  const x0 = ((fx % period) + period) % period;
  const y0 = ((fy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbmTileable(u: number, v: number, octaves: number, baseFreq: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(u * freq, v * freq, freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / Math.max(0.0001, norm);
}

export interface ProceduralTextureSet {
  concreteAlbedo: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  concreteRoughness: THREE.CanvasTexture;
  metalAlbedo: THREE.CanvasTexture;
  metalNormal: THREE.CanvasTexture;
  metalRoughness: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  crackDecal: THREE.CanvasTexture;
  scorchDecal: THREE.CanvasTexture;
  charmRingDecal: THREE.CanvasTexture;
  particleSoft: THREE.CanvasTexture;
  dispose: () => void;
}

function buildNormalFromHeight(heightField: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const hL = heightField[y * size + xm];
      const hR = heightField[y * size + xp];
      const hD = heightField[ym * size + x];
      const hU = heightField[yp * size + x];
      const nx = (hL - hR) * strength;
      const ny = (hD - hU) * strength;
      const nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function createConcreteMaps(size: number, maxAniso: number) {
  const height = new Float32Array(size * size);
  const albCanvas = document.createElement('canvas');
  albCanvas.width = size;
  albCanvas.height = size;
  const albCtx = albCanvas.getContext('2d')!;
  const albImg = albCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbmTileable(u, v, 4, 4, 17);
      const micro = fbmTileable(u, v, 3, 16, 93);
      const grit = hash2D(x, y, 211) * 0.08;
      // Subtle weathered seam lines
      const seam = Math.min(Math.abs(((u * 2) % 1) - 0.5), Math.abs(((v * 2) % 1) - 0.5));
      const crack = seam < 0.008 ? (0.008 - seam) / 0.008 : 0;

      const h = macro * 0.6 + micro * 0.35 + grit - crack * 0.45;
      height[y * size + x] = h;

      const baseLum = 88 + macro * 38 + micro * 20 - crack * 44;
      const idx = (y * size + x) * 4;
      albImg.data[idx] = Math.max(0, Math.min(255, Math.round(baseLum * 0.98)));
      albImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(baseLum * 0.96)));
      albImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(baseLum * 0.94)));
      albImg.data[idx + 3] = 255;

      const dampPatch = macro < 0.44 ? (0.44 - macro) * 2.1 : 0;
      const rVal = Math.max(48, Math.min(242, Math.round((0.86 - dampPatch * 0.48 + grit) * 255)));
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const albedo = new THREE.CanvasTexture(albCanvas);
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.anisotropy = maxAniso;

  const normal = buildNormalFromHeight(height, size, 3.2);
  normal.anisotropy = maxAniso;

  return { albedo, normal, roughness };
}

function createMetalMaps(size: number, maxAniso: number) {
  const height = new Float32Array(size * size);
  const albCanvas = document.createElement('canvas');
  albCanvas.width = size;
  albCanvas.height = size;
  const albCtx = albCanvas.getContext('2d')!;
  const albImg = albCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const rustMask = fbmTileable(u, v, 4, 4, 409);
      const streak = fbmTileable(u * 0.25, v * 2.5, 3, 8, 521);
      const h = streak * 0.55 + (rustMask > 0.58 ? (rustMask - 0.58) * 0.9 : 0);
      height[y * size + x] = h;

      const rust = Math.max(0, Math.min(1, (rustMask - 0.56) * 4.2));
      const steelLum = 64 + streak * 42;
      const idx = (y * size + x) * 4;
      albImg.data[idx] = Math.round(steelLum * (1 - rust) + 124 * rust);
      albImg.data[idx + 1] = Math.round(steelLum * 1.03 * (1 - rust) + 64 * rust);
      albImg.data[idx + 2] = Math.round(steelLum * 1.1 * (1 - rust) + 42 * rust);
      albImg.data[idx + 3] = 255;

      const rVal = Math.max(45, Math.min(245, Math.round((0.32 + rust * 0.56 + (1 - streak) * 0.14) * 255)));
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const albedo = new THREE.CanvasTexture(albCanvas);
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.anisotropy = maxAniso;

  const normal = buildNormalFromHeight(height, size, 2.4);
  normal.anisotropy = maxAniso;

  return { albedo, normal, roughness };
}

function createContactShadow(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.88)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.52)');
  g.addColorStop(0.8, 'rgba(0,0,0,0.14)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrackDecal(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.44);
  bg.addColorStop(0, 'rgba(12,8,7,0.78)');
  bg.addColorStop(0.42, 'rgba(20,13,11,0.34)');
  bg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Branching fracture fissures
  for (let i = 0; i < 11; i++) {
    const baseAngle = (i / 11) * Math.PI * 2 + (hash2D(i, 3, 77) - 0.5) * 0.35;
    let x = cx;
    let y = cy;
    ctx.beginPath();
    ctx.moveTo(x, y);
    let ang = baseAngle;
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      ang += (hash2D(i * 11 + s, 7, 19) - 0.5) * 0.55;
      const len = 14 + hash2D(i, s, 41) * 14;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(217, 107, 56, 0.52)';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(6, 5, 6, 0.96)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createScorchDecal(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, size * 0.48);
  g.addColorStop(0, 'rgba(6,5,5,0.92)');
  g.addColorStop(0.28, 'rgba(34,18,12,0.72)');
  g.addColorStop(0.55, 'rgba(128,48,22,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCharmRingDecal(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.strokeStyle = 'rgba(232,108,168,0.88)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248,180,217,0.45)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle arcane ticks
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 72, cy + Math.sin(a) * 72);
    ctx.lineTo(cx + Math.cos(a) * 112, cy + Math.sin(a) * 112);
    ctx.strokeStyle = 'rgba(232,108,168,0.6)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.68)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextureSet(maxAnisotropy = 4): ProceduralTextureSet {
  const concrete = createConcreteMaps(256, maxAnisotropy);
  const metal = createMetalMaps(256, maxAnisotropy);
  const contactShadow = createContactShadow();
  const crackDecal = createCrackDecal();
  const scorchDecal = createScorchDecal();
  const charmRingDecal = createCharmRingDecal();
  const particleSoft = createSoftParticleTexture();

  return {
    concreteAlbedo: concrete.albedo,
    concreteNormal: concrete.normal,
    concreteRoughness: concrete.roughness,
    metalAlbedo: metal.albedo,
    metalNormal: metal.normal,
    metalRoughness: metal.roughness,
    contactShadow,
    crackDecal,
    scorchDecal,
    charmRingDecal,
    particleSoft,
    dispose() {
      concrete.albedo.dispose();
      concrete.normal.dispose();
      concrete.roughness.dispose();
      metal.albedo.dispose();
      metal.normal.dispose();
      metal.roughness.dispose();
      contactShadow.dispose();
      crackDecal.dispose();
      scorchDecal.dispose();
      charmRingDecal.dispose();
      particleSoft.dispose();
    },
  };
}
