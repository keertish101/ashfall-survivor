/**
 * WebGL2 / Three.js Shader Renderer, Dimetric Tactical Camera, Post-Processing,
 * Pooled Instanced Particles, Pooled Ground Decals, and Dynamic Weather.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  CAMERA_CONFIG,
  POOL_CAPS,
  QUALITY_PROFILES,
  WORLD_CONFIG,
  type QualityProfile,
  type WeatherMode,
} from './config';
import { ObjectPool } from './pool';
import { computeTraumaShake, dampFactor, groundHeightAt } from './rules';
import { createProceduralTextureSet, type ProceduralTextureSet } from './visual_gen';

export interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  age: number;
  life: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

export interface DecalSlot {
  active: boolean;
  kind: 'crack' | 'scorch' | 'charm' | 'toxic' | 'frost';
  age: number;
  life: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseScale: number;
}

export interface ShockwaveRing {
  active: boolean;
  age: number;
  life: number;
  maxRadius: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const ChromaticVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAberration: { value: 0.0 },
    uBloodMoon: { value: 0.0 },
    uLowHp: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uAberration;
    uniform float uBloodMoon;
    uniform float uLowHp;
    varying vec2 vUv;
    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);
      float ab = uAberration * dist * 0.016;

      float r = texture2D(tDiffuse, vUv + dir * ab).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - dir * ab).b;
      vec3 col = vec3(r, g, b);

      // Subtle Blood Moon contrast shift
      vec3 bloodTint = vec3(1.16, 0.84, 0.86);
      col *= mix(vec3(1.0), bloodTint, uBloodMoon * 0.45);

      // Vignette + low HP edge pulse
      float vig = smoothstep(0.42, 0.96, dist);
      col = mix(col, col * vec3(0.32, 0.28, 0.3), vig * (0.62 + uBloodMoon * 0.2));
      col += vec3(0.55, 0.04, 0.08) * vig * uLowHp * 0.55;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Creates the seamless triplanar wet-asphalt wasteland terrain with
 * curving highway, puddles, cracks, ripples, and Blood Moon shift.
 */
function createWastelandTerrain(): { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform> } {
  const size = 280;
  const segs = 112;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeightAt(x, z));
  }
  geo.computeVertexNormals();

  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uWetness: { value: 0.72 },
    uBloodMoon: { value: 0.0 },
    uFogColor: { value: new THREE.Color(0x101319) },
    uFogDensity: { value: 0.011 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
    uSunColor: { value: new THREE.Color(0xffcfa0) },
    uSkyColor: { value: new THREE.Color(0x3a4a63) },
    uHeroPos: { value: new THREE.Vector3(0, 0, 0) },
    uHighwayWidth: { value: WORLD_CONFIG.highwayWidth },
    uPlayableRadius: { value: WORLD_CONFIG.playableRadius },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWetness;
      uniform float uBloodMoon;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uHeroPos;
      uniform float uHighwayWidth;
      uniform float uPlayableRadius;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = m * p * 2.03;
          a *= 0.5;
        }
        return v;
      }

      // Triplanar procedural rock/asphalt grain blending
      float triplanarNoise(vec3 p, vec3 n, float scale) {
        vec3 blend = abs(n);
        blend = pow(blend, vec3(4.0));
        blend /= (blend.x + blend.y + blend.z + 0.0001);
        float nx = fbm(p.yz * scale);
        float ny = fbm(p.xz * scale);
        float nz = fbm(p.xy * scale);
        return nx * blend.x + ny * blend.y + nz * blend.z;
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec2 xz = vWorldPos.xz;

        // Highway mask following curving centerline
        float roadCenter = sin(xz.y * 0.022) * 8.5;
        float dRoad = abs(xz.x - roadCenter);
        float roadMask = 1.0 - smoothstep(uHighwayWidth * 0.44, uHighwayWidth * 0.54, dRoad);
        float shoulderMask = 1.0 - smoothstep(uHighwayWidth * 0.5, uHighwayWidth * 0.72, dRoad);

        // Multi-octave procedural surface variation
        float macro = fbm(xz * 0.055);
        float grit = triplanarNoise(vWorldPos, N, 0.42);
        float micro = noise(xz * 3.1);

        // Slope-based cliff rock mask
        float slope = 1.0 - clamp(N.y, 0.0, 1.0);
        float cliffMask = smoothstep(0.08, 0.34, slope);

        // Base colors: dark wet asphalt, ash dirt, basalt cliff rock
        vec3 asphaltCol = mix(vec3(0.065, 0.072, 0.084), vec3(0.125, 0.132, 0.145), grit * 0.8 + micro * 0.2);
        vec3 ashDirtCol = mix(vec3(0.092, 0.086, 0.082), vec3(0.165, 0.152, 0.142), macro * 0.65 + grit * 0.35);
        vec3 cliffCol = mix(vec3(0.07, 0.075, 0.09), vec3(0.15, 0.145, 0.14), grit);

        // Weathered asphalt cracks
        float crackNoise = abs(fbm(xz * 0.48 + vec2(3.1, 7.4)) - 0.5);
        float cracks = (1.0 - smoothstep(0.0, 0.028, crackNoise)) * roadMask;
        asphaltCol *= (1.0 - cracks * 0.55);

        // Highway faded dashed divider & edge lines
        float centerDash = smoothstep(0.16, 0.09, dRoad) * step(0.45, fract(xz.y * 0.14));
        float edgeLine = smoothstep(0.18, 0.08, abs(dRoad - uHighwayWidth * 0.40));
        float wear = smoothstep(0.28, 0.68, fbm(xz * 0.65));
        vec3 lineCol = mix(vec3(0.76, 0.58, 0.24), vec3(0.55, 0.56, 0.58), edgeLine);
        asphaltCol = mix(asphaltCol, lineCol, clamp((centerDash * 0.72 + edgeLine * 0.52) * wear, 0.0, 0.85) * roadMask);

        vec3 baseColor = mix(ashDirtCol, asphaltCol, shoulderMask * 0.45 + roadMask * 0.55);
        baseColor = mix(baseColor, cliffCol, cliffMask);

        // Puddle wetness & rain ripple perturbations
        float puddleField = fbm(xz * 0.095 + vec2(12.3, 4.7));
        float puddle = smoothstep(0.44, 0.62, puddleField) * (0.45 + roadMask * 0.55) * uWetness * (1.0 - cliffMask);

        float ripple = 0.0;
        if (uWetness > 0.2) {
          vec2 cell = floor(xz * 1.15);
          vec2 local = fract(xz * 1.15) - 0.5;
          float rnd = hash21(cell);
          float phase = fract(uTime * (0.85 + rnd * 0.4) + rnd * 6.28);
          float dRip = length(local);
          ripple = sin((dRip - phase * 0.48) * 34.0) * smoothstep(0.12, 0.0, abs(dRip - phase * 0.42)) * (1.0 - phase) * puddle;
        }

        vec3 surfN = normalize(N + vec3(
          (micro - 0.5) * 0.14 * (1.0 - puddle) + ripple * 0.35,
          0.0,
          (grit - 0.5) * 0.14 * (1.0 - puddle) - ripple * 0.35
        ));

        // Subtle tactile arena boundary ring warning along playable rim
        float distFromOrigin = length(xz);
        float rimGlow = smoothstep(uPlayableRadius - 2.6, uPlayableRadius - 0.4, distFromOrigin) *
                        (1.0 - smoothstep(uPlayableRadius - 0.4, uPlayableRadius + 1.8, distFromOrigin));
        vec3 rimColor = mix(vec3(0.85, 0.42, 0.2), vec3(0.92, 0.18, 0.24), uBloodMoon);

        // Ground lighting: hemisphere fill + key light + wet-asphalt specular reflection
        float ndl = max(dot(surfN, uSunDir), 0.0);
        vec3 keyLightColor = mix(uSunColor, vec3(0.95, 0.26, 0.28), uBloodMoon * 0.72);
        vec3 hemiSky = mix(uSkyColor, vec3(0.45, 0.14, 0.18), uBloodMoon * 0.78);
        vec3 diffuse = baseColor * (hemiSky * 0.58 + keyLightColor * ndl * 1.15);

        // Specular GGX-like highlight on wet road & puddles
        vec3 H = normalize(uSunDir + V);
        float rough = mix(0.82, 0.12, puddle);
        float specPow = mix(10.0, 120.0, 1.0 - rough);
        float spec = pow(max(dot(surfN, H), 0.0), specPow) * mix(0.18, 1.15, puddle);

        // Fresnel sky sheen in puddles
        float fresnel = pow(1.0 - max(dot(surfN, V), 0.0), 3.6);
        vec3 reflectionCol = mix(hemiSky, keyLightColor * 0.85, 0.28) * fresnel * puddle * 0.75;

        // Warm subtle tactical lantern pool beneath hero for figure-ground clarity
        float heroDist = length(xz - uHeroPos.xz);
        float heroAo = smoothstep(0.0, 2.2, heroDist);
        float heroHalo = smoothstep(14.0, 1.8, heroDist) * 0.18;

        // Organic wasteland soil variation (no plaid grid lines)
        float aoMacro = 0.84 + 0.16 * smoothstep(0.25, 0.78, macro);
        vec3 soilGlow = mix(vec3(0.08, 0.1, 0.14), vec3(0.2, 0.08, 0.1), uBloodMoon);

        vec3 color = (diffuse * aoMacro + soilGlow * 0.12) * (0.76 + 0.24 * heroAo) + keyLightColor * spec * 0.75 + reflectionCol;
        color += mix(vec3(0.95, 0.68, 0.42), vec3(0.96, 0.38, 0.48), uBloodMoon * 0.5) * heroHalo * (baseColor + vec3(0.06));
        color += rimColor * rimGlow * 0.55;

        // Horizon-matched exponential fog
        float camDist = length(cameraPosition - vWorldPos);
        float fogAmt = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
        color = mix(color, uFogColor, clamp(fogAmt, 0.0, 1.0));

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'wasteland_terrain';
  return { mesh, uniforms };
}

export class GameRenderer {
  public readonly isSoftwareGl: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly textures: ProceduralTextureSet;

  public readonly particlePool: ObjectPool<ParticleSlot>;
  public readonly decalPool: ObjectPool<DecalSlot>;
  public readonly shockwaves: ShockwaveRing[] = [];

  private readonly composer: EffectComposer | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly vignettePass: ShaderPass | null = null;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;
  private readonly terrainUniforms: Record<string, THREE.IUniform>;
  private readonly terrainMesh: THREE.Mesh;

  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particleGeo: THREE.IcosahedronGeometry;
  private readonly particleMat: THREE.MeshBasicMaterial;
  private readonly weatherPoints: THREE.Points;
  private readonly weatherGeo: THREE.BufferGeometry;
  private readonly weatherMat: THREE.PointsMaterial;
  private readonly weatherVelocities: Float32Array;
  private weatherMode: WeatherMode = 'rain';
  private activeQuality: QualityProfile = QUALITY_PROFILES.high;

  private bloodMoonBlend = 0;
  private bloodMoonTarget = 0;
  private aberration = 0;
  private lowHpPulse = 0;

  // Dimetric tactical camera state
  private currentDist: number = CAMERA_CONFIG.defaultDistance;
  private targetDist: number = CAMERA_CONFIG.defaultDistance;
  private panOffset = new THREE.Vector2(0, 0);
  private targetPanOffset = new THREE.Vector2(0, 0);
  private focusPos = new THREE.Vector3(0, 1.0, 0);
  private trauma = 0;
  private titleOrbitAngle = 0;

  // Reusable zero-GC scratch objects
  private readonly _mat4 = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _scale = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _color = new THREE.Color();
  private readonly _skyCool = new THREE.Color(0x101319);
  private readonly _skyBlood = new THREE.Color(0x280d12);
  private readonly _sunCool = new THREE.Color(0xffd2a6);
  private readonly _sunBlood = new THREE.Color(0xff424a);
  private readonly _hemiSkyCool = new THREE.Color(0x526b8f);
  private readonly _hemiSkyBlood = new THREE.Color(0x7a242c);
  private readonly _desiredCam = new THREE.Vector3();
  private readonly _lookAt = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _proj = new THREE.Vector3();

  private readonly decalGroup = new THREE.Group();
  private readonly envTarget: THREE.WebGLRenderTarget;

  constructor(container: HTMLElement) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101319);
    this.fog = new THREE.FogExp2(0x101319, 0.0115);
    this.scene.fog = this.fog;

    // Far-out tactical dimetric camera
    this.camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.fov, w / h, 0.5, 280);

    // Zero-dependency procedural studio environment reflections for PBR metallic armor
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    pmrem.dispose();

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextureSet(Math.min(maxAniso, 8));

    // Three-point warm/cool atmospheric lighting rig (single shadow caster)
    this.hemiLight = new THREE.HemisphereLight(0x526b8f, 0x1e1918, 0.95);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffd2a6, 1.9);
    this.keyLight.position.set(26, 44, 24);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    const d = 38;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 115;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Cool rim backlight for silhouette separation against wet asphalt
    this.rimLight = new THREE.DirectionalLight(0x7ca2d4, 0.85);
    this.rimLight.position.set(-28, 18, -32);
    this.scene.add(this.rimLight);

    // Triplanar wet-asphalt terrain shader
    const terrain = createWastelandTerrain();
    this.terrainMesh = terrain.mesh;
    this.terrainUniforms = terrain.uniforms;
    this.scene.add(this.terrainMesh);

    // Distant horizon silhouette moon disc (shifts crimson on Blood Moon!)
    this.scene.add(this.decalGroup);

    // Pre-allocated InstancedMesh particle pool (zero GC in render loop)
    this.particleGeo = new THREE.IcosahedronGeometry(0.18, 0);
    this.particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.particleMesh = new THREE.InstancedMesh(this.particleGeo, this.particleMat, POOL_CAPS.particles);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);

    this.particlePool = new ObjectPool<ParticleSlot>(POOL_CAPS.particles, () => ({
      active: false,
      x: 0,
      y: -99,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 1,
      age: 0,
      life: 1,
      gravity: 9.8,
      r: 1,
      g: 0.6,
      b: 0.3,
    }));

    // Pre-allocated ground decal pool (scorch, crack fissures, charm rings)
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI / 2);
    this.decalPool = new ObjectPool<DecalSlot>(POOL_CAPS.decals, () => {
      const mat = new THREE.MeshBasicMaterial({
        map: this.textures.crackDecal,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(decalGeo, mat);
      mesh.visible = false;
      this.decalGroup.add(mesh);
      return { active: false, kind: 'crack', age: 0, life: 6, mesh, mat, baseScale: 5 };
    });

    // Reusable expanding GLSL radial shockwave / charm aura rings
    const ringGeo = new THREE.PlaneGeometry(2, 2);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0xd96b38) },
          uOpacity: { value: 0.0 },
          uProgress: { value: 0.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uProgress;
          varying vec2 vUv;
          void main() {
            float r = length(vUv);
            if (r > 1.0) discard;
            float crest = smoothstep(0.08, 0.0, abs(r - 0.88));
            float trail = smoothstep(0.45, 0.88, r) * (1.0 - smoothstep(0.88, 0.99, r)) * 0.55;
            float inner = smoothstep(0.92, 0.0, r) * (1.0 - uProgress) * 0.14;
            float alpha = (crest * 1.15 + trail + inner) * uOpacity;
            vec3 col = mix(uColor, vec3(1.0, 0.94, 0.88), crest * 0.65);
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({ active: false, age: 0, life: 0.75, maxRadius: 12, mesh, mat });
    }

    // Dynamic weather particles (rain / ashfall / fog motes)
    const maxWeather = QUALITY_PROFILES.high.rainCount;
    const wPos = new Float32Array(maxWeather * 3);
    this.weatherVelocities = new Float32Array(maxWeather);
    for (let i = 0; i < maxWeather; i++) {
      wPos[i * 3] = (Math.random() - 0.5) * 90;
      wPos[i * 3 + 1] = Math.random() * 28;
      wPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
      this.weatherVelocities[i] = 0.75 + Math.random() * 0.55;
    }
    this.weatherGeo = new THREE.BufferGeometry();
    this.weatherGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    this.weatherMat = new THREE.PointsMaterial({
      color: 0xaec4db,
      size: 0.34,
      map: this.textures.particleSoft,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.weatherPoints = new THREE.Points(this.weatherGeo, this.weatherMat);
    this.weatherPoints.frustumCulled = false;
    this.scene.add(this.weatherPoints);

    // Post-processing composer (GPU path only — software WebGL renders direct to preserve crisp speed)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.42, 0.82);
      this.composer.addPass(this.bloomPass);
      this.vignettePass = new ShaderPass(ChromaticVignetteShader);
      this.composer.addPass(this.vignettePass);
    }

    // Initialize particle matrices hidden offscreen
    this._mat4.makeScale(0, 0, 0);
    for (let i = 0; i < POOL_CAPS.particles; i++) {
      this.particleMesh.setMatrixAt(i, this._mat4);
      this.particleMesh.setColorAt(i, this._color.setRGB(1, 0.6, 0.3));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;

    this.applyQualityProfile(this.isSoftwareGl ? QUALITY_PROFILES.low : QUALITY_PROFILES.high);
    this.updateCameraInstant(0, 0);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public applyQualityProfile(profile: QualityProfile): void {
    this.activeQuality = profile;
    const cap = this.isSoftwareGl ? 1.0 : Math.min(window.devicePixelRatio || 1, profile.pixelRatioCap);
    this.renderer.setPixelRatio(cap);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && profile.shadowsEnabled;
    if (this.bloomPass) {
      this.bloomPass.enabled = !this.isSoftwareGl && profile.bloomEnabled;
    }
    this.weatherGeo.setDrawRange(0, profile.rainCount);
  }

  public setWeatherMode(mode: WeatherMode): void {
    this.weatherMode = mode;
    if (mode === 'rain') {
      this.weatherMat.color.setHex(0xb2c9e6);
      this.weatherMat.size = 0.34;
      this.weatherMat.opacity = 0.44;
      this.terrainUniforms.uWetness.value = 0.92;
    } else if (mode === 'ash') {
      this.weatherMat.color.setHex(0xe89b6e);
      this.weatherMat.size = 0.42;
      this.weatherMat.opacity = 0.56;
      this.terrainUniforms.uWetness.value = 0.35;
    } else {
      this.weatherMat.color.setHex(0x9aa4b2);
      this.weatherMat.size = 0.55;
      this.weatherMat.opacity = 0.25;
      this.terrainUniforms.uWetness.value = 0.52;
    }
  }

  public setBloodMoon(active: boolean): void {
    this.bloodMoonTarget = active ? 1 : 0;
  }

  public setLowHpPulse(amount: number): void {
    this.lowHpPulse = Math.max(0, Math.min(1, amount));
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
    this.aberration = Math.min(1.5, this.aberration + amount * 1.15);
  }

  public setTargetZoom(dist: number): void {
    this.targetDist = Math.max(CAMERA_CONFIG.minDistance, Math.min(CAMERA_CONFIG.maxDistance, dist));
  }

  public getTargetZoom(): number {
    return this.targetDist;
  }

  public addPanOffset(dx: number, dz: number): void {
    const nx = this.targetPanOffset.x + dx;
    const nz = this.targetPanOffset.y + dz;
    const len = Math.hypot(nx, nz);
    if (len > CAMERA_CONFIG.maxPanOffset) {
      const s = CAMERA_CONFIG.maxPanOffset / len;
      this.targetPanOffset.set(nx * s, nz * s);
    } else {
      this.targetPanOffset.set(nx, nz);
    }
  }

  public resetPan(): void {
    this.targetPanOffset.set(0, 0);
  }

  /**
   * Convert screen delta (pixels) into ground-plane XZ pan delta relative to current camera yaw.
   */
  public screenDeltaToWorldPan(dxPx: number, dyPx: number): { dx: number; dz: number } {
    const scale = this.currentDist * 0.00145;
    this.camera.getWorldDirection(this._forward);
    this._forward.y = 0;
    this._forward.normalize();
    this._right.set(-this._forward.z, 0, this._forward.x);
    return {
      dx: (-dxPx * this._right.x + dyPx * this._forward.x) * scale,
      dz: (-dxPx * this._right.z + dyPx * this._forward.z) * scale,
    };
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed = 7.5,
    upBias = 4.2,
    size = 1.0,
    life = 0.55
  ): void {
    this._color.setHex(colorHex);
    const maxCap = Math.min(count, this.activeQuality.particleCap);
    for (let i = 0; i < maxCap; i++) {
      const p = this.particlePool.acquire(true);
      if (!p) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      p.x = x + (Math.random() - 0.5) * 0.5;
      p.y = y + Math.random() * 0.4;
      p.z = z + (Math.random() - 0.5) * 0.5;
      p.vx = Math.cos(ang) * spd;
      p.vy = upBias * (0.5 + Math.random() * 0.9);
      p.vz = Math.sin(ang) * spd;
      p.size = size * (0.55 + Math.random() * 0.85);
      p.age = 0;
      p.life = life * (0.65 + Math.random() * 0.6);
      p.gravity = 13.5;
      p.r = this._color.r;
      p.g = this._color.g;
      p.b = this._color.b;
    }
  }

  public spawnDecal(
    kind: 'crack' | 'scorch' | 'charm' | 'toxic' | 'frost',
    x: number,
    z: number,
    scale = 5.5,
    life = 9.0
  ): void {
    const slot = this.decalPool.acquire(true);
    if (!slot) return;
    slot.kind = kind;
    slot.age = 0;
    slot.life = life;
    slot.baseScale = scale;
    slot.mat.map =
      kind === 'crack'
        ? this.textures.crackDecal
        : kind === 'scorch'
        ? this.textures.scorchDecal
        : this.textures.charmRingDecal;
    if (kind === 'toxic') {
      slot.mat.color.setHex(0x7cc957);
    } else if (kind === 'frost') {
      slot.mat.color.setHex(0x6ec4e8);
    } else {
      slot.mat.color.setHex(0xffffff);
    }
    slot.mat.needsUpdate = true;
    slot.mat.opacity = kind === 'charm' ? 0.92 : kind === 'toxic' || kind === 'frost' ? 0.68 : 0.86;
    slot.mesh.position.set(x, groundHeightAt(x, z) + 0.04, z);
    slot.mesh.rotation.y = Math.random() * Math.PI * 2;
    slot.mesh.scale.setScalar(scale);
    slot.mesh.visible = true;
  }

  /**
   * Safe world-to-screen projection for floating damage numbers & indicators.
   * Rejects points outside the clip-space depth frustum [-1, 1].
   */
  public projectToScreen(wx: number, wy: number, wz: number, out: { x: number; y: number; visible: boolean }): boolean {
    this._proj.set(wx, wy, wz);
    this._proj.project(this.camera);
    if (this._proj.z < -1 || this._proj.z > 1) {
      out.visible = false;
      return false;
    }
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    out.x = (this._proj.x * 0.5 + 0.5) * w;
    out.y = (-this._proj.y * 0.5 + 0.5) * h;
    out.visible = out.x >= -40 && out.x <= w + 40 && out.y >= -40 && out.y <= h + 40;
    return out.visible;
  }

  public spawnShockwave(x: number, z: number, maxRadius: number, colorHex: number, life = 0.65): void {
    for (let i = 0; i < this.shockwaves.length; i++) {
      const s = this.shockwaves[i];
      if (!s.active) {
        s.active = true;
        s.age = 0;
        s.life = life;
        s.maxRadius = maxRadius;
        s.mat.uniforms.uColor.value.setHex(colorHex);
        s.mat.uniforms.uOpacity.value = 0.95;
        s.mat.uniforms.uProgress.value = 0.0;
        s.mesh.position.set(x, groundHeightAt(x, z) + 0.16, z);
        s.mesh.scale.setScalar(0.8);
        s.mesh.visible = true;
        return;
      }
    }
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
  }

  private updateCameraInstant(heroX: number, heroZ: number): void {
    const hy = groundHeightAt(heroX, heroZ);
    this.focusPos.set(heroX, hy + 1.0, heroZ);
    const elev = THREE.MathUtils.degToRad(CAMERA_CONFIG.elevationDeg);
    const azim = THREE.MathUtils.degToRad(CAMERA_CONFIG.azimuthDeg);
    const horiz = Math.cos(elev) * this.currentDist;
    this.camera.position.set(
      this.focusPos.x + Math.sin(azim) * horiz,
      this.focusPos.y + Math.sin(elev) * this.currentDist,
      this.focusPos.z + Math.cos(azim) * horiz
    );
    this.camera.lookAt(this.focusPos);
  }

  public updateFrame(
    realDt: number,
    elapsed: number,
    heroX: number,
    heroZ: number,
    isTitle: boolean
  ): void {
    // Smooth Blood Moon atmospheric transition
    this.bloodMoonBlend = THREE.MathUtils.lerp(this.bloodMoonBlend, this.bloodMoonTarget, dampFactor(2.4, realDt));
    this.terrainUniforms.uTime.value = elapsed;
    this.terrainUniforms.uBloodMoon.value = this.bloodMoonBlend;
    this.terrainUniforms.uHeroPos.value.set(heroX, groundHeightAt(heroX, heroZ), heroZ);

    const fogDensityTarget =
      this.weatherMode === 'fog' ? 0.0175 : this.weatherMode === 'ash' ? 0.0135 : 0.0112;
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, fogDensityTarget, dampFactor(1.8, realDt));
    this.fog.color.copy(this._skyCool).lerp(this._skyBlood, this.bloodMoonBlend);
    (this.scene.background as THREE.Color).copy(this.fog.color);
    this.terrainUniforms.uFogColor.value.copy(this.fog.color);
    this.terrainUniforms.uFogDensity.value = this.fog.density;

    this.keyLight.color.copy(this._sunCool).lerp(this._sunBlood, this.bloodMoonBlend);
    this.hemiLight.color.copy(this._hemiSkyCool).lerp(this._hemiSkyBlood, this.bloodMoonBlend);

    // Keep shadow frustum tightly centered on player
    this.keyLight.position.set(heroX + 26, 44, heroZ + 24);
    this.keyLight.target.position.set(heroX, 0, heroZ);

    // Camera follow + zoom + pan + decaying trauma shake
    const targetHy = groundHeightAt(heroX, heroZ) + 1.05;
    if (isTitle) {
      // Hero showcase camera framing Keero/Annu large and clear on the right side of the screen
      this.titleOrbitAngle += realDt * 0.22;
      const orbitDist = 7.4;
      const az = 0.28 + Math.sin(this.titleOrbitAngle) * 0.28;
      const el = 0.18;
      this.focusPos.lerp(
        this._lookAt.set(heroX - 1.35, targetHy + 0.32, heroZ),
        dampFactor(4.5, realDt)
      );
      this._desiredCam.set(
        heroX + Math.sin(az) * Math.cos(el) * orbitDist - 0.65,
        targetHy + Math.sin(el) * orbitDist + 0.35,
        heroZ + Math.cos(az) * Math.cos(el) * orbitDist
      );
      this.camera.position.lerp(this._desiredCam, dampFactor(4.0, realDt));
      this.camera.lookAt(this.focusPos);
    } else {
      this.currentDist = THREE.MathUtils.lerp(this.currentDist, this.targetDist, dampFactor(CAMERA_CONFIG.zoomDamping, realDt));
      this.panOffset.lerp(this.targetPanOffset, dampFactor(CAMERA_CONFIG.panDamping, realDt));
      this.focusPos.lerp(
        this._lookAt.set(heroX + this.panOffset.x, targetHy, heroZ + this.panOffset.y),
        dampFactor(CAMERA_CONFIG.followDamping, realDt)
      );

      const elev = THREE.MathUtils.degToRad(CAMERA_CONFIG.elevationDeg);
      const azim = THREE.MathUtils.degToRad(CAMERA_CONFIG.azimuthDeg);
      const horiz = Math.cos(elev) * this.currentDist;
      this._desiredCam.set(
        this.focusPos.x + Math.sin(azim) * horiz,
        this.focusPos.y + Math.sin(elev) * this.currentDist,
        this.focusPos.z + Math.cos(azim) * horiz
      );

      const shake = computeTraumaShake(this.trauma);
      if (shake > 0.001) {
        const sx = (Math.sin(elapsed * 59.0) * 0.6 + Math.cos(elapsed * 37.0) * 0.4) * CAMERA_CONFIG.shakeMaxOffset * shake;
        const sy = (Math.cos(elapsed * 67.0) * 0.6 + Math.sin(elapsed * 43.0) * 0.4) * CAMERA_CONFIG.shakeMaxOffset * 0.7 * shake;
        this._desiredCam.x += sx;
        this._desiredCam.y += sy;
      }

      this.camera.position.copy(this._desiredCam);
      this.camera.lookAt(this.focusPos);
      if (shake > 0.001) {
        this.camera.rotation.z += Math.sin(elapsed * 51.0) * CAMERA_CONFIG.shakeMaxRoll * shake;
      }
    }

    this.trauma = Math.max(0, this.trauma - realDt * 2.1);
    this.aberration = Math.max(0, this.aberration - realDt * 3.8);

    // Update pooled instanced particles
    let anyParticle = false;
    for (let i = 0; i < POOL_CAPS.particles; i++) {
      const p = this.particlePool.items[i];
      if (!p.active) {
        this._mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this._mat4);
        continue;
      }
      anyParticle = true;
      p.age += realDt;
      if (p.age >= p.life) {
        this.particlePool.release(p);
        this._mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this._mat4);
        continue;
      }
      p.vy -= p.gravity * realDt;
      p.x += p.vx * realDt;
      p.y += p.vy * realDt;
      p.z += p.vz * realDt;
      const gY = groundHeightAt(p.x, p.z) + 0.08;
      if (p.y < gY) {
        p.y = gY;
        p.vy *= -0.35;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      const lifeRatio = 1 - p.age / p.life;
      const sc = p.size * lifeRatio;
      this._pos.set(p.x, p.y, p.z);
      this._scale.setScalar(sc);
      this._mat4.compose(this._pos, this._quat, this._scale);
      this.particleMesh.setMatrixAt(i, this._mat4);
      this._color.setRGB(p.r, p.g, p.b);
      this.particleMesh.setColorAt(i, this._color);
    }
    if (anyParticle || this.particlePool.activeCount === 0) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Update pooled decals
    for (let i = 0; i < POOL_CAPS.decals; i++) {
      const d = this.decalPool.items[i];
      if (!d.active) continue;
      d.age += realDt;
      if (d.age >= d.life) {
        d.mesh.visible = false;
        this.decalPool.release(d);
        continue;
      }
      const fade = d.age > d.life * 0.65 ? 1 - (d.age - d.life * 0.65) / (d.life * 0.35) : 1;
      d.mat.opacity = fade * (d.kind === 'charm' ? 0.92 : 0.85);
      if (d.kind === 'charm') {
        d.mesh.rotation.y += realDt * 0.45;
      }
    }

    // Update shockwave rings
    for (let i = 0; i < this.shockwaves.length; i++) {
      const s = this.shockwaves[i];
      if (!s.active) continue;
      s.age += realDt;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.life;
      const ease = 1 - Math.pow(1 - t, 3);
      s.mesh.scale.setScalar(0.8 + ease * s.maxRadius);
      s.mat.uniforms.uOpacity.value = (1 - t) * 0.96;
      s.mat.uniforms.uProgress.value = t;
    }

    // Update weather streaks around hero
    const wAttr = this.weatherGeo.attributes.position as THREE.BufferAttribute;
    const count = this.activeQuality.rainCount;
    for (let i = 0; i < count; i++) {
      let wx = wAttr.getX(i);
      let wy = wAttr.getY(i);
      let wz = wAttr.getZ(i);
      const vMult = this.weatherVelocities[i];
      if (this.weatherMode === 'rain') {
        wy -= realDt * 24 * vMult;
        wx -= realDt * 3.2;
      } else if (this.weatherMode === 'ash') {
        wy -= realDt * 2.1 * vMult;
        wx += Math.sin(elapsed * 0.9 + i) * realDt * 1.6;
        wz += Math.cos(elapsed * 0.7 + i * 0.5) * realDt * 1.1;
      } else {
        wy -= realDt * 0.45 * vMult;
        wx += realDt * 1.2;
      }
      if (wy < 0) {
        wy = 26 + Math.random() * 4;
        wx = heroX + (Math.random() - 0.5) * 86;
        wz = heroZ + (Math.random() - 0.5) * 86;
      }
      // Recenter far weather motes around hero
      if (wx - heroX > 46) wx -= 92;
      if (wx - heroX < -46) wx += 92;
      if (wz - heroZ > 46) wz -= 92;
      if (wz - heroZ < -46) wz += 92;
      wAttr.setXYZ(i, wx, wy, wz);
    }
    wAttr.needsUpdate = true;

    if (this.vignettePass) {
      this.vignettePass.uniforms.uAberration.value = this.aberration;
      this.vignettePass.uniforms.uBloodMoon.value = this.bloodMoonBlend;
      this.vignettePass.uniforms.uLowHp.value = this.lowHpPulse;
    }
  }

  public render(): void {
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public getDebugStats(): { drawCalls: number; triangles: number; particlesActive: number; decalsActive: number } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      particlesActive: this.particlePool.activeCount,
      decalsActive: this.decalPool.activeCount,
    };
  }

  public dispose(): void {
    this.textures.dispose();
    this.envTarget.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.weatherGeo.dispose();
    this.weatherMat.dispose();
    this.terrainMesh.geometry.dispose();
    (this.terrainMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
