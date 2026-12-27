/**
 * Open-world Wasteland Environment, Chain-Reaction Barrels & Electric Transformers,
 * Ambush Rings, Pooled Active Enemies (5+ archetypes + Elites + Boss),
 * Pooled EXP Gems, Supply Pods, and Enemy/Boss AoE Telegraph Hazards.
 */
import * as THREE from 'three';
import {
  ELITE_AFFIXES,
  ENEMY_ARCHETYPES,
  POOL_CAPS,
  WORLD_CONFIG,
  type EliteAffix,
  type EnemyArchetypeId,
  type SupplyKind,
} from './config';
import { buildEnemyRig, type EnemyRig } from './animations';
import { ObjectPool, createSeededRng, type SpatialItem } from './pool';
import { groundHeightAt, parseSeedToUint32 } from './rules';
import type { ProceduralTextureSet } from './visual_gen';

export interface WorldObstacle extends SpatialItem {
  kind: 'pillar' | 'barrier' | 'barrel' | 'transformer' | 'crate' | 'lamp' | 'ruin';
  destructible: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
  mesh: THREE.Object3D;
  respawnTimer: number;
}

export interface EnemyEntity extends SpatialItem {
  active: boolean;
  alive: boolean;
  archetype: EnemyArchetypeId;
  eliteAffix: EliteAffix | null;
  eliteColorHex: number | null;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  xpValue: number;
  armor: number;
  vx: number;
  vz: number;
  knockVx: number;
  knockVz: number;
  hitFlash: number;
  dissolve: number;
  dissolving: boolean;
  attackCooldown: number;
  spitCooldown: number;
  bossPhaseTimer: number;
  flankSign: number;
  // Status effect timers
  burnTimer: number;
  chillTimer: number;
  poisonTimer: number;
  shockTimer: number;
  charmedTimer: number;
  statusTickTimer: number;
  rig: EnemyRig;
}

export interface ExpGem extends SpatialItem {
  active: boolean;
  value: number;
  isHighValue: boolean;
  vx: number;
  vz: number;
  age: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

export interface SupplyPod extends SpatialItem {
  active: boolean;
  kind: SupplyKind;
  age: number;
  mesh: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
}

export interface EnemyHazard {
  active: boolean;
  x: number;
  z: number;
  radius: number;
  damage: number;
  age: number;
  telegraphTime: number;
  detonated: boolean;
  isBoss: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

export interface AmbushZone {
  x: number;
  z: number;
  radius: number;
  triggered: boolean;
  mesh: THREE.Mesh;
}

export interface WorldBundle {
  group: THREE.Group;
  obstacles: WorldObstacle[];
  ambushZones: AmbushZone[];
  lampLights: THREE.PointLight[];
  poiMarkers: Array<{ x: number; z: number; label: string; kind: 'tower' | 'highway' | 'camp' | 'ruin' }>;
  enemyGroup: THREE.Group;
  gemPool: ObjectPool<ExpGem>;
  podPool: ObjectPool<SupplyPod>;
  hazardPool: ObjectPool<EnemyHazard>;
  enemyPool: EnemyEntity[];
  spawnEnemy: (archetype: EnemyArchetypeId, x: number, z: number, waveScale: number, eliteAffix?: EliteAffix | null) => EnemyEntity | null;
  spawnGem: (x: number, z: number, value: number) => void;
  spawnSupplyPod: (x: number, z: number, kind: SupplyKind) => void;
  spawnHazard: (x: number, z: number, radius: number, damage: number, telegraphTime: number, isBoss: boolean) => void;
  clearDynamic: () => void;
  dispose: () => void;
}

export function buildWastelandWorld(
  seedCode: string,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): WorldBundle {
  const rng = createSeededRng(parseSeedToUint32(seedCode));
  const group = new THREE.Group();
  const enemyGroup = new THREE.Group();
  group.add(enemyGroup);

  const obstacles: WorldObstacle[] = [];
  const ambushZones: AmbushZone[] = [];
  const lampLights: THREE.PointLight[] = [];
  const poiMarkers: WorldBundle['poiMarkers'] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared PBR Materials with procedural maps
  const concreteMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x868a91,
      map: textures.concreteAlbedo,
      normalMap: textures.concreteNormal,
      roughnessMap: textures.concreteRoughness,
      roughness: 0.88,
      metalness: 0.08,
    })
  );
  const metalMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x8d939c,
      map: textures.metalAlbedo,
      normalMap: textures.metalNormal,
      roughnessMap: textures.metalRoughness,
      roughness: 0.42,
      metalness: 0.82,
    })
  );
  const rockMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x26282f,
      normalMap: textures.concreteNormal,
      roughness: 0.94,
      metalness: 0.05,
    })
  );
  const barrelMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x8f2922,
      roughnessMap: textures.metalRoughness,
      roughness: 0.44,
      metalness: 0.68,
    })
  );
  const transformerMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x264866,
      roughnessMap: textures.metalRoughness,
      roughness: 0.42,
      metalness: 0.78,
    })
  );
  const crateMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x453e35,
      normalMap: textures.concreteNormal,
      roughness: 0.86,
      metalness: 0.12,
    })
  );
  const lampPoolMat = trackM(
    new THREE.MeshBasicMaterial({
      map: textures.particleSoft,
      color: 0xffb366,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const warmGlowMat = trackM(new THREE.MeshBasicMaterial({ color: 0xffcb85 }));
  const hazardGlowMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xd96b38,
      emissive: 0xd96b38,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    })
  );
  const shockGlowMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0x64a2ff,
      emissive: 0x64a2ff,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    })
  );

  // 1. Natural basalt rock cliff perimeter
  const cliffGeo = trackG(new THREE.DodecahedronGeometry(6.5, 1));
  const cliffCount = 46;
  const cliffs = new THREE.InstancedMesh(cliffGeo, rockMat, cliffCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < cliffCount; i++) {
    const ang = (i / cliffCount) * Math.PI * 2 + (rng() - 0.5) * 0.09;
    const rad = WORLD_CONFIG.arenaRadius - 4 + rng() * 14;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const y = groundHeightAt(x, z);
    const sx = 1.0 + rng() * 1.4;
    const sy = 1.2 + rng() * 2.1;
    const sz = 0.9 + rng() * 1.3;
    dummy.position.set(x, y + sy * 1.2 - 1.5, z);
    dummy.rotation.set(rng() * 0.3, rng() * Math.PI * 2, rng() * 0.3);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    cliffs.setMatrixAt(i, dummy.matrix);
    const shade = 0.72 + rng() * 0.42;
    tint.setRGB(shade, shade * 0.98, shade * 1.05);
    cliffs.setColorAt(i, tint);
  }
  cliffs.instanceMatrix.needsUpdate = true;
  if (cliffs.instanceColor) cliffs.instanceColor.needsUpdate = true;
  cliffs.computeBoundingSphere();
  group.add(cliffs);

  // 2. POIs & Ruined Relay Towers
  const towerPositions = [
    { x: -12, z: -22, label: 'Relay Alpha' },
    { x: 26, z: -28, label: 'Substation 04' },
    { x: -30, z: 18, label: 'Fuel Depot' },
    { x: 28, z: 26, label: 'Overpass Ruin' },
  ];
  let nextId = 1;
  towerPositions.forEach((tp, idx) => {
    const gy = groundHeightAt(tp.x, tp.z);
    const tower = new THREE.Group();
    tower.position.set(tp.x, gy, tp.z);

    const plinth = new THREE.Mesh(trackG(new THREE.CylinderGeometry(2.6, 3.2, 1.1, 8)), concreteMat);
    plinth.position.y = 0.55;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    tower.add(plinth);

    const mast = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.45, 0.95, 11.5, 6)), metalMat);
    mast.position.y = 6.2;
    mast.castShadow = true;
    tower.add(mast);

    const ring = new THREE.Mesh(trackG(new THREE.TorusGeometry(1.75, 0.16, 6, 16)), metalMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 7.4;
    tower.add(ring);

    const cross = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.18, 0.18, 5.2, 6)), metalMat);
    cross.rotation.z = Math.PI / 2;
    cross.position.y = 10.6;
    tower.add(cross);

    const beacon = new THREE.Mesh(trackG(new THREE.OctahedronGeometry(0.55, 0)), hazardGlowMat);
    beacon.position.y = 12.2;
    tower.add(beacon);

    group.add(tower);
    obstacles.push({
      id: nextId++,
      x: tp.x,
      z: tp.z,
      radius: 2.9,
      kind: 'ruin',
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      alive: true,
      mesh: tower,
      respawnTimer: 0,
    });
    poiMarkers.push({ x: tp.x, z: tp.z, label: tp.label, kind: idx === 0 ? 'tower' : 'ruin' });
  });

  // 3. Highway Streetlamps
  const lampZs = [-36, -12, 12, 36];
  lampZs.forEach((lz, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    const roadX = Math.sin(lz * 0.022) * 8.5;
    const lx = roadX + side * (WORLD_CONFIG.highwayWidth * 0.5 + 1.4);
    const ly = groundHeightAt(lx, lz);
    const lamp = new THREE.Group();
    lamp.position.set(lx, ly, lz);

    const pole = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.11, 0.18, 7.2, 8)), metalMat);
    pole.position.y = 3.6;
    pole.castShadow = true;
    lamp.add(pole);

    const arm = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.08, 0.09, 2.5, 6)), metalMat);
    arm.rotation.z = side * (Math.PI / 2 - 0.18);
    arm.position.set(-side * 1.15, 7.1, 0);
    lamp.add(arm);

    const hood = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.18, 0.34, 0.22, 8)), metalMat);
    hood.position.set(-side * 2.2, 6.96, 0);
    lamp.add(hood);

    const bulb = new THREE.Mesh(trackG(new THREE.SphereGeometry(0.19, 10, 8)), warmGlowMat);
    bulb.position.set(-side * 2.2, 6.82, 0);
    lamp.add(bulb);

    const pool = new THREE.Mesh(trackG(new THREE.PlaneGeometry(11.5, 11.5)), lampPoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(-side * 2.2, 0.05, 0);
    lamp.add(pool);

    group.add(lamp);
    if (!isSoftwareGl && i < 4) {
      const pt = new THREE.PointLight(0xffb15c, 22, 24, 1.5);
      pt.position.set(lx - side * 2.2, ly + 6.4, lz);
      group.add(pt);
      lampLights.push(pt);
    }

    obstacles.push({
      id: nextId++,
      x: lx,
      z: lz,
      radius: 0.48,
      kind: 'lamp',
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      alive: true,
      mesh: lamp,
      respawnTimer: 0,
    });
  });

  // 4. Beveled Concrete Jersey barriers
  const barrierShape = new THREE.Shape();
  barrierShape.moveTo(-0.5, 0);
  barrierShape.lineTo(0.5, 0);
  barrierShape.lineTo(0.42, 0.34);
  barrierShape.lineTo(0.18, 1.05);
  barrierShape.lineTo(-0.18, 1.05);
  barrierShape.lineTo(-0.42, 0.34);
  barrierShape.closePath();
  const barrierGeo = trackG(
    new THREE.ExtrudeGeometry(barrierShape, { depth: 2.8, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 })
  );
  barrierGeo.translate(0, 0, -1.4);
  const stripeGeo = trackG(new THREE.BoxGeometry(0.32, 0.16, 0.08));

  for (let i = 0; i < 16; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = 12 + rng() * 50;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.hypot(x, z) < 11) continue;
    const gy = groundHeightAt(x, z);

    const bGroup = new THREE.Group();
    bGroup.position.set(x, gy, z);
    bGroup.rotation.y = rng() * Math.PI;
    const slab = new THREE.Mesh(barrierGeo, concreteMat);
    slab.castShadow = true;
    slab.receiveShadow = true;
    bGroup.add(slab);
    const stripe = new THREE.Mesh(stripeGeo, hazardGlowMat);
    stripe.position.set(0, 0.88, 1.42);
    bGroup.add(stripe);

    group.add(bGroup);
    obstacles.push({
      id: nextId++,
      x,
      z,
      radius: 1.55,
      kind: 'barrier',
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      alive: true,
      mesh: bGroup,
      respawnTimer: 0,
    });
  }

  // 5. Destructible explosive barrels, electric transformers & supply crates
  const barrelBodyGeo = trackG(new THREE.CylinderGeometry(0.55, 0.55, 1.45, 12));
  const barrelBandGeo = trackG(new THREE.TorusGeometry(0.56, 0.04, 6, 14));
  const transBodyGeo = trackG(new THREE.CylinderGeometry(0.62, 0.68, 1.8, 8));
  const crateCoreGeo = trackG(new THREE.BoxGeometry(1.36, 0.96, 1.06));
  const crateLidGeo = trackG(new THREE.BoxGeometry(1.44, 0.16, 1.14));
  const crateStrapGeo = trackG(new THREE.BoxGeometry(0.12, 1.02, 1.12));

  for (let i = 0; i < 24; i++) {
    const mod = i % 3;
    const kind: WorldObstacle['kind'] = mod === 0 ? 'barrel' : mod === 1 ? 'crate' : 'transformer';
    const ang = (i / 24) * Math.PI * 2 + (rng() - 0.5) * 0.2;
    const rad = 11 + rng() * 38;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const gy = groundHeightAt(x, z);

    const mesh = new THREE.Group();
    mesh.position.set(x, gy, z);
    if (kind === 'barrel') {
      const body = new THREE.Mesh(barrelBodyGeo, barrelMat);
      body.position.y = 0.72;
      body.castShadow = true;
      mesh.add(body);
      const bandTop = new THREE.Mesh(barrelBandGeo, metalMat);
      bandTop.rotation.x = Math.PI / 2;
      bandTop.position.y = 1.08;
      mesh.add(bandTop);
      const bandBot = new THREE.Mesh(barrelBandGeo, metalMat);
      bandBot.rotation.x = Math.PI / 2;
      bandBot.position.y = 0.36;
      mesh.add(bandBot);
      const cap = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 8)), hazardGlowMat);
      cap.position.set(0.18, 1.46, 0);
      mesh.add(cap);
    } else if (kind === 'transformer') {
      const body = new THREE.Mesh(transBodyGeo, transformerMat);
      body.position.y = 0.9;
      body.castShadow = true;
      mesh.add(body);
      const coil = new THREE.Mesh(barrelBandGeo, shockGlowMat);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 1.45;
      mesh.add(coil);
      const top = new THREE.Mesh(trackG(new THREE.OctahedronGeometry(0.28, 0)), shockGlowMat);
      top.position.y = 2.02;
      mesh.add(top);
    } else {
      mesh.rotation.y = rng() * Math.PI;
      const body = new THREE.Mesh(crateCoreGeo, crateMat);
      body.position.y = 0.48;
      body.castShadow = true;
      body.receiveShadow = true;
      mesh.add(body);
      const lid = new THREE.Mesh(crateLidGeo, metalMat);
      lid.position.y = 0.98;
      mesh.add(lid);
      const strapL = new THREE.Mesh(crateStrapGeo, metalMat);
      strapL.position.set(-0.42, 0.51, 0);
      mesh.add(strapL);
      const strapR = new THREE.Mesh(crateStrapGeo, metalMat);
      strapR.position.set(0.42, 0.51, 0);
      mesh.add(strapR);
      const latch = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.24, 0.14, 0.08)), hazardGlowMat);
      latch.position.set(0, 0.82, 0.55);
      mesh.add(latch);
    }

    group.add(mesh);
    obstacles.push({
      id: nextId++,
      x,
      z,
      radius: kind === 'crate' ? 0.95 : 0.88,
      kind,
      destructible: true,
      hp: kind === 'barrel' ? 28 : kind === 'transformer' ? 32 : 22,
      maxHp: kind === 'barrel' ? 28 : kind === 'transformer' ? 32 : 22,
      alive: true,
      mesh,
      respawnTimer: 0,
    });
  }

  // 6. Ambush zone rings (crossing spawns a mini-swarm + supply pod)
  const ambushRingGeo = trackG(new THREE.RingGeometry(4.2, 4.7, 32));
  ambushRingGeo.rotateX(-Math.PI / 2);
  const ambushMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0xc22e3d,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const ambushCoords = [
    { x: -18, z: 16 },
    { x: 22, z: -12 },
    { x: -8, z: -34 },
  ];
  ambushCoords.forEach((ac) => {
    const m = new THREE.Mesh(ambushRingGeo, ambushMat);
    m.position.set(ac.x, groundHeightAt(ac.x, ac.z) + 0.07, ac.z);
    group.add(m);
    ambushZones.push({ x: ac.x, z: ac.z, radius: 4.5, triggered: false, mesh: m });
  });

  // 7. Pre-allocated active enemy pool (zero runtime allocation during waves)
  const archetypeCycle: EnemyArchetypeId[] = [
    'shambler', 'shambler', 'shambler', 'shambler',
    'sprinter', 'sprinter',
    'brute',
    'spitter',
    'stalker',
  ];
  const enemyPool: EnemyEntity[] = [];
  for (let i = 0; i < POOL_CAPS.enemies; i++) {
    const arch: EnemyArchetypeId = i === POOL_CAPS.enemies - 1 ? 'boss' : archetypeCycle[i % archetypeCycle.length];
    const cfg = ENEMY_ARCHETYPES[arch];
    const rig = buildEnemyRig(arch, textures.contactShadow, cfg.scale);
    rig.root.visible = false;
    enemyGroup.add(rig.root);
    enemyPool.push({
      id: 2000 + i,
      x: 0,
      z: 0,
      radius: cfg.radius,
      active: false,
      alive: false,
      archetype: arch,
      eliteAffix: null,
      eliteColorHex: null,
      hp: cfg.baseHp,
      maxHp: cfg.baseHp,
      speed: cfg.speed,
      damage: cfg.damage,
      xpValue: cfg.xpValue,
      armor: arch === 'boss' ? 18 : arch === 'brute' ? 10 : 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      hitFlash: 0,
      dissolve: 0,
      dissolving: false,
      attackCooldown: 0,
      spitCooldown: 2.5 + (i % 5) * 0.4,
      bossPhaseTimer: 4.5,
      flankSign: i % 2 === 0 ? 1 : -1,
      burnTimer: 0,
      chillTimer: 0,
      poisonTimer: 0,
      shockTimer: 0,
      charmedTimer: 0,
      statusTickTimer: 0.4,
      rig,
    });
  }

  // 8. EXP Gems pool
  const gemGeo = trackG(new THREE.OctahedronGeometry(0.26, 0));
  const gemPool = new ObjectPool<ExpGem>(POOL_CAPS.gems, (i) => {
    const mat = trackM(new THREE.MeshBasicMaterial({ color: 0x56d8ff }));
    const mesh = new THREE.Mesh(gemGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    return {
      id: 5000 + i,
      active: false,
      x: 0,
      z: 0,
      radius: 0.45,
      value: 10,
      isHighValue: false,
      vx: 0,
      vz: 0,
      age: 0,
      mesh,
      mat,
    };
  });

  // 9. Supply Pods pool (Medkit, Omega Magnet, EMP, Gold Cache)
  const podOuterGeo = trackG(new THREE.CylinderGeometry(0.55, 0.72, 0.85, 8));
  const podCoreGeo = trackG(new THREE.OctahedronGeometry(0.32, 0));
  const podPool = new ObjectPool<SupplyPod>(POOL_CAPS.supplyPods, (i) => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(podOuterGeo, metalMat);
    base.position.y = 0.42;
    g.add(base);
    const coreMat = trackM(new THREE.MeshBasicMaterial({ color: 0x78c982 }));
    const core = new THREE.Mesh(podCoreGeo, coreMat);
    core.position.y = 1.25;
    g.add(core);
    g.visible = false;
    group.add(g);
    return {
      id: 6000 + i,
      active: false,
      kind: 'medkit',
      x: 0,
      z: 0,
      radius: 1.0,
      age: 0,
      mesh: g,
      coreMat,
    };
  });

  // 10. Enemy Acid / Boss AoE Telegraph Hazard rings
  const hazGeo = trackG(new THREE.RingGeometry(0.18, 1.0, 28));
  hazGeo.rotateX(-Math.PI / 2);
  const hazardPool = new ObjectPool<EnemyHazard>(POOL_CAPS.hazards, () => {
    const mat = trackM(
      new THREE.MeshBasicMaterial({
        color: 0x7cc957,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(hazGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      x: 0,
      z: 0,
      radius: 2.5,
      damage: 14,
      age: 0,
      telegraphTime: 1.1,
      detonated: false,
      isBoss: false,
      mesh,
      mat,
    };
  });

  poiMarkers.push({ x: 0, z: 0, label: 'Highway Zero', kind: 'highway' });

  function spawnEnemy(
    archetype: EnemyArchetypeId,
    x: number,
    z: number,
    waveScale: number,
    eliteAffix: EliteAffix | null = null
  ): EnemyEntity | null {
    const slot = enemyPool.find((e) => !e.active && e.archetype === archetype);
    if (!slot) return null;
    const cfg = ENEMY_ARCHETYPES[archetype];
    const affixCfg = eliteAffix ? ELITE_AFFIXES.find((a) => a.id === eliteAffix) : undefined;

    slot.active = true;
    slot.alive = true;
    slot.dissolving = false;
    slot.dissolve = 0;
    slot.hitFlash = 0;
    slot.eliteAffix = eliteAffix;
    slot.eliteColorHex = affixCfg ? affixCfg.colorHex : null;
    slot.x = x;
    slot.z = z;
    slot.vx = 0;
    slot.vz = 0;
    slot.knockVx = 0;
    slot.knockVz = 0;
    slot.maxHp = Math.round(cfg.baseHp * waveScale * (affixCfg ? affixCfg.hpMult : 1));
    slot.hp = slot.maxHp;
    slot.speed = cfg.speed * (affixCfg ? affixCfg.spdMult : 1);
    slot.damage = Math.round(cfg.damage * (1 + (waveScale - 1) * 0.35));
    slot.xpValue = Math.round(cfg.xpValue * (affixCfg ? 2.5 : 1));
    slot.burnTimer = 0;
    slot.chillTimer = 0;
    slot.poisonTimer = 0;
    slot.shockTimer = 0;
    slot.charmedTimer = 0;
    slot.attackCooldown = 0.4;
    slot.spitCooldown = 2.6 + Math.random() * 1.4;
    slot.bossPhaseTimer = 4.2;
    slot.rig.root.position.set(x, groundHeightAt(x, z), z);
    slot.rig.root.scale.setScalar(cfg.scale * (affixCfg ? 1.18 : 1.0));
    slot.rig.root.visible = true;
    return slot;
  }

  function spawnGem(x: number, z: number, value: number): void {
    const g = gemPool.acquire(true);
    if (!g) return;
    g.x = x + (Math.random() - 0.5) * 0.6;
    g.z = z + (Math.random() - 0.5) * 0.6;
    g.value = value;
    g.isHighValue = value >= 24;
    g.age = 0;
    g.mat.color.setHex(value >= 80 ? 0xff70b8 : value >= 24 ? 0xf5c542 : 0x56d8ff);
    g.mesh.scale.setScalar(value >= 80 ? 1.45 : value >= 24 ? 1.18 : 0.92);
    g.mesh.position.set(g.x, groundHeightAt(g.x, g.z) + 0.55, g.z);
    g.mesh.visible = true;
  }

  function spawnSupplyPod(x: number, z: number, kind: SupplyKind): void {
    const p = podPool.acquire(true);
    if (!p) return;
    p.kind = kind;
    p.x = x;
    p.z = z;
    p.age = 0;
    p.coreMat.color.setHex(
      kind === 'medkit' ? 0x78c982 : kind === 'magnet' ? 0x64a2ff : kind === 'emp' ? 0xe06738 : 0xf5c542
    );
    p.mesh.position.set(x, groundHeightAt(x, z), z);
    p.mesh.visible = true;
  }

  function spawnHazard(x: number, z: number, radius: number, damage: number, telegraphTime: number, isBoss: boolean): void {
    const h = hazardPool.acquire(true);
    if (!h) return;
    h.x = x;
    h.z = z;
    h.radius = radius;
    h.damage = damage;
    h.age = 0;
    h.telegraphTime = telegraphTime;
    h.detonated = false;
    h.isBoss = isBoss;
    h.mat.color.setHex(isBoss ? 0xc22e3d : 0x7cc957);
    h.mat.opacity = 0.25;
    h.mesh.position.set(x, groundHeightAt(x, z) + 0.08, z);
    h.mesh.scale.setScalar(radius);
    h.mesh.visible = true;
  }

  function clearDynamic(): void {
    for (const e of enemyPool) {
      e.active = false;
      e.alive = false;
      e.dissolving = false;
      e.rig.root.visible = false;
    }
    for (const g of gemPool.items) {
      g.active = false;
      g.mesh.visible = false;
    }
    gemPool.clear();
    for (const p of podPool.items) {
      p.active = false;
      p.mesh.visible = false;
    }
    podPool.clear();
    for (const h of hazardPool.items) {
      h.active = false;
      h.mesh.visible = false;
    }
    hazardPool.clear();
    for (const z of ambushZones) {
      z.triggered = false;
      z.mesh.visible = true;
    }
    for (const o of obstacles) {
      if (o.destructible) {
        o.alive = true;
        o.hp = o.maxHp;
        o.respawnTimer = 0;
        o.mesh.visible = true;
      }
    }
  }

  return {
    group,
    obstacles,
    ambushZones,
    lampLights,
    poiMarkers,
    enemyGroup,
    gemPool,
    podPool,
    hazardPool,
    enemyPool,
    spawnEnemy,
    spawnGem,
    spawnSupplyPod,
    spawnHazard,
    clearDynamic,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      enemyPool.forEach((e) => e.rig.dispose());
    },
  };
}
