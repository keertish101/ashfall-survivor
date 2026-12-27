/**
 * Composite Multi-Part Articulated Rigs faithfully matching attached character references:
 * - Keero (image_e98460e8.png): shirtless scarred muscular V-taper brawler, painted X chest scars,
 *   chest hair, stern bearded-stubble face, double dark buns with silver streak, blue knotted sash,
 *   red-wrapped hip blade, wrapped wooden club, olive pants.
 * - Annu (image_b0fa20a9.png): gothic witch with curved bent witch hat & crimson inner brim,
 *   flowing layered silver-lavender hair with violet tips, anime crimson-rose eyes, laced corset,
 *   white ruffled mini-skirt hem, flared bat-wing split coat tails with diamond charms,
 *   garter thigh-high stockings & heeled gothic boots.
 * - Shambler (image_d0286b3c.png): hunched yellow-green zombie with bulging white eyes,
 *   gaping toothy mouth, prominent ears, stitched skull, ragged gray shirt, dark cropped pants,
 *   outstretched bony claw hands & oversized bare feet.
 */
import * as THREE from 'three';
import type { CharacterId, EnemyArchetypeId } from './config';

export interface HeroRig {
  id: CharacterId;
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  cloth?: THREE.Group;
  shieldMesh: THREE.Mesh;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  setHitFlash: (amount: number) => void;
  updatePose: (
    dt: number,
    elapsed: number,
    speedNorm: number,
    stridePhase: number,
    superActiveRatio: number
  ) => void;
  dispose: () => void;
}

export interface EnemyRig {
  archetype: EnemyArchetypeId;
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  heartEyes: THREE.Group;
  eliteRing: THREE.Mesh;
  eliteMat: THREE.MeshBasicMaterial;
  flashMaterials: THREE.MeshStandardMaterial[];
  baseScale: number;
  updateGait: (
    elapsed: number,
    speed: number,
    charmed: boolean,
    hitFlash: number,
    dissolve: number,
    eliteColorHex: number | null,
    statusTintHex: number | null
  ) => void;
  dispose: () => void;
}

export interface ModelSwapHook {
  loadHeroGlb?: (id: CharacterId) => Promise<THREE.Group | null>;
}

const swapHooks: ModelSwapHook = {};

export function registerExternalModelSwapHook(hook: ModelSwapHook): void {
  Object.assign(swapHooks, hook);
}

export function getExternalModelSwapHook(): ModelSwapHook {
  return swapHooks;
}

// ===== Procedural Reference-Faithful Character Textures =====

function makeCanvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createKeeroTorsoTexture(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    // Rich tanned rugged skin base so lights never blow out muscle anatomy
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#a8724e');
    grad.addColorStop(0.45, '#966140');
    grad.addColorStop(1, '#7d4d31');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Painted front muscle shading (center U = 0.5 for Cylinder/Lathe front)
    ctx.fillStyle = 'rgba(84,48,30,0.22)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.34, 46, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    // Pec highlights
    ctx.fillStyle = 'rgba(242,198,162,0.28)';
    ctx.beginPath();
    ctx.ellipse(w * 0.41, h * 0.31, 22, 16, -0.1, 0, Math.PI * 2);
    ctx.ellipse(w * 0.59, h * 0.31, 22, 16, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Subtle chest & lower stomach hair stippling
    ctx.strokeStyle = 'rgba(72,48,34,0.42)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 65; i++) {
      const rx = w * (0.34 + ((i * 37) % 100) / 310);
      const ry = h * (0.24 + ((i * 53) % 100) / 560);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + ((i % 3) - 1) * 3, ry + 5);
      ctx.stroke();
    }
    for (let i = 0; i < 36; i++) {
      const rx = w * (0.42 + ((i * 29) % 100) / 620);
      const ry = h * (0.64 + ((i * 41) % 100) / 480);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + ((i % 3) - 1) * 2.5, ry + 5);
      ctx.stroke();
    }

    // Iconic X-shaped deep chest scars
    const drawScar = (x1: number, y1: number, x2: number, y2: number, width: number) => {
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#5c281c';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(235,190,155,0.45)';
      ctx.lineWidth = Math.max(1, width * 0.35);
      ctx.beginPath();
      ctx.moveTo(x1 + 2.2, y1 + 1);
      ctx.lineTo(x2 + 2.2, y2 + 1);
      ctx.stroke();
    };
    drawScar(w * 0.33, h * 0.14, w * 0.67, h * 0.72, 4.8);
    drawScar(w * 0.67, h * 0.14, w * 0.33, h * 0.72, 4.8);
    drawScar(w * 0.36, h * 0.16, w * 0.62, h * 0.66, 2.2);
    drawScar(w * 0.64, h * 0.16, w * 0.38, h * 0.66, 2.2);
    // Side rib scar slashes
    drawScar(w * 0.28, h * 0.48, w * 0.38, h * 0.60, 2.4);
    drawScar(w * 0.72, h * 0.48, w * 0.62, h * 0.60, 2.4);

    // Subtle pec line & nipples
    ctx.fillStyle = '#8b513d';
    ctx.beginPath();
    ctx.arc(w * 0.38, h * 0.36, 3.6, 0, Math.PI * 2);
    ctx.arc(w * 0.62, h * 0.36, 3.6, 0, Math.PI * 2);
    ctx.fill();
  });
}

function createKeeroFaceTexture(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#bf8964';
    ctx.fillRect(0, 0, w, h);

    // Rugged blue-gray stubble jaw matching reference
    const beard = ctx.createLinearGradient(0, h * 0.56, 0, h * 0.92);
    beard.addColorStop(0, 'rgba(84,82,82,0.0)');
    beard.addColorStop(0.28, 'rgba(82,80,78,0.68)');
    beard.addColorStop(1, 'rgba(66,64,62,0.88)');
    ctx.fillStyle = beard;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.75, 52, 46, 0, 0, Math.PI * 2);
    ctx.fill();

    // Thick furrowed dark brows
    ctx.fillStyle = '#1b1817';
    ctx.beginPath();
    ctx.moveTo(w * 0.33, h * 0.40);
    ctx.lineTo(w * 0.47, h * 0.44);
    ctx.lineTo(w * 0.46, h * 0.475);
    ctx.lineTo(w * 0.32, h * 0.435);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.67, h * 0.40);
    ctx.lineTo(w * 0.53, h * 0.44);
    ctx.lineTo(w * 0.54, h * 0.475);
    ctx.lineTo(w * 0.68, h * 0.435);
    ctx.closePath();
    ctx.fill();

    // Deep-set fierce eyes
    ctx.fillStyle = '#241510';
    ctx.beginPath();
    ctx.ellipse(w * 0.41, h * 0.49, 7, 4.2, 0.12, 0, Math.PI * 2);
    ctx.ellipse(w * 0.59, h * 0.49, 7, 4.2, -0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5a36b';
    ctx.beginPath();
    ctx.arc(w * 0.415, h * 0.49, 2.2, 0, Math.PI * 2);
    ctx.arc(w * 0.585, h * 0.49, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Cheek scar & stern frown mouth
    ctx.strokeStyle = '#6c2e20';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(w * 0.62, h * 0.52);
    ctx.lineTo(w * 0.68, h * 0.65);
    ctx.stroke();

    ctx.strokeStyle = '#3b241d';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(w * 0.44, h * 0.69);
    ctx.quadraticCurveTo(w * 0.5, h * 0.665, w * 0.56, h * 0.69);
    ctx.stroke();
  });
}

function createAnnuFaceTexture(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    // Soft warm porcelain anime skin (avoids harsh white glare under lights)
    ctx.fillStyle = '#e8cbc3';
    ctx.fillRect(0, 0, w, h);

    // Subtle soft forehead shadow beneath hat brim & bangs
    const fore = ctx.createLinearGradient(0, h * 0.14, 0, h * 0.44);
    fore.addColorStop(0, 'rgba(72,50,74,0.46)');
    fore.addColorStop(1, 'rgba(72,50,74,0)');
    ctx.fillStyle = fore;
    ctx.fillRect(0, 0, w, h * 0.44);

    // Delicate rosy cheek blush
    ctx.fillStyle = 'rgba(214,102,138,0.28)';
    ctx.beginPath();
    ctx.ellipse(w * 0.36, h * 0.62, 16, 7.5, 0, 0, Math.PI * 2);
    ctx.ellipse(w * 0.64, h * 0.62, 16, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Large expressive crimson-rose anime eyes matching image_b0fa20a9.png
    const drawEye = (cx: number, cy: number, flip: number) => {
      // Soft dark upper eyelid shadow
      ctx.fillStyle = 'rgba(42,20,38,0.22)';
      ctx.beginPath();
      ctx.ellipse(cx, cy - 8, 18, 9, flip * -0.06, Math.PI, Math.PI * 2);
      ctx.fill();
      // Crisp white sclera
      ctx.fillStyle = '#fcf5f7';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1, 16, 12.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Deep crimson-rose iris gradient
      const ig = ctx.createLinearGradient(0, cy - 11, 0, cy + 14);
      ig.addColorStop(0, '#3a0e24');
      ig.addColorStop(0.45, '#9e2654');
      ig.addColorStop(0.85, '#e0588d');
      ig.addColorStop(1, '#f7a8c9');
      ctx.fillStyle = ig;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2, 11.2, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Dark pupil
      ctx.fillStyle = '#1f0614';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 1.5, 5.2, 5.8, 0, 0, Math.PI * 2);
      ctx.fill();
      // Bright dual catchlights
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx - 4.5, cy - 3.2, 3.6, 0, Math.PI * 2);
      ctx.arc(cx + 4.4, cy + 5.8, 1.9, 0, Math.PI * 2);
      ctx.fill();
      // Bold curved dark upper eyelash + slight wing
      ctx.strokeStyle = '#18101c';
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy + 5, 16.5, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      // Subtle lower lash line
      ctx.strokeStyle = 'rgba(48,24,42,0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 13, Math.PI * 0.25, Math.PI * 0.75);
      ctx.stroke();
      // Delicate dark thin eyebrow
      ctx.strokeStyle = '#382a3e';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 16);
      ctx.quadraticCurveTo(cx, cy - 19, cx + 12, cy - 15);
      ctx.stroke();
    };
    drawEye(w * 0.40, h * 0.52, 1);
    drawEye(w * 0.60, h * 0.52, -1);

    // Subtle nose highlight dot
    ctx.fillStyle = 'rgba(176,118,112,0.45)';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.615, 2.0, 0, Math.PI * 2);
    ctx.fill();

    // Delicate composed gothic lips
    ctx.strokeStyle = '#994d5f';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.465, h * 0.70);
    ctx.quadraticCurveTo(w * 0.5, h * 0.715, w * 0.535, h * 0.70);
    ctx.stroke();
  });
}

function createAnnuHairTexture(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    // Rich silky silver-lavender fading smoothly to dark dusky violet & subtle plum tips
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#857d96');
    g.addColorStop(0.32, '#6c637e');
    g.addColorStop(0.68, '#413752');
    g.addColorStop(0.92, '#5c3363');
    g.addColorStop(1, '#392647');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Soft silky anime sheen band & subtle strands (no harsh striping)
    const sheen = ctx.createLinearGradient(0, h * 0.22, 0, h * 0.34);
    sheen.addColorStop(0, 'rgba(220,214,235,0)');
    sheen.addColorStop(0.5, 'rgba(220,214,235,0.22)');
    sheen.addColorStop(1, 'rgba(220,214,235,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, h * 0.22, w, h * 0.12);

    ctx.strokeStyle = 'rgba(210,204,225,0.12)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 24; i++) {
      const x = (i / 24) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + Math.sin(i * 0.9) * 6, h * 0.5, x + Math.cos(i * 0.5) * 5, h);
      ctx.stroke();
    }
  });
}

function createAnnuCorsetTexture(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    // Sleek charcoal-obsidian gothic corset matching reference
    ctx.fillStyle = '#14121b';
    ctx.fillRect(0, 0, w, h);
    // Subtle deep plum side boning seams
    ctx.fillStyle = '#2d1323';
    ctx.fillRect(w * 0.28, h * 0.18, w * 0.08, h * 0.78);
    ctx.fillRect(w * 0.64, h * 0.18, w * 0.08, h * 0.78);
    // Subtle satin vertical ribs
    ctx.strokeStyle = 'rgba(130,115,148,0.26)';
    ctx.lineWidth = 2;
    for (const rx of [0.37, 0.42, 0.58, 0.63]) {
      ctx.beginPath();
      ctx.moveTo(w * rx, h * 0.12);
      ctx.lineTo(w * rx, h * 0.96);
      ctx.stroke();
    }
    // Fine crimson-rose front corset lacing
    ctx.strokeStyle = '#9e3e63';
    ctx.lineWidth = 2.6;
    for (let y = 52; y < 218; y += 28) {
      ctx.beginPath();
      ctx.moveTo(w * 0.44, y);
      ctx.lineTo(w * 0.56, y + 18);
      ctx.moveTo(w * 0.56, y);
      ctx.lineTo(w * 0.44, y + 18);
      ctx.stroke();
    }
    // Delicate silver-white lace trim along top sweetheart neckline
    ctx.fillStyle = '#d4cedb';
    ctx.fillRect(0, 0, w, 12);
    ctx.fillStyle = '#14121b';
    for (let x = 8; x < w; x += 18) {
      ctx.beginPath();
      ctx.arc(x, 12, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function createZombieFaceTexture(): THREE.CanvasTexture {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    // Yellow-green comic-realistic skin matching image_d0286b3c.png
    ctx.fillStyle = '#b4c452';
    ctx.fillRect(0, 0, w, h);

    // Subtle olive skull shadow & stitches
    ctx.fillStyle = 'rgba(70,82,28,0.28)';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.16, 78, 38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1b1f10';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(w * 0.25, h * 0.26);
    ctx.lineTo(w * 0.38, h * 0.22);
    ctx.moveTo(w * 0.29, h * 0.20);
    ctx.lineTo(w * 0.31, h * 0.28);
    ctx.stroke();

    // HUGE bulging expressive yellow-white eyes with heavy black outlines!
    const drawBigEye = (cx: number, cy: number, rx: number, ry: number) => {
      ctx.fillStyle = '#faf8d4';
      ctx.strokeStyle = '#14170c';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#14170c';
      ctx.beginPath();
      ctx.arc(cx + 3, cy + 2, 4.5, 0, Math.PI * 2);
      ctx.fill();
    };
    drawBigEye(w * 0.39, h * 0.44, 22, 24);
    drawBigEye(w * 0.62, h * 0.45, 19, 21);

    // Wide gaping dark toothy mouth with red gums & crooked white teeth
    ctx.fillStyle = '#2a1118';
    ctx.strokeStyle = '#14170c';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.72, 34, 20, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f5f2e6';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(w * 0.40 + i * 8.5, h * 0.64, 6.5, 10);
    }
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(w * 0.42 + i * 9, h * 0.74, 6, 8);
    }
  });
}

let sharedRefTextures: {
  keeroTorso: THREE.CanvasTexture;
  keeroFace: THREE.CanvasTexture;
  annuFace: THREE.CanvasTexture;
  annuHair: THREE.CanvasTexture;
  annuCorset: THREE.CanvasTexture;
  zombieFace: THREE.CanvasTexture;
} | null = null;

function getRefTextures() {
  if (!sharedRefTextures) {
    sharedRefTextures = {
      keeroTorso: createKeeroTorsoTexture(),
      keeroFace: createKeeroFaceTexture(),
      annuFace: createAnnuFaceTexture(),
      annuHair: createAnnuHairTexture(),
      annuCorset: createAnnuCorsetTexture(),
      zombieFace: createZombieFaceTexture(),
    };
  }
  return sharedRefTextures;
}

function createFresnelShieldMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uIntensity: { value: 0.25 },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uIntensity;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(viewDir, vNormalWorld), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 3.0);
        float scan = 0.74 + 0.26 * sin(vWorldPos.y * 9.0 - uTime * 3.8);
        float alpha = fresnel * uIntensity * scan;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * (1.2 + fresnel), clamp(alpha, 0.0, 0.72));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

function applySkinRimShader(mat: THREE.MeshStandardMaterial, rimColorHex: number, rimStrength = 0.28): void {
  const rimCol = new THREE.Color(rimColorHex);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.fragmentShader =
      `uniform vec3 uRimColor;\nuniform float uRimStrength;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        vec3 _viewDir = normalize(vViewPosition);
        float _rim = pow(1.0 - clamp(abs(dot(_viewDir, normal)), 0.0, 1.0), 3.2);
        gl_FragColor.rgb += uRimColor * _rim * uRimStrength;
        #include <dithering_fragment>
        `
      );
  };
}

function track<B extends THREE.BufferGeometry | THREE.Material, U extends B>(list: B[], item: U): U {
  list.push(item);
  return item;
}

/**
 * KEERO — Reference-faithful muscular scarred brawler (image_e98460e8.png).
 */
export function buildKeeroRig(contactShadowTex: THREE.Texture): HeroRig {
  const tex = getRefTextures();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shadowGeo = track(geometries, new THREE.PlaneGeometry(2.7, 2.7));
  const shadowMat = track(
    materials,
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  root.add(shadowMesh);

  const skinMat = track(materials, new THREE.MeshStandardMaterial({ color: 0xa26d4b, roughness: 0.78, metalness: 0.02 }));
  applySkinRimShader(skinMat, 0xd88c5c, 0.14);
  const torsoMat = track(
    materials,
    new THREE.MeshStandardMaterial({ map: tex.keeroTorso, roughness: 0.78, metalness: 0.02 })
  );
  applySkinRimShader(torsoMat, 0xd88c5c, 0.14);
  const faceMat = track(
    materials,
    new THREE.MeshStandardMaterial({ map: tex.keeroFace, roughness: 0.76, metalness: 0.02 })
  );
  const scarMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x5c281c, roughness: 0.72, metalness: 0.02 }));
  const hairMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x1e1b1a, roughness: 0.68, metalness: 0.08 }));
  const silverHairMat = track(materials, new THREE.MeshStandardMaterial({ color: 0xc2c6cf, roughness: 0.48, metalness: 0.16 }));
  const sashMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x183d59, roughness: 0.78, metalness: 0.06, side: THREE.DoubleSide }));
  const pantsMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x453d24, roughness: 0.86, metalness: 0.04 }));
  const wrapMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x544032, roughness: 0.9, metalness: 0.04 }));
  const redWrapMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x7e251e, roughness: 0.75, metalness: 0.08 }));
  const woodMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x4a2f21, roughness: 0.86, metalness: 0.04 }));

  // Sculpted broad muscular shirtless V-taper torso with painted X-scars & muscle shading
  const torsoProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.32, 0.05),
    new THREE.Vector2(0.34, 0.26),
    new THREE.Vector2(0.46, 0.50),
    new THREE.Vector2(0.64, 0.78),
    new THREE.Vector2(0.58, 0.94),
    new THREE.Vector2(0.28, 1.04),
    new THREE.Vector2(0.01, 1.06),
  ];
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.02, 0);
  body.add(torsoGroup);

  const torsoGeo = track(geometries, new THREE.LatheGeometry(torsoProfile, 18));
  // Align LatheGeometry front seam cleanly so U=0.5 faces +Z toward viewer
  torsoGeo.rotateY(Math.PI);
  const torsoMesh = new THREE.Mesh(torsoGeo, torsoMat);
  torsoMesh.scale.set(1.18, 1.04, 0.78);
  torsoMesh.castShadow = true;
  torsoGroup.add(torsoMesh);

  // Subtle 3D pectoral relief & upper trap slope
  const pecGeo = track(geometries, new THREE.SphereGeometry(0.25, 12, 10));
  const pecL = new THREE.Mesh(pecGeo, skinMat);
  pecL.position.set(-0.22, 0.68, 0.28);
  pecL.scale.set(1.12, 0.78, 0.62);
  torsoGroup.add(pecL);
  const pecR = new THREE.Mesh(pecGeo, skinMat);
  pecR.position.set(0.22, 0.68, 0.28);
  pecR.scale.set(1.12, 0.78, 0.62);
  torsoGroup.add(pecR);

  // Raised 3D X-scar relief right across the chest
  const scarBarGeo = track(geometries, new THREE.BoxGeometry(0.028, 0.76, 0.032));
  const scarA = new THREE.Mesh(scarBarGeo, scarMat);
  scarA.position.set(0, 0.56, 0.415);
  scarA.rotation.z = 0.66;
  torsoGroup.add(scarA);
  const scarB = new THREE.Mesh(scarBarGeo, scarMat);
  scarB.position.set(0, 0.56, 0.415);
  scarB.rotation.z = -0.66;
  torsoGroup.add(scarB);

  // Thick muscular neck + sculpted traps
  const neck = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.155, 0.21, 0.28, 12)), skinMat);
  neck.position.set(0, 1.05, 0.02);
  torsoGroup.add(neck);

  // Deep slate-blue knotted waist sash + flowing ribbon tail + red-wrapped sheathed blade at hip
  const sashRing = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.41, 0.44, 0.22, 16)), sashMat);
  sashRing.position.set(0, 0.1, 0);
  sashRing.scale.set(1.09, 1, 0.85);
  torsoGroup.add(sashRing);

  const clothGroup = new THREE.Group();
  clothGroup.position.set(-0.22, 0.06, 0.34);
  torsoGroup.add(clothGroup);
  const sashTailGeo = track(geometries, new THREE.PlaneGeometry(0.24, 0.68, 2, 3));
  sashTailGeo.translate(0, -0.34, 0);
  const sashTail = new THREE.Mesh(sashTailGeo, sashMat);
  sashTail.rotation.z = -0.34;
  clothGroup.add(sashTail);

  // Red-wrapped sheathed short blade tucked on right hip matching reference
  const sheath = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.055, 0.038, 0.92, 8)), redWrapMat);
  sheath.position.set(0.36, -0.04, 0.18);
  sheath.rotation.set(0.48, 0.15, -0.62);
  torsoGroup.add(sheath);

  // Sculpted rugged head with painted stern brows, eyes, cheek scar & stubble jaw
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.30, 0.06);
  headGroup.rotation.x = 0.06;
  torsoGroup.add(headGroup);

  const headGeo = track(geometries, new THREE.SphereGeometry(0.262, 16, 14));
  // Align texture U=0.5 cleanly to +Z face
  headGeo.rotateY(-Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeo, faceMat);
  headMesh.scale.set(0.88, 1.14, 0.96);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Sculpted sharp nose bridge for realistic profile
  const nose = new THREE.Mesh(track(geometries, new THREE.ConeGeometry(0.04, 0.14, 5)), skinMat);
  nose.rotation.x = Math.PI * 0.44;
  nose.position.set(0, -0.01, 0.245);
  headGroup.add(nose);

  // Dark slicked hair cap + bright silver center streak
  const hairCap = new THREE.Mesh(
    track(geometries, new THREE.SphereGeometry(0.278, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    hairMat
  );
  hairCap.rotation.x = -0.22;
  hairCap.position.set(0, 0.05, -0.025);
  headGroup.add(hairCap);

  const streak = new THREE.Mesh(track(geometries, new THREE.BoxGeometry(0.058, 0.068, 0.35)), silverHairMat);
  streak.position.set(0, 0.265, 0.02);
  streak.rotation.x = 0.2;
  headGroup.add(streak);

  // Signature DOUBLE hair buns (smaller high topknot + larger lower nape bun)
  const bunTop = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(0.128, 14, 12)), hairMat);
  bunTop.position.set(0, 0.34, -0.15);
  headGroup.add(bunTop);
  const bunLow = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(0.15, 14, 12)), hairMat);
  bunLow.scale.set(0.92, 0.98, 1.32);
  bunLow.position.set(0, 0.02, -0.28);
  headGroup.add(bunLow);

  // Huge muscular scarred bare arms blended naturally into traps + wrist wraps + wooden club
  const shoulderGeo = track(geometries, new THREE.SphereGeometry(0.25, 14, 12));
  const upperArmGeo = track(geometries, new THREE.CylinderGeometry(0.19, 0.155, 0.52, 12));
  const forearmGeo = track(geometries, new THREE.CylinderGeometry(0.168, 0.12, 0.48, 12));
  const fistGeo = track(geometries, new THREE.DodecahedronGeometry(0.145, 1));
  const armScarGeo = track(geometries, new THREE.TorusGeometry(0.175, 0.016, 5, 12, 2.0));

  function buildArm(side: number) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.62, 0.78, 0);
    const sh = new THREE.Mesh(shoulderGeo, skinMat);
    sh.scale.set(1.08, 0.92, 0.88);
    sh.castShadow = true;
    arm.add(sh);
    const upper = new THREE.Mesh(upperArmGeo, skinMat);
    upper.position.set(side * 0.06, -0.25, 0);
    upper.castShadow = true;
    arm.add(upper);
    const sc = new THREE.Mesh(armScarGeo, scarMat);
    sc.position.set(side * 0.08, -0.24, 0.05);
    sc.rotation.set(0.75, 0, side * 0.55);
    arm.add(sc);
    const fore = new THREE.Mesh(forearmGeo, skinMat);
    fore.position.set(side * 0.04, -0.64, 0.08);
    fore.rotation.x = -0.32;
    fore.castShadow = true;
    arm.add(fore);
    const sc2 = new THREE.Mesh(armScarGeo, scarMat);
    sc2.position.set(side * 0.04, -0.58, 0.08);
    sc2.scale.setScalar(0.84);
    sc2.rotation.set(0.4, 0, -side * 0.4);
    arm.add(sc2);
    const wrap = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.132, 0.125, 0.18, 10)), wrapMat);
    wrap.position.set(side * 0.04, -0.76, 0.12);
    wrap.rotation.x = -0.32;
    arm.add(wrap);
    const fist = new THREE.Mesh(fistGeo, skinMat);
    fist.position.set(side * 0.05, -0.88, 0.18);
    arm.add(fist);
    return arm;
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Wrapped wooden war club held in Keero's left fist (matches reference pose!)
  const club = new THREE.Group();
  club.position.set(-0.05, -0.88, 0.22);
  club.rotation.set(0.4, 0, 0.18);
  const shaft = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.065, 0.042, 1.35, 8)), woodMat);
  shaft.position.y = -0.32;
  club.add(shaft);
  const grip = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.054, 0.05, 0.42, 8)), wrapMat);
  grip.position.y = -0.18;
  club.add(grip);
  leftArm.add(club);

  torsoGroup.add(leftArm, rightArm);

  // Fitted dark olive-brown brawler pants + wrapped boots
  const thighGeo = track(geometries, new THREE.CylinderGeometry(0.205, 0.155, 0.58, 12));
  const bootGeo = track(geometries, new THREE.CylinderGeometry(0.152, 0.168, 0.48, 12));
  const footGeo = track(geometries, new THREE.CapsuleGeometry(0.11, 0.2, 4, 8));

  function buildLeg(side: number) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.24, 1.04, 0);
    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.position.set(0, -0.29, 0);
    thigh.castShadow = true;
    leg.add(thigh);
    const shin = new THREE.Mesh(bootGeo, wrapMat);
    shin.position.set(0, -0.72, 0.02);
    shin.castShadow = true;
    leg.add(shin);
    const foot = new THREE.Mesh(footGeo, wrapMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(0, -0.96, 0.11);
    leg.add(foot);
    return leg;
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  body.add(leftLeg, rightLeg);

  const shieldMat = track(materials, createFresnelShieldMaterial(0xd96b38));
  const shieldMesh = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(1.52, 20, 14)), shieldMat);
  shieldMesh.position.y = 1.25;
  root.add(shieldMesh);

  let currentFlash = 0;
  const white = new THREE.Color(0xffffff);
  const zero = new THREE.Color(0x000000);

  return {
    id: 'keero',
    root,
    body,
    torso: torsoGroup,
    head: headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    cloth: clothGroup,
    shieldMesh,
    materials,
    geometries,
    setHitFlash(amount) {
      currentFlash = Math.max(0, Math.min(1, amount));
      torsoMat.emissive.copy(currentFlash > 0.02 ? white : zero);
      torsoMat.emissiveIntensity = currentFlash * 0.85;
      skinMat.emissive.copy(currentFlash > 0.02 ? white : zero);
      skinMat.emissiveIntensity = currentFlash * 0.85;
    },
    updatePose(dt, elapsed, speedNorm, stridePhase, superActiveRatio) {
      shieldMat.uniforms.uTime.value = elapsed;
      const isSuper = superActiveRatio > 0;
      shieldMat.uniforms.uIntensity.value = isSuper ? 0.82 + Math.sin(elapsed * 18) * 0.18 : 0.09;
      shieldMesh.scale.setScalar(isSuper ? 1.18 + Math.sin(elapsed * 14) * 0.08 : 1.0);

      const swing = Math.sin(stridePhase) * 0.62 * speedNorm;
      leftLeg.rotation.x = swing;
      rightLeg.rotation.x = -swing;

      const bob = Math.abs(Math.sin(stridePhase)) * 0.11 * speedNorm + Math.sin(elapsed * 2.2) * 0.025;
      body.position.y = bob;
      torsoGroup.rotation.x = 0.06 + speedNorm * 0.16;
      torsoGroup.rotation.y = Math.sin(stridePhase) * 0.1 * speedNorm;

      if (isSuper) {
        const slamWave = Math.sin(elapsed * 16.0);
        const inward = 0.52 + Math.max(0, slamWave) * 0.52;
        leftArm.rotation.x = -1.28;
        rightArm.rotation.x = -1.28;
        leftArm.rotation.z = -inward;
        rightArm.rotation.z = inward;
        torsoGroup.rotation.x = -0.14 + Math.max(0, slamWave) * 0.34;
        body.scale.set(1.0 + Math.max(0, slamWave) * 0.08, 1.0 - Math.max(0, slamWave) * 0.06, 1.0);
      } else {
        leftArm.rotation.x = -swing * 0.78 - 0.1;
        rightArm.rotation.x = swing * 0.78 - 0.1;
        leftArm.rotation.z = 0.12;
        rightArm.rotation.z = -0.12;
        body.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 10));
      }

      clothGroup.rotation.x = 0.14 + speedNorm * 0.45 + Math.sin(elapsed * 4.5 + stridePhase) * 0.08;
      if (currentFlash > 0) {
        currentFlash = Math.max(0, currentFlash - dt * 5);
        torsoMat.emissiveIntensity = currentFlash * 0.85;
        skinMat.emissiveIntensity = currentFlash * 0.85;
      }
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * ANNU — Reference-faithful gothic witch (image_b0fa20a9.png).
 */
export function buildAnnuRig(contactShadowTex: THREE.Texture): HeroRig {
  const tex = getRefTextures();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shadowGeo = track(geometries, new THREE.PlaneGeometry(2.5, 2.5));
  const shadowMat = track(
    materials,
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  root.add(shadowMesh);

  const skinMat = track(materials, new THREE.MeshStandardMaterial({ color: 0xe8cbc3, roughness: 0.68, metalness: 0.02 }));
  applySkinRimShader(skinMat, 0xe86ca8, 0.16);
  const faceMat = track(materials, new THREE.MeshStandardMaterial({ map: tex.annuFace, roughness: 0.66, metalness: 0.02 }));
  const dressMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x15131d, roughness: 0.76, metalness: 0.1, side: THREE.DoubleSide }));
  const corsetMat = track(materials, new THREE.MeshStandardMaterial({ map: tex.annuCorset, roughness: 0.68, metalness: 0.14 }));
  const crimsonLiningMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x4d182f, roughness: 0.68, metalness: 0.12, side: THREE.DoubleSide }));
  const ruffleMat = track(materials, new THREE.MeshStandardMaterial({ color: 0xd8dce8, roughness: 0.85, metalness: 0.02 }));
  const hairMat = track(materials, new THREE.MeshStandardMaterial({ map: tex.annuHair, roughness: 0.56, metalness: 0.1, side: THREE.DoubleSide }));
  const bangMat = track(materials, new THREE.MeshStandardMaterial({ color: 0x766c8a, roughness: 0.58, metalness: 0.08, side: THREE.DoubleSide }));
  const charmMat = track(
    materials,
    new THREE.MeshStandardMaterial({ color: 0xe86ca8, emissive: 0xc73e7f, emissiveIntensity: 1.45, roughness: 0.18, metalness: 0.2 })
  );

  // Pale thighs visibly peeking under mini-skirt + garter straps + dark thigh-high stockings + heeled gothic boots
  const thighGeo = track(geometries, new THREE.CylinderGeometry(0.095, 0.076, 0.42, 12));
  const stockingGeo = track(geometries, new THREE.CylinderGeometry(0.076, 0.052, 0.60, 12));
  const garterGeo = track(geometries, new THREE.BoxGeometry(0.02, 0.18, 0.018));
  const bootBowGeo = track(geometries, new THREE.OctahedronGeometry(0.048, 0));

  function buildLeg(side: number) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.135, 1.00, 0);
    const thigh = new THREE.Mesh(thighGeo, skinMat);
    thigh.position.y = -0.18;
    leg.add(thigh);
    const strap = new THREE.Mesh(garterGeo, dressMat);
    strap.position.set(side * 0.01, -0.27, 0.078);
    leg.add(strap);
    const stock = new THREE.Mesh(stockingGeo, dressMat);
    stock.position.y = -0.66;
    leg.add(stock);
    const cuff = new THREE.Mesh(track(geometries, new THREE.TorusGeometry(0.078, 0.014, 6, 14)), dressMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.37;
    leg.add(cuff);
    const heel = new THREE.Mesh(track(geometries, new THREE.BoxGeometry(0.072, 0.09, 0.13)), dressMat);
    heel.position.set(0, -0.94, 0.03);
    leg.add(heel);
    const ankleBow = new THREE.Mesh(bootBowGeo, crimsonLiningMat);
    ankleBow.position.set(0, -0.86, 0.055);
    leg.add(ankleBow);
    return leg;
  }
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  body.add(leftLeg, rightLeg);

  // Higher flared dark pleated mini-skirt exposing bare upper thighs + garters
  const skirtMesh = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.215, 0.46, 0.34, 22)), dressMat);
  skirtMesh.position.y = 1.06;
  skirtMesh.castShadow = true;
  body.add(skirtMesh);

  // Subtle dark slate pleated overlay & delicate white lace hem peeking beneath
  const ruffleGeo = track(geometries, new THREE.SphereGeometry(0.048, 8, 6));
  const ruffleGroup = new THREE.Group();
  ruffleGroup.position.y = 0.89;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const p = new THREE.Mesh(ruffleGeo, ruffleMat);
    p.position.set(Math.cos(ang) * 0.42, 0, Math.sin(ang) * 0.42);
    p.scale.set(1.2, 0.52, 0.9);
    ruffleGroup.add(p);
  }
  body.add(ruffleGroup);

  // Subtle dark crimson waist trim
  const waistTrim = new THREE.Mesh(track(geometries, new THREE.TorusGeometry(0.22, 0.02, 6, 18)), crimsonLiningMat);
  waistTrim.rotation.x = Math.PI / 2;
  waistTrim.position.y = 1.21;
  body.add(waistTrim);

  // Gothic laced corset torso with CONNECTED pale collarbone chest & slender neck (zero floating gap!)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 1.18, 0);
  body.add(torsoGroup);

  const corsetGeo = track(geometries, new THREE.CylinderGeometry(0.205, 0.175, 0.46, 16));
  corsetGeo.rotateY(Math.PI);
  const corset = new THREE.Mesh(corsetGeo, corsetMat);
  corset.scale.set(1.06, 1.0, 0.82);
  corset.position.y = 0.24;
  corset.castShadow = true;
  torsoGroup.add(corset);

  // Connected upper chest / collarbone skin cap seamlessly bridging corset -> neck -> head
  const chestSkin = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.16, 0.20, 0.18, 14)), skinMat);
  chestSkin.scale.set(1.04, 1.0, 0.78);
  chestSkin.position.y = 0.52;
  torsoGroup.add(chestSkin);

  const neck = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.064, 0.078, 0.26, 12)), skinMat);
  neck.position.set(0, 0.67, 0.0);
  torsoGroup.add(neck);

  // Thin dark shoulder straps & gothic choker with glowing crimson diamond charm
  const strapGeo = track(geometries, new THREE.BoxGeometry(0.032, 0.16, 0.028));
  const strapL = new THREE.Mesh(strapGeo, dressMat);
  strapL.position.set(-0.11, 0.52, 0.13);
  strapL.rotation.z = -0.18;
  torsoGroup.add(strapL);
  const strapR = new THREE.Mesh(strapGeo, dressMat);
  strapR.position.set(0.11, 0.52, 0.13);
  strapR.rotation.z = 0.18;
  torsoGroup.add(strapR);

  const choker = new THREE.Mesh(track(geometries, new THREE.TorusGeometry(0.078, 0.016, 6, 14)), dressMat);
  choker.rotation.x = Math.PI / 2;
  choker.position.y = 0.65;
  torsoGroup.add(choker);
  const brooch = new THREE.Mesh(track(geometries, new THREE.OctahedronGeometry(0.044, 0)), charmMat);
  brooch.position.set(0, 0.55, 0.175);
  torsoGroup.add(brooch);

  // Dramatic flared bat-wing split coat tails: OBSIDIAN BLACK outside + DEEP PLUM inner lining + diamond tips
  const clothGroup = new THREE.Group();
  clothGroup.position.set(0, 0.16, -0.14);
  torsoGroup.add(clothGroup);

  const tailShape = new THREE.Shape();
  tailShape.moveTo(0.08, 0.08);
  tailShape.lineTo(0.46, -0.10);
  tailShape.lineTo(0.84, -1.04);
  tailShape.lineTo(0.56, -0.78);
  tailShape.lineTo(0.38, -1.12);
  tailShape.lineTo(0.20, -0.74);
  tailShape.lineTo(0.08, -0.34);
  tailShape.closePath();
  const tailGeo = track(geometries, new THREE.ShapeGeometry(tailShape));
  const gemTipGeo = track(geometries, new THREE.OctahedronGeometry(0.042, 0));

  function buildWingTail(side: number) {
    const gTail = new THREE.Group();
    const outer = new THREE.Mesh(tailGeo, dressMat);
    outer.scale.x = side;
    outer.position.z = -0.01;
    gTail.add(outer);
    const inner = new THREE.Mesh(tailGeo, crimsonLiningMat);
    inner.scale.set(side * 0.96, 0.98, 1);
    inner.position.z = 0.008;
    gTail.add(inner);
    const tip = new THREE.Mesh(gemTipGeo, charmMat);
    tip.position.set(side * 0.80, -1.10, -0.02);
    gTail.add(tip);
    gTail.rotation.y = side * 0.34;
    return gTail;
  }
  clothGroup.add(buildWingTail(1), buildWingTail(-1));

  // Normalize ShapeGeometry UVs helper so textures map cleanly 0..1 with zero stretching
  function normalizeShapeUV(geo: THREE.BufferGeometry) {
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const sx = Math.max(0.001, box.max.x - box.min.x);
    const sy = Math.max(0.001, box.max.y - box.min.y);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) - box.min.x) / sx, (pos.getY(i) - box.min.y) / sy);
    }
    uv.needsUpdate = true;
  }

  // Sweeping layered curved silver-lavender back hair locks (replaces flat triangle cape!)
  const hairBackGroup = new THREE.Group();
  hairBackGroup.position.set(0, 0.82, -0.16);
  torsoGroup.add(hairBackGroup);

  const lockShape = new THREE.Shape();
  lockShape.moveTo(-0.18, 0.08);
  lockShape.quadraticCurveTo(0.20, 0.05, 0.28, -0.25);
  lockShape.quadraticCurveTo(0.38, -0.62, 0.56, -0.96);
  lockShape.quadraticCurveTo(0.24, -0.78, 0.14, -1.12);
  lockShape.quadraticCurveTo(0.0, -0.74, -0.12, -1.04);
  lockShape.quadraticCurveTo(-0.22, -0.58, -0.18, 0.08);
  const lockGeo = track(geometries, new THREE.ShapeGeometry(lockShape));
  normalizeShapeUV(lockGeo);

  const centerHairShape = new THREE.Shape();
  centerHairShape.moveTo(-0.26, 0.08);
  centerHairShape.lineTo(0.26, 0.08);
  centerHairShape.quadraticCurveTo(0.38, -0.45, 0.24, -1.02);
  centerHairShape.quadraticCurveTo(0.08, -0.78, 0.0, -1.14);
  centerHairShape.quadraticCurveTo(-0.08, -0.78, -0.24, -1.02);
  centerHairShape.quadraticCurveTo(-0.38, -0.45, -0.26, 0.08);
  const centerHairGeo = track(geometries, new THREE.ShapeGeometry(centerHairShape));
  normalizeShapeUV(centerHairGeo);

  const hairCenter = new THREE.Mesh(centerHairGeo, hairMat);
  hairBackGroup.add(hairCenter);
  const hairLockR = new THREE.Mesh(lockGeo, hairMat);
  hairLockR.position.set(0.18, -0.02, 0.03);
  hairLockR.rotation.z = 0.22;
  hairLockR.rotation.y = -0.24;
  hairBackGroup.add(hairLockR);
  const hairLockL = new THREE.Mesh(lockGeo, hairMat);
  hairLockL.scale.x = -1;
  hairLockL.position.set(-0.18, -0.02, 0.03);
  hairLockL.rotation.z = -0.22;
  hairLockL.rotation.y = 0.24;
  hairBackGroup.add(hairLockL);

  // Outer curled flowing wisps matching reference silhouette
  const wispR = new THREE.Mesh(lockGeo, hairMat);
  wispR.scale.set(0.75, 0.86, 1);
  wispR.position.set(0.30, -0.10, -0.03);
  wispR.rotation.z = 0.52;
  hairBackGroup.add(wispR);
  const wispL = new THREE.Mesh(lockGeo, hairMat);
  wispL.scale.set(-0.75, 0.86, 1);
  wispL.position.set(-0.30, -0.10, -0.03);
  wispL.rotation.z = -0.52;
  hairBackGroup.add(wispL);

  // Sculpted anime head snugly perched on connected slender neck
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.88, 0.01);
  torsoGroup.add(headGroup);

  const headGeo = track(geometries, new THREE.SphereGeometry(0.215, 16, 14));
  headGeo.rotateY(-Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeo, faceMat);
  headMesh.scale.set(0.96, 1.0, 0.94);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Back hair crown
  const backHair = new THREE.Mesh(
    track(geometries, new THREE.SphereGeometry(0.232, 14, 12, Math.PI, Math.PI)),
    bangMat
  );
  backHair.position.set(0, 0.02, -0.02);
  headGroup.add(backHair);

  // 3D wispy forehead bangs & face-framing cheek locks hugging her porcelain face!
  const bangGeo = track(geometries, new THREE.ConeGeometry(0.055, 0.21, 6));
  bangGeo.rotateX(Math.PI);
  for (const [bx, bz, rz] of [
    [-0.12, 0.175, -0.22],
    [-0.055, 0.195, -0.08],
    [0.0, 0.20, 0.0],
    [0.055, 0.195, 0.08],
    [0.12, 0.175, 0.22],
  ]) {
    const b = new THREE.Mesh(bangGeo, bangMat);
    b.position.set(bx, 0.11, bz);
    b.rotation.z = rz;
    b.scale.set(0.85, 1.0, 0.36);
    headGroup.add(b);
  }
  const cheekLockGeo = track(geometries, new THREE.ConeGeometry(0.058, 0.42, 6));
  cheekLockGeo.rotateX(Math.PI);
  const cheekL = new THREE.Mesh(cheekLockGeo, bangMat);
  cheekL.position.set(-0.20, -0.06, 0.09);
  cheekL.rotation.z = 0.08;
  cheekL.scale.set(0.85, 1.0, 0.52);
  headGroup.add(cheekL);
  const cheekR = new THREE.Mesh(cheekLockGeo, bangMat);
  cheekR.position.set(0.20, -0.06, 0.09);
  cheekR.rotation.z = -0.08;
  cheekR.scale.set(0.85, 1.0, 0.52);
  headGroup.add(cheekR);

  // Wide gothic witch hat cradling her bangs with crisp crimson inner brim
  const brimTop = new THREE.Mesh(track(geometries, new THREE.CylinderGeometry(0.23, 0.64, 0.065, 24)), dressMat);
  brimTop.position.set(0, 0.19, -0.02);
  brimTop.rotation.x = -0.14;
  brimTop.castShadow = true;
  headGroup.add(brimTop);

  const brimUnder = new THREE.Mesh(track(geometries, new THREE.RingGeometry(0.21, 0.63, 24)), crimsonLiningMat);
  brimUnder.rotation.x = Math.PI / 2 - 0.14;
  brimUnder.position.set(0, 0.155, -0.02);
  headGroup.add(brimUnder);

  // Multi-segment crooked curled witch hat crown
  const crownBase = new THREE.Mesh(track(geometries, new THREE.ConeGeometry(0.25, 0.52, 14)), dressMat);
  crownBase.position.set(0, 0.43, -0.07);
  crownBase.rotation.x = -0.22;
  headGroup.add(crownBase);

  const crownTip = new THREE.Mesh(track(geometries, new THREE.ConeGeometry(0.105, 0.42, 10)), dressMat);
  crownTip.position.set(-0.07, 0.72, -0.22);
  crownTip.rotation.set(-0.78, 0, 0.38);
  headGroup.add(crownTip);

  const hatGem = new THREE.Mesh(track(geometries, new THREE.OctahedronGeometry(0.068, 0)), charmMat);
  hatGem.position.set(0, 0.28, 0.22);
  headGroup.add(hatGem);

  // Graceful bare-shouldered arms with black gothic flared cuffs & delicate pale hands
  const armGeo = track(geometries, new THREE.CylinderGeometry(0.048, 0.04, 0.52, 10));
  function buildArm(side: number) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.24, 0.50, 0);
    const shSkin = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(0.056, 8, 6)), skinMat);
    arm.add(shSkin);
    const sleeve = new THREE.Mesh(armGeo, dressMat);
    sleeve.position.y = -0.27;
    arm.add(sleeve);
    const puff = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(0.076, 8, 6)), dressMat);
    puff.position.y = -0.10;
    puff.scale.set(1.05, 0.82, 0.95);
    arm.add(puff);
    const cuff = new THREE.Mesh(track(geometries, new THREE.ConeGeometry(0.095, 0.16, 10)), dressMat);
    cuff.position.y = -0.45;
    arm.add(cuff);
    const hand = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(0.044, 8, 6)), skinMat);
    hand.scale.set(0.82, 1.35, 0.58);
    hand.position.y = -0.56;
    arm.add(hand);
    return arm;
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  torsoGroup.add(leftArm, rightArm);

  const shieldMat = track(materials, createFresnelShieldMaterial(0xe86ca8));
  const shieldMesh = new THREE.Mesh(track(geometries, new THREE.SphereGeometry(1.48, 20, 14)), shieldMat);
  shieldMesh.position.y = 1.24;
  root.add(shieldMesh);

  let currentFlash = 0;
  const white = new THREE.Color(0xffffff);
  const zero = new THREE.Color(0x000000);

  return {
    id: 'annu',
    root,
    body,
    torso: torsoGroup,
    head: headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    cloth: clothGroup,
    shieldMesh,
    materials,
    geometries,
    setHitFlash(amount) {
      currentFlash = Math.max(0, Math.min(1, amount));
      skinMat.emissive.copy(currentFlash > 0.02 ? white : zero);
      skinMat.emissiveIntensity = currentFlash * 0.85;
    },
    updatePose(dt, elapsed, speedNorm, stridePhase, superActiveRatio) {
      shieldMat.uniforms.uTime.value = elapsed;
      const isSuper = superActiveRatio > 0;
      shieldMat.uniforms.uIntensity.value = isSuper ? 0.88 + Math.sin(elapsed * 8) * 0.2 : 0.12;
      shieldMesh.scale.setScalar(isSuper ? 1.24 + Math.sin(elapsed * 6) * 0.09 : 1.0);

      // Floating-step glide
      body.position.y = 0.14 + Math.sin(elapsed * 3.1) * 0.09 + speedNorm * 0.07;
      torsoGroup.rotation.x = 0.04 + speedNorm * 0.18;
      torsoGroup.rotation.z = Math.sin(elapsed * 2.1) * 0.03;
      leftLeg.rotation.x = 0.12 + Math.sin(elapsed * 2.4) * 0.06;
      rightLeg.rotation.x = -0.14 - Math.sin(elapsed * 2.4) * 0.06;
      clothGroup.rotation.x = 0.16 + speedNorm * 0.56 + Math.sin(elapsed * 4.2) * 0.08;
      hairBackGroup.rotation.x = 0.14 + speedNorm * 0.44 + Math.sin(elapsed * 3.8 + 0.8) * 0.07;

      if (isSuper) {
        rightArm.rotation.x = -1.12 + Math.sin(elapsed * 6) * 0.14;
        leftArm.rotation.x = -1.04 + Math.cos(elapsed * 5) * 0.14;
        leftArm.rotation.z = -0.58;
        rightArm.rotation.z = 0.58;
      } else {
        rightArm.rotation.x = -0.1 + Math.sin(stridePhase) * 0.16 * speedNorm;
        leftArm.rotation.x = -0.1 - Math.sin(stridePhase) * 0.16 * speedNorm;
        // Graceful outward floating gothic mage pose matching reference silhouette
        leftArm.rotation.z = -0.34;
        rightArm.rotation.z = 0.34;
      }

      if (currentFlash > 0) {
        currentFlash = Math.max(0, currentFlash - dt * 5);
        skinMat.emissiveIntensity = currentFlash * 0.85;
      }
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

// ===== Shared Enemy Geometries =====

let sharedEnemyGeos: {
  shadow: THREE.PlaneGeometry;
  ring: THREE.RingGeometry;
  torso: THREE.CylinderGeometry;
  head: THREE.SphereGeometry;
  ear: THREE.SphereGeometry;
  arm: THREE.CylinderGeometry;
  claw: THREE.BoxGeometry;
  leg: THREE.CylinderGeometry;
  foot: THREE.CapsuleGeometry;
  eyeHeart: THREE.OctahedronGeometry;
  horn: THREE.ConeGeometry;
  sac: THREE.SphereGeometry;
} | null = null;

function getEnemyGeos() {
  if (!sharedEnemyGeos) {
    const headGeo = new THREE.SphereGeometry(0.28, 12, 10);
    headGeo.rotateY(-Math.PI / 2);
    sharedEnemyGeos = {
      shadow: new THREE.PlaneGeometry(1.9, 1.9),
      ring: new THREE.RingGeometry(0.95, 1.25, 24),
      torso: new THREE.CylinderGeometry(0.32, 0.26, 0.86, 10),
      head: headGeo,
      ear: new THREE.SphereGeometry(0.085, 8, 6),
      arm: new THREE.CylinderGeometry(0.068, 0.048, 0.78, 8),
      claw: new THREE.BoxGeometry(0.11, 0.06, 0.2),
      leg: new THREE.CylinderGeometry(0.105, 0.082, 0.62, 8),
      foot: new THREE.CapsuleGeometry(0.095, 0.2, 4, 6),
      eyeHeart: new THREE.OctahedronGeometry(0.072, 0),
      horn: new THREE.ConeGeometry(0.12, 0.45, 7),
      sac: new THREE.SphereGeometry(0.28, 10, 8),
    };
    sharedEnemyGeos.shadow.rotateX(-Math.PI / 2);
    sharedEnemyGeos.ring.rotateX(-Math.PI / 2);
    sharedEnemyGeos.foot.rotateX(Math.PI / 2);
  }
  return sharedEnemyGeos;
}

/**
 * Articulated Enemy Rig with reference-faithful Shambler (image_d0286b3c.png).
 */
export function buildEnemyRig(
  archetype: EnemyArchetypeId,
  contactShadowTex: THREE.Texture,
  scale = 1.0
): EnemyRig {
  const g = getEnemyGeos();
  const tex = getRefTextures();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: archetype === 'boss' ? 0.72 : 0.48,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const shadow = new THREE.Mesh(g.shadow, shadowMat);
  shadow.position.y = 0.025;
  root.add(shadow);

  const eliteMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const eliteRing = new THREE.Mesh(g.ring, eliteMat);
  eliteRing.position.y = 0.06;
  eliteRing.visible = false;
  root.add(eliteRing);

  const palette = {
    shambler: { skin: 0xb4c452, shirt: 0x767c7a, pants: 0x3b4450 }, // Matches image_d0286b3c.png
    sprinter: { skin: 0x995d47, shirt: 0x382825, pants: 0x241d1c },
    brute: { skin: 0x5c665f, shirt: 0x323740, pants: 0x24262b },
    spitter: { skin: 0x6d9948, shirt: 0x2f3b2e, pants: 0x1e241f },
    stalker: { skin: 0x5d456b, shirt: 0x211b29, pants: 0x1a1521 },
    boss: { skin: 0x3a2024, shirt: 0x21191d, pants: 0x181316 },
  }[archetype];

  const skinMat = new THREE.MeshStandardMaterial({ color: palette.skin, roughness: 0.78, metalness: 0.04 });
  const headMat =
    archetype === 'shambler'
      ? new THREE.MeshStandardMaterial({ map: tex.zombieFace, roughness: 0.78, metalness: 0.02 })
      : skinMat;
  const shirtMat = new THREE.MeshStandardMaterial({ color: palette.shirt, roughness: 0.9, metalness: 0.04 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: palette.pants, roughness: 0.92, metalness: 0.04 });
  const eyeHeartMat = new THREE.MeshBasicMaterial({ color: 0xff6eb8 });

  const torso = new THREE.Mesh(g.torso, shirtMat);
  torso.position.y = archetype === 'stalker' ? 0.52 : 1.02;
  if (archetype === 'brute') torso.scale.set(1.42, 1.12, 1.28);
  if (archetype === 'boss') torso.scale.set(1.5, 1.25, 1.32);
  torso.castShadow = archetype === 'boss' || archetype === 'brute';
  body.add(torso);

  if (archetype === 'spitter') {
    const sac = new THREE.Mesh(
      g.sac,
      new THREE.MeshStandardMaterial({ color: 0x86e04c, emissive: 0x52c42a, emissiveIntensity: 0.95, roughness: 0.25 })
    );
    sac.position.set(0, 1.12, -0.32);
    body.add(sac);
  }

  const head = new THREE.Group();
  head.position.set(0, archetype === 'stalker' ? 0.74 : 1.56, archetype === 'stalker' ? 0.42 : 0.14);
  const skull = new THREE.Mesh(g.head, headMat);
  skull.scale.set(archetype === 'shambler' ? 1.16 : 0.96, archetype === 'shambler' ? 1.1 : 1.05, 1.02);
  head.add(skull);

  // Prominent protruding zombie ears for Shambler matching reference
  if (archetype === 'shambler') {
    const earL = new THREE.Mesh(g.ear, skinMat);
    earL.position.set(-0.32, 0.0, -0.02);
    earL.scale.set(0.6, 1.1, 0.95);
    const earR = new THREE.Mesh(g.ear, skinMat);
    earR.position.set(0.32, 0.0, -0.02);
    earR.scale.set(0.6, 1.1, 0.95);
    head.add(earL, earR);
  }

  if (archetype === 'boss') {
    const hornMat = new THREE.MeshStandardMaterial({ color: 0xc22e3d, emissive: 0x70121c, emissiveIntensity: 0.7, roughness: 0.35 });
    const hL = new THREE.Mesh(g.horn, hornMat);
    hL.position.set(-0.24, 0.24, 0);
    hL.rotation.z = 0.42;
    const hR = new THREE.Mesh(g.horn, hornMat);
    hR.position.set(0.24, 0.24, 0);
    hR.rotation.z = -0.42;
    head.add(hL, hR);
  }

  const heartEyes = new THREE.Group();
  heartEyes.visible = false;
  const hL = new THREE.Mesh(g.eyeHeart, eyeHeartMat);
  hL.position.set(-0.098, 0.04, 0.28);
  hL.scale.set(1.25, 1.05, 0.55);
  const hR = new THREE.Mesh(g.eyeHeart, eyeHeartMat);
  hR.position.set(0.098, 0.04, 0.28);
  hR.scale.set(1.25, 1.05, 0.55);
  heartEyes.add(hL, hR);
  head.add(heartEyes);
  body.add(head);

  const buildEnemyArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(
      archetype === 'brute' || archetype === 'boss' ? side * 0.56 : side * 0.36,
      archetype === 'stalker' ? 0.58 : 1.32,
      0.08
    );
    const upper = new THREE.Mesh(g.arm, skinMat);
    upper.position.y = -0.36;
    arm.add(upper);
    if (archetype === 'shambler') {
      const claw = new THREE.Mesh(g.claw, skinMat);
      claw.position.set(0, -0.76, 0.08);
      claw.rotation.x = 0.45;
      arm.add(claw);
    }
    return arm;
  };
  const leftArm = buildEnemyArm(-1);
  const rightArm = buildEnemyArm(1);
  body.add(leftArm, rightArm);

  const buildEnemyLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.15, archetype === 'stalker' ? 0.44 : 0.64, 0);
    const upper = new THREE.Mesh(g.leg, pantsMat);
    upper.position.y = -0.3;
    leg.add(upper);
    if (archetype === 'shambler') {
      const foot = new THREE.Mesh(g.foot, skinMat);
      foot.position.set(0, -0.58, 0.12);
      foot.scale.set(1.15, 0.9, 1.2);
      leg.add(foot);
    }
    return leg;
  };
  const leftLeg = buildEnemyLeg(-1);
  const rightLeg = buildEnemyLeg(1);
  body.add(leftLeg, rightLeg);

  if (archetype === 'stalker') {
    body.rotation.x = 0.72;
  }

  root.scale.setScalar(scale);

  const white = new THREE.Color(0xffffff);
  const pink = new THREE.Color(0xe86ca8);
  const black = new THREE.Color(0x000000);
  const statusCol = new THREE.Color();

  return {
    archetype,
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    heartEyes,
    eliteRing,
    eliteMat,
    flashMaterials: [skinMat, headMat, shirtMat, pantsMat],
    baseScale: scale,
    updateGait(elapsed, speed, charmed, hitFlash, dissolve, eliteColorHex, statusTintHex) {
      heartEyes.visible = charmed;
      if (eliteColorHex !== null) {
        eliteRing.visible = true;
        eliteMat.color.setHex(eliteColorHex);
        eliteRing.scale.setScalar(1.0 + Math.sin(elapsed * 4.5) * 0.08);
      } else if (archetype === 'boss') {
        eliteRing.visible = true;
        eliteMat.color.setHex(0xc22e3d);
        eliteRing.scale.setScalar(1.2 + Math.sin(elapsed * 3.0) * 0.12);
      } else {
        eliteRing.visible = false;
      }

      if (charmed) {
        body.rotation.z = Math.sin(elapsed * 4.2) * 0.16;
        body.rotation.x = -0.05;
        leftArm.rotation.x = -0.65 + Math.sin(elapsed * 3.6) * 0.25;
        rightArm.rotation.x = -0.65 - Math.sin(elapsed * 3.6) * 0.25;
        skinMat.emissive.copy(pink);
        skinMat.emissiveIntensity = 0.34;
        headMat.emissive.copy(pink);
        headMat.emissiveIntensity = 0.34;
      } else {
        const freq = archetype === 'sprinter' || archetype === 'stalker' ? 9.5 : archetype === 'brute' || archetype === 'boss' ? 3.2 : 4.6;
        const gait = Math.sin(elapsed * freq);
        const lean = archetype === 'sprinter' ? 0.42 : archetype === 'stalker' ? 0.72 : archetype === 'shambler' ? 0.24 : 0.14;
        body.rotation.x = lean;
        body.rotation.z = gait * (archetype === 'shambler' ? 0.14 : 0.07);
        leftLeg.rotation.x = gait * Math.min(0.85, 0.28 + speed * 0.08);
        rightLeg.rotation.x = -gait * Math.min(0.85, 0.28 + speed * 0.08);
        leftArm.rotation.x = (archetype === 'shambler' ? -1.42 : -0.95) + gait * 0.22;
        rightArm.rotation.x = (archetype === 'shambler' ? -1.32 : -0.95) - gait * 0.22;

        if (hitFlash > 0.02) {
          skinMat.emissive.copy(white);
          skinMat.emissiveIntensity = hitFlash * 0.95;
          headMat.emissive.copy(white);
          headMat.emissiveIntensity = hitFlash * 0.9;
          shirtMat.emissive.copy(white);
          shirtMat.emissiveIntensity = hitFlash * 0.75;
        } else if (statusTintHex !== null) {
          statusCol.setHex(statusTintHex);
          skinMat.emissive.copy(statusCol);
          skinMat.emissiveIntensity = 0.38;
          headMat.emissive.copy(statusCol);
          headMat.emissiveIntensity = 0.32;
          shirtMat.emissive.copy(black);
          shirtMat.emissiveIntensity = 0;
        } else {
          skinMat.emissive.copy(black);
          skinMat.emissiveIntensity = 0;
          headMat.emissive.copy(black);
          headMat.emissiveIntensity = 0;
          shirtMat.emissive.copy(black);
          shirtMat.emissiveIntensity = 0;
        }
      }

      const ds = Math.max(0.01, (1 - dissolve * 0.9) * scale);
      root.scale.set(ds, ds * (1 - dissolve * 0.55), ds);
      root.visible = dissolve < 0.98;
    },
    dispose() {
      shadowMat.dispose();
      eliteMat.dispose();
      skinMat.dispose();
      if (headMat !== skinMat) headMat.dispose();
      shirtMat.dispose();
      pantsMat.dispose();
      eyeHeartMat.dispose();
    },
  };
}
