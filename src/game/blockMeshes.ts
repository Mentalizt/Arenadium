import * as THREE from 'three';
import {
  BOT_SPEC,
  BUILDABLE_CATALOG,
  BuildableBlockKind,
  FAN_SPEC,
  HAZARD_SPEC,
  MOVING_BLOCK_SPEC,
} from './arenaPhysics';
import { bakeNeutralShading, mixColorWithEmissive } from './unlitShading';

const sharedBlockGeoCache = new Map<string, THREE.BufferGeometry>();

function getSharedShadedGeo(
  key: string,
  factory: () => THREE.BufferGeometry,
): THREE.BufferGeometry {
  let geo = sharedBlockGeoCache.get(key);
  if (!geo) {
    geo = bakeNeutralShading(factory());
    sharedBlockGeoCache.set(key, geo);
  }
  return geo;
}

export interface FanWindStream {
  mesh: THREE.Mesh;
  kind: 'tube' | 'ring';
  phase: number;
  speed: number;
  baseY: number;
  baseZ: number;
  baseLen: number;
}

export interface BlockMeshHandles {
  root: THREE.Group;
  spikePlate?: THREE.Group;
  spinnerPivot?: THREE.Group;
  fireTurretPivot?: THREE.Group;
  fireFwdOuter?: THREE.Mesh;
  fireFwdCore?: THREE.Mesh;
  fireBwdOuter?: THREE.Mesh;
  fireBwdCore?: THREE.Mesh;
  crossbowLoadedBolt?: THREE.Group;
  movingArrowGroup?: THREE.Group;
  fanBladePivot?: THREE.Group;
  fanWindStreams?: FanWindStream[];
  botFacingGroup?: THREE.Group;
  bombBeacon?: THREE.Mesh;
  bombCoreRing?: THREE.Mesh;
  launcherPlate?: THREE.Group;
  fragileCrackGroups?: THREE.Group[];
  fragileSlabMat?: THREE.MeshBasicMaterial;
  teleporterRing?: THREE.Mesh;
  teleporterBeam?: THREE.Mesh;
  teleporterMats?: THREE.Material[];
  bhCoreMesh?: THREE.Mesh;
  bhOrbitGroup?: THREE.Group;
  mineLed?: THREE.Mesh;
  setGhostValid?: (valid: boolean) => void;
  dispose: () => void;
}

export interface BoltMeshHandle {
  root: THREE.Group;
  dispose: () => void;
}

export interface FloatingCorpseMeshHandle {
  root: THREE.Group;
  body: THREE.Group;
  dispose: () => void;
}

export function createFloatingCorpseMesh(teamHex: number): FloatingCorpseMeshHandle {
  const materials: THREE.Material[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  // Lie horizontally along Z axis (centered around body midpoint so half floats above water)
  body.rotation.x = -Math.PI / 2;
  body.position.set(0, -0.02, 0.5);
  root.add(body);

  const r = 0.25;
  const bootMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x1e293b, vertexColors: true }),
  );
  const torsoMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0, vertexColors: true }),
  );
  const teamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: mixColorWithEmissive(teamHex, teamHex, 0.4),
      vertexColors: true,
    }),
  );

  const boots = new THREE.Mesh(
    getSharedShadedGeo('corpse_boots', () => new THREE.CylinderGeometry(r * 0.94, r, 0.12, 14)),
    bootMat,
  );
  boots.position.y = 0.06;
  body.add(boots);

  const lowerTorso = new THREE.Mesh(
    getSharedShadedGeo('corpse_ltorso', () => new THREE.CylinderGeometry(r * 0.93, r * 0.94, 0.28, 14)),
    torsoMat,
  );
  lowerTorso.position.y = 0.26;
  body.add(lowerTorso);

  const belt = new THREE.Mesh(
    getSharedShadedGeo('corpse_belt', () => new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.08, 14)),
    teamMat,
  );
  belt.position.y = 0.44;
  body.add(belt);

  const upperTorso = new THREE.Mesh(
    getSharedShadedGeo('corpse_utorso', () => new THREE.CylinderGeometry(r * 0.9, r * 0.93, 0.16, 14)),
    torsoMat,
  );
  upperTorso.position.y = 0.56;
  body.add(upperTorso);

  const collar = new THREE.Mesh(
    getSharedShadedGeo('corpse_collar', () => new THREE.CylinderGeometry(r * 0.76, r * 0.9, 0.08, 14)),
    bootMat,
  );
  collar.position.y = 0.68;
  body.add(collar);

  const helmet = new THREE.Mesh(
    getSharedShadedGeo('corpse_helmet', () => new THREE.CylinderGeometry(r * 0.76, r * 0.78, 0.28, 14)),
    teamMat,
  );
  helmet.position.y = 0.86;
  body.add(helmet);

  return {
    root,
    body,
    dispose: () => {
      materials.forEach((m) => m.dispose());
    },
  };
}

function populateCrossbowBoltGroup(
  group: THREE.Group,
  trackMat: <T extends THREE.Material>(m: T) => T,
  ghost: boolean = false,
): void {
  const shaftGeo = getSharedShadedGeo('bolt_shaft', () => {
    const g = new THREE.CylinderGeometry(0.045, 0.045, 0.72, 8);
    g.rotateZ(-Math.PI / 2);
    return g;
  });
  const shaftMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd97706,
      vertexColors: true,
      transparent: ghost,
      opacity: ghost ? 0.75 : 1,
    }),
  );
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  group.add(shaft);

  const tipGeo = getSharedShadedGeo('bolt_tip', () => {
    const g = new THREE.ConeGeometry(0.09, 0.24, 6);
    g.rotateZ(-Math.PI / 2);
    return g;
  });
  const tipMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: mixColorWithEmissive(0xf1f5f9, 0x38bdf8, 0.45),
      vertexColors: true,
      transparent: ghost,
      opacity: ghost ? 0.85 : 1,
    }),
  );
  const tip = new THREE.Mesh(tipGeo, tipMat);
  tip.position.x = 0.42;
  group.add(tip);

  const fletchGeo = getSharedShadedGeo('bolt_fletch', () => new THREE.BoxGeometry(0.18, 0.14, 0.03));
  const fletchMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: ghost,
      opacity: ghost ? 0.8 : 1,
    }),
  );
  const f1 = new THREE.Mesh(fletchGeo, fletchMat);
  f1.position.x = -0.32;
  group.add(f1);
}

let cachedBoltAssets: {
  shaftGeo: THREE.BufferGeometry;
  tipGeo: THREE.BufferGeometry;
  fletchGeo: THREE.BufferGeometry;
  shaftMat: THREE.MeshBasicMaterial;
  tipMat: THREE.MeshBasicMaterial;
  fletchMat: THREE.MeshBasicMaterial;
} | null = null;

function getSharedBoltAssets() {
  if (!cachedBoltAssets) {
    const shaftGeo = getSharedShadedGeo('bolt_shaft', () => {
      const g = new THREE.CylinderGeometry(0.045, 0.045, 0.72, 8);
      g.rotateZ(-Math.PI / 2);
      return g;
    });
    const tipGeo = getSharedShadedGeo('bolt_tip', () => {
      const g = new THREE.ConeGeometry(0.09, 0.24, 6);
      g.rotateZ(-Math.PI / 2);
      return g;
    });
    const fletchGeo = getSharedShadedGeo('bolt_fletch', () => new THREE.BoxGeometry(0.18, 0.14, 0.03));
    cachedBoltAssets = {
      shaftGeo,
      tipGeo,
      fletchGeo,
      shaftMat: new THREE.MeshBasicMaterial({ color: 0xd97706, vertexColors: true }),
      tipMat: new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xf1f5f9, 0x38bdf8, 0.45),
        vertexColors: true,
      }),
      fletchMat: new THREE.MeshBasicMaterial({ color: 0xef4444 }),
    };
  }
  return cachedBoltAssets;
}

export function createCrossbowBoltMesh(): BoltMeshHandle {
  const root = new THREE.Group();
  const assets = getSharedBoltAssets();

  const shaft = new THREE.Mesh(assets.shaftGeo, assets.shaftMat);
  root.add(shaft);

  const tip = new THREE.Mesh(assets.tipGeo, assets.tipMat);
  tip.position.x = 0.42;
  root.add(tip);

  const f1 = new THREE.Mesh(assets.fletchGeo, assets.fletchMat);
  f1.position.x = -0.32;
  root.add(f1);

  return {
    root,
    // Geometries & materials are shared singletons across fired bolts
    dispose: () => {},
  };
}

export function createBuildableBlockMesh(
  kind: BuildableBlockKind,
  options: { ghost?: boolean } = {},
): BlockMeshHandles {
  const ghost = Boolean(options.ghost);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const shadeGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    bakeNeutralShading(g);
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const root = new THREE.Group();
  const baseBodyColor =
    kind === 'spike_4x4'
      ? 0x3b2f3c
      : kind === 'spinner_4x4'
        ? 0x2d3748
        : kind === 'sticky_4x4'
          ? 0x451a03
          : kind === 'ice_4x4'
            ? 0x1d4066
            : kind === 'launcher_4x4'
              ? 0x1e293b
              : kind === 'fragile_4x4'
                ? 0x92400e
                : kind === 'barbed_4x4'
                  ? 0x334155
                  : kind === 'fire_1x1'
                    ? 0x3f2e26
                    : kind === 'crossbow_1x1'
                      ? 0x2a2730
                      : kind === 'moving_2x2'
                        ? 0x1e3a5f
                        : kind === 'wall_air'
                          ? 0x2e294e
                          : kind === 'fan_wall'
                            ? 0x1f3646
                            : kind === 'teleporter_1x1'
                              ? 0x0f172a
                              : kind === 'blackhole_1x1'
                                ? 0x05050a
                                : kind === 'mine_1x1'
                                  ? 0x365314
                                  : kind === 'bot_16x24'
                                    ? 0x1e293b
                                    : kind === 'bomb_4x6'
                                      ? 0x18181b
                                      : 0x334155;

  const baseMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: baseBodyColor,
      vertexColors: true,
      transparent: ghost,
      opacity: ghost ? 0.56 : 1,
      depthWrite: !ghost,
    }),
  );
  const capColor =
    kind === 'moving_2x2'
      ? 0x38bdf8
      : kind === 'wall_air'
        ? 0x64748b
        : kind === 'fan_wall'
          ? 0x0ea5e9
          : kind === 'sticky_4x4'
            ? 0xd97706
            : kind === 'ice_4x4'
              ? 0xbae6fd
              : kind === 'launcher_4x4'
                ? 0x334155
                : kind === 'fragile_4x4'
                  ? 0xfbbf24
                  : kind === 'teleporter_1x1'
                    ? 0x22d3ee
                    : kind === 'blackhole_1x1'
                      ? 0x7c3aed
                      : kind === 'mine_1x1'
                        ? 0x4d7c0f
                        : kind === 'bot_16x24'
                          ? 0xf59e0b
                          : kind === 'bomb_4x6'
                            ? 0x3f3f46
                            : 0x475569;
  const capMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: capColor,
      vertexColors: true,
      transparent: ghost,
      opacity: ghost ? 0.62 : 1,
      depthWrite: !ghost,
    }),
  );

  const entry = BUILDABLE_CATALOG.find((c) => c.kind === kind)!;
  const w = entry.baseWidth;
  const d = entry.baseDepth;
  const h = entry.height;
  const thickness = entry.thickness;
  const bottomY = h - thickness;

  const accentHex =
    kind === 'spike_4x4'
      ? 0xf43f5e
      : kind === 'spinner_4x4'
        ? 0xf97316
        : kind === 'sticky_4x4'
          ? 0xf59e0b
          : kind === 'ice_4x4'
            ? 0x38bdf8
            : kind === 'launcher_4x4'
              ? 0x22c55e
              : kind === 'fragile_4x4'
                ? 0xf59e0b
                : kind === 'barbed_4x4'
                  ? 0xef4444
                  : kind === 'fire_1x1'
                    ? 0xf59e0b
                    : kind === 'crossbow_1x1'
                      ? 0x10b981
                      : kind === 'moving_2x2'
                        ? 0x22d3ee
                        : kind === 'wall_air'
                          ? 0xa855f7
                          : kind === 'fan_wall'
                            ? 0x06b6d4
                            : kind === 'teleporter_1x1'
                              ? 0x22d3ee
                              : kind === 'blackhole_1x1'
                                ? 0xa855f7
                                : kind === 'mine_1x1'
                                  ? 0xef4444
                                  : kind === 'bot_16x24'
                                    ? 0xf59e0b
                                    : kind === 'bomb_4x6'
                                      ? 0xef4444
                                      : kind === 'flat_2x6'
                                        ? 0x38bdf8
                                        : 0x94a3b8;

  const bandMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: mixColorWithEmissive(accentHex, accentHex, ghost ? 0.3 : 0.45),
      vertexColors: true,
      transparent: ghost,
      opacity: ghost ? 0.65 : 1,
      depthWrite: !ghost,
    }),
  );

  let spikePlate: THREE.Group | undefined;
  let spinnerPivot: THREE.Group | undefined;
  let fireTurretPivot: THREE.Group | undefined;
  let fireFwdOuter: THREE.Mesh | undefined;
  let fireFwdCore: THREE.Mesh | undefined;
  let fireBwdOuter: THREE.Mesh | undefined;
  let fireBwdCore: THREE.Mesh | undefined;
  let crossbowLoadedBolt: THREE.Group | undefined;
  let movingArrowGroup: THREE.Group | undefined;
  let fanBladePivot: THREE.Group | undefined;
  let fanWindStreams: FanWindStream[] | undefined;
  let botFacingGroup: THREE.Group | undefined;
  let bombBeacon: THREE.Mesh | undefined;
  let bombCoreRing: THREE.Mesh | undefined;
  let launcherPlate: THREE.Group | undefined;
  let fragileCrackGroups: THREE.Group[] | undefined;
  let fragileSlabMat: THREE.MeshBasicMaterial | undefined;
  let teleporterRing: THREE.Mesh | undefined;
  let teleporterBeam: THREE.Mesh | undefined;
  let teleporterMats: THREE.Material[] | undefined;
  let bhCoreMesh: THREE.Mesh | undefined;
  let bhOrbitGroup: THREE.Group | undefined;
  let mineLed: THREE.Mesh | undefined;

  if (kind === 'bomb_4x6') {
    // Round 32x32x32px (1x1x1 unit) fuse bomb floating 4 units off the floor (y: 4.00 -> 5.00)
    const sphereCenterY = bottomY + 0.46; // 4.46
    const bombShellMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x27272a,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.7 : 1,
      }),
    );
    const bombSphere = new THREE.Mesh(
      shadeGeo(new THREE.SphereGeometry(0.46, 20, 14)),
      bombShellMat,
    );
    bombSphere.position.y = sphereCenterY;
    root.add(bombSphere);

    // Metallic fuse cap collar on top of sphere
    const collar = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.13, 0.16, 0.12, 12)),
      capMat,
    );
    collar.position.y = bottomY + 0.9; // 4.90
    root.add(collar);

    // Curved braided fuse cord
    const fuseCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, bottomY + 0.94, 0),
      new THREE.Vector3(0.1, bottomY + 1.15, 0.04),
      new THREE.Vector3(0.22, bottomY + 1.24, 0.1),
    );
    const fuseMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd6b88d,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.78 : 1,
      }),
    );
    const fuseMesh = new THREE.Mesh(
      shadeGeo(new THREE.TubeGeometry(fuseCurve, 10, 0.032, 6, false)),
      fuseMat,
    );
    root.add(fuseMesh);

    // Burning ember spark at fuse tip
    bombBeacon = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.095, 10, 8)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: ghost,
          opacity: ghost ? 0.85 : 1,
        }),
      ),
    );
    bombBeacon.position.set(0.22, bottomY + 1.24, 0.1);
    root.add(bombBeacon);

    // Outer orange spark halo around fuse tip
    bombCoreRing = new THREE.Mesh(
      shadeGeo(new THREE.TorusGeometry(0.13, 0.025, 6, 14)),
      bandMat,
    );
    bombCoreRing.position.set(0.22, bottomY + 1.24, 0.1);
    root.add(bombCoreRing);

    // Ghost 4x4 blast footprint guide at y = 4.02
    if (ghost) {
      const blastRingPts = [
        new THREE.Vector3(-2, bottomY + 0.02, -2),
        new THREE.Vector3(2, bottomY + 0.02, -2),
        new THREE.Vector3(2, bottomY + 0.02, 2),
        new THREE.Vector3(-2, bottomY + 0.02, 2),
        new THREE.Vector3(-2, bottomY + 0.02, -2),
      ];
      const blastGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(blastRingPts));
      const blastLineMat = trackMat(
        new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.92,
        }),
      );
      const blastLine = new THREE.Line(blastGeo, blastLineMat);
      root.add(blastLine);
    }
  } else if (kind === 'moving_2x2') {
    // 1-unit thick floating platform spanning Y = 3.00 -> 4.00
    const lowerH = 0.58;
    const lower = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, lowerH, d)),
      baseMat,
    );
    lower.position.y = bottomY + lowerH / 2;
    root.add(lower);

    const bandH = 0.16;
    const band = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w - 0.1, bandH, d - 0.1)),
      bandMat,
    );
    band.position.y = bottomY + lowerH + bandH / 2;
    root.add(band);

    const deckH = 0.26;
    const deck = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, deckH, d)),
      capMat,
    );
    deck.position.y = h - deckH / 2;
    root.add(deck);

    // 4 bottom hover thrusters so the airborne 1u slab reads clearly in 3D
    const podGeo = shadeGeo(new THREE.CylinderGeometry(0.18, 0.24, 0.1, 8));
    for (const px of [-0.66, 0.66]) {
      for (const pz of [-0.66, 0.66]) {
        const pod = new THREE.Mesh(podGeo, bandMat);
        pod.position.set(px, bottomY + 0.05, pz);
        root.add(pod);
      }
    }
  } else if (kind === 'wall_air') {
    // 0.5 x 4 x 2 aerial wall spanning Y = 4.00 -> 6.00 (4 units above ground)
    const trimH = 0.12;
    const lowerTrim = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w + 0.03, trimH, d + 0.03)),
      bandMat,
    );
    lowerTrim.position.y = bottomY + trimH / 2;
    root.add(lowerTrim);

    const bodyH = thickness - 0.56; // 1.44
    const wallBody = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, bodyH, d)),
      baseMat,
    );
    wallBody.position.y = bottomY + trimH + bodyH / 2;
    root.add(wallBody);

    const midBandH = 0.16;
    const midBand = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w + 0.03, midBandH, d + 0.03)),
      bandMat,
    );
    midBand.position.y = bottomY + trimH + bodyH + midBandH / 2;
    root.add(midBand);

    const capH = 0.28;
    const topCap = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w + 0.02, capH, d + 0.02)),
      capMat,
    );
    topCap.position.y = h - capH / 2;
    root.add(topCap);

    // Subtle underside anchor pads at y = 4.00
    const padGeo = shadeGeo(new THREE.BoxGeometry(w * 0.72, 0.08, 0.44));
    for (const pz of [-1.45, 0, 1.45]) {
      const pad = new THREE.Mesh(padGeo, capMat);
      pad.position.set(0, bottomY + 0.04, pz);
      root.add(pad);
    }
  } else if (kind === 'fan_wall') {
    // 0.5 x 2 x 2 aerial fan wall structure spanning Y = 4.00 -> 6.00
    const trimH = 0.14;
    const lowerTrim = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w + 0.04, trimH, d + 0.04)),
      bandMat,
    );
    lowerTrim.position.y = bottomY + trimH / 2;
    root.add(lowerTrim);

    const topCap = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w + 0.04, trimH, d + 0.04)),
      bandMat,
    );
    topCap.position.y = h - trimH / 2;
    root.add(topCap);

    // Side pillars flanking the turbine opening
    const sidePillarGeo = shadeGeo(new THREE.BoxGeometry(w, thickness - trimH * 2, 0.24));
    for (const pz of [-d / 2 + 0.12, d / 2 - 0.12]) {
      const pillar = new THREE.Mesh(sidePillarGeo, baseMat);
      pillar.position.set(0, bottomY + thickness / 2, pz);
      root.add(pillar);
    }

    // Back grille casing & circular shroud ring facing +X
    const shroudMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const shroudRing = new THREE.Mesh(
      shadeGeo(new THREE.TorusGeometry(0.76, 0.1, 8, 20)),
      capMat,
    );
    shroudRing.rotation.y = Math.PI / 2;
    shroudRing.position.set(0.08, bottomY + thickness / 2, 0);
    root.add(shroudRing);

    const rearBacking = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.72, 0.72, 0.26, 16)),
      shroudMat,
    );
    rearBacking.rotation.z = Math.PI / 2;
    rearBacking.position.set(-0.08, bottomY + thickness / 2, 0);
    root.add(rearBacking);
  } else if (kind === 'barbed_4x4') {
    // 4 x 4 x 1 aerial barbed wire above 4 units (Y = 4.00 -> 5.00)
    const wireSteelMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const barbMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xf87171, 0x991b1b, 0.35),
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.7 : 1,
      }),
    );

    const postGeo = shadeGeo(new THREE.BoxGeometry(0.14, 1.0, 0.14));
    for (const px of [-1.88, 1.88]) {
      for (const pz of [-1.88, 1.88]) {
        const post = new THREE.Mesh(postGeo, baseMat);
        post.position.set(px, bottomY + 0.5, pz);
        root.add(post);
      }
    }

    const railXGeo = new THREE.CylinderGeometry(0.032, 0.032, 3.84, 6);
    railXGeo.rotateZ(Math.PI / 2);
    shadeGeo(railXGeo);
    const railZGeo = new THREE.CylinderGeometry(0.032, 0.032, 3.84, 6);
    railZGeo.rotateX(Math.PI / 2);
    shadeGeo(railZGeo);

    const barbGeo = shadeGeo(new THREE.OctahedronGeometry(0.11, 0));
    for (const ry of [bottomY + 0.28, bottomY + 0.72]) {
      for (const pz of [-1.86, 0, 1.86]) {
        const rx = new THREE.Mesh(railXGeo, wireSteelMat);
        rx.position.set(0, ry, pz);
        root.add(rx);
      }
      for (const px of [-1.86, 0, 1.86]) {
        const rz = new THREE.Mesh(railZGeo, wireSteelMat);
        rz.position.set(px, ry, 0);
        root.add(rz);
      }
      for (const bx of [-1.35, -0.45, 0.45, 1.35]) {
        for (const bz of [-1.86, 0, 1.86]) {
          const barb = new THREE.Mesh(barbGeo, barbMat);
          barb.position.set(bx, ry, bz);
          barb.rotation.set(0.6, bx + bz, 0.5);
          root.add(barb);
        }
      }
      for (const bz of [-1.35, -0.45, 0.45, 1.35]) {
        for (const bx of [-1.86, 1.86]) {
          const barb = new THREE.Mesh(barbGeo, barbMat);
          barb.position.set(bx, ry, bz);
          barb.rotation.set(0.4, bx + bz, 0.7);
          root.add(barb);
        }
      }
    }
  } else if (kind === 'bot_16x24') {
    // Grounded 16x16x24px (0.5 x 0.5 x 0.75 u) patrol bot sitting at Y = 4.00 -> 4.75
    // Bot geometry is mounted inside botFacingGroup below so it rotates smoothly toward patrol/chase dir
  } else if (kind === 'fragile_4x4') {
    // 4 x 4 x 1 fragile platform spanning Y = 3.00 -> 4.00 (1u thick, 3u above floor)
    fragileSlabMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xd97706, 0x78350f, 0.22),
        vertexColors: true,
        transparent: true,
        opacity: ghost ? 0.65 : 0.94,
        depthWrite: !ghost,
      }),
    );
    const slab = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w - 0.04, thickness, d - 0.04)),
      fragileSlabMat,
    );
    slab.position.y = bottomY + thickness / 2;
    root.add(slab);

    const trimFrame = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, 0.16, d)),
      baseMat,
    );
    trimFrame.position.y = bottomY + 0.08;
    root.add(trimFrame);

    const sideBand = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w + 0.02, 0.12, d + 0.02)),
      bandMat,
    );
    sideBand.position.y = bottomY + thickness * 0.55;
    root.add(sideBand);

    // Progressive 3-stage crack overlays revealed at 0.5s, 1.0s, and 1.5s while stood on
    const crackMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x1c1917,
        transparent: ghost,
        opacity: ghost ? 0.75 : 1,
      }),
    );
    const fissureGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: ghost ? 0.6 : 0.9,
      }),
    );
    const stage1 = new THREE.Group();
    const stage2 = new THREE.Group();
    const stage3 = new THREE.Group();
    const mkCrackBar = (len: number, widthBar: number, cx: number, cz: number, rotY: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(len, 0.035, widthBar)),
        mat,
      );
      m.position.set(cx, h + 0.008, cz);
      m.rotation.y = rotY;
      return m;
    };
    // Stage 1 (0.5s): subtle center hairline cracks
    stage1.add(mkCrackBar(1.3, 0.06, -0.3, -0.2, 0.55, crackMat));
    stage1.add(mkCrackBar(1.0, 0.05, 0.35, 0.25, -0.68, crackMat));
    // Stage 2 (1.0s): spreading dark & amber fractures
    stage2.add(mkCrackBar(2.4, 0.085, 0.1, -0.5, -0.35, crackMat));
    stage2.add(mkCrackBar(2.1, 0.08, -0.65, 0.55, 0.85, crackMat));
    stage2.add(mkCrackBar(1.5, 0.05, -0.15, 0.05, 0.22, fissureGlowMat));
    // Stage 3 (1.5s): heavy shattering fissures across entire slab
    stage3.add(mkCrackBar(3.4, 0.11, 0, 0, 0.78, crackMat));
    stage3.add(mkCrackBar(3.2, 0.11, 0.1, -0.1, -0.78, crackMat));
    stage3.add(mkCrackBar(2.8, 0.075, 0, 0, 0.15, fissureGlowMat));

    stage1.visible = ghost;
    stage2.visible = false;
    stage3.visible = false;
    root.add(stage1, stage2, stage3);
    fragileCrackGroups = [stage1, stage2, stage3];
  } else if (kind === 'teleporter_1x1') {
    // Ultra-thin glowing portal layer on top of deck blocks (y: 4.00 -> 4.05) so boots never clip inside
    const padBase = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.47, 0.49, 0.024, 22)),
      baseMat,
    );
    padBase.position.y = bottomY + 0.012;
    root.add(padBase);

    const portalMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: ghost ? 0.65 : 0.92,
      }),
    );
    const beamMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: ghost ? 0.16 : 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    teleporterMats = [portalMat, beamMat];

    const disc = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.39, 0.39, 0.018, 22)),
      portalMat,
    );
    disc.position.y = bottomY + 0.032;
    root.add(disc);

    teleporterRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.42, 0.02, 8, 24)),
      portalMat,
    );
    teleporterRing.rotation.x = Math.PI / 2;
    teleporterRing.position.y = bottomY + 0.075;
    root.add(teleporterRing);

    teleporterBeam = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.38, 0.4, 0.58, 18, 1, true)),
      beamMat,
    );
    teleporterBeam.position.y = bottomY + 0.32;
    teleporterBeam.renderOrder = 6;
    root.add(teleporterBeam);
  } else if (kind === 'blackhole_1x1') {
    // 1x1x1 gravitational singularity floating 4u above floor (y: 4.00 -> 5.00, center y=4.5)
    const centerY = bottomY + 0.5;
    const bhMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x05050a,
        transparent: ghost,
        opacity: ghost ? 0.78 : 1,
      }),
    );
    bhCoreMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.34, 20, 14)), bhMat);
    bhCoreMesh.position.y = centerY;
    root.add(bhCoreMesh);

    bhOrbitGroup = new THREE.Group();
    bhOrbitGroup.position.y = centerY;

    const innerGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: ghost ? 0.65 : 0.9,
      }),
    );
    const outerAccretionMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7c3aed,
        transparent: true,
        opacity: ghost ? 0.48 : 0.75,
        depthWrite: false,
      }),
    );

    const photonRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.41, 0.032, 8, 24)),
      innerGlowMat,
    );
    photonRing.rotation.x = Math.PI / 2.2;
    bhOrbitGroup.add(photonRing);

    const accretionRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.62, 0.048, 8, 28)),
      outerAccretionMat,
    );
    accretionRing.rotation.x = Math.PI / 2.3;
    accretionRing.rotation.y = 0.35;
    bhOrbitGroup.add(accretionRing);

    const particleGeo = trackGeo(new THREE.SphereGeometry(0.055, 8, 6));
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const orb = new THREE.Mesh(particleGeo, innerGlowMat);
      orb.position.set(Math.cos(ang) * 0.78, Math.sin(ang * 2) * 0.14, Math.sin(ang) * 0.78);
      bhOrbitGroup.add(orb);
    }
    root.add(bhOrbitGroup);

    if (ghost) {
      // 6-unit pull radius preview ring
      const pullPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        pullPts.push(new THREE.Vector3(Math.cos(a) * 6.0, bottomY + 0.04, Math.sin(a) * 6.0));
      }
      const pullLine = new THREE.Line(
        trackGeo(new THREE.BufferGeometry().setFromPoints(pullPts)),
        trackMat(
          new THREE.LineBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.75,
          }),
        ),
      );
      root.add(pullLine);
    }
  } else if (kind === 'mine_1x1') {
    // Tactical octagonal proximity mine sitting on top of deck blocks (y: 4.00 -> 4.22)
    const body = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.4, 0.46, 0.14, 8)),
      baseMat,
    );
    body.position.y = bottomY + 0.07;
    root.add(body);

    const hazardRing = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.32, 0.35, 0.04, 8)),
      capMat,
    );
    hazardRing.position.y = bottomY + 0.15;
    root.add(hazardRing);

    const pressurePlate = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 12)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x1e293b,
          vertexColors: true,
          transparent: ghost,
          opacity: ghost ? 0.7 : 1,
        }),
      ),
    );
    pressurePlate.position.y = bottomY + 0.18;
    root.add(pressurePlate);

    mineLed = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.085, 10, 8)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: ghost,
          opacity: ghost ? 0.85 : 1,
        }),
      ),
    );
    mineLed.position.y = bottomY + 0.22;
    root.add(mineLed);
  } else if (kind === 'launcher_4x4') {
    // 4x4x4 mechanical spring launcher block (y: 0 -> 4) with flush-recessed top ramp
    const lower = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, h - 0.55, d)),
      baseMat,
    );
    lower.position.y = (h - 0.55) / 2; // 0..3.45
    root.add(lower);

    const band = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w - 0.12, 0.2, d - 0.12)),
      bandMat,
    );
    band.position.y = h - 0.45; // 3.45..3.65
    root.add(band);

    // Recessed bay floor at y = 3.65..3.76 and 4 perimeter rim beams flush at top y = 4.00
    const bayFloor = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, 0.12, d)),
      baseMat,
    );
    bayFloor.position.y = h - 0.29;
    root.add(bayFloor);

    const rimSideGeoZ = shadeGeo(new THREE.BoxGeometry(w, 0.24, 0.42));
    for (const rz of [-d / 2 + 0.21, d / 2 - 0.21]) {
      const rimZ = new THREE.Mesh(rimSideGeoZ, capMat);
      rimZ.position.set(0, h - 0.12, rz);
      root.add(rimZ);
    }
    const rimSideGeoX = shadeGeo(new THREE.BoxGeometry(0.42, 0.24, d - 0.84));
    for (const rx of [-w / 2 + 0.21, w / 2 - 0.21]) {
      const rimX = new THREE.Mesh(rimSideGeoX, capMat);
      rimX.position.set(rx, h - 0.12, 0);
      root.add(rimX);
    }

    // Launch plate rests strictly flush inside 4x4x4 (top at y = 4.00) and pops +0.5u ONLY when launching
    launcherPlate = new THREE.Group();
    launcherPlate.position.y = h - 0.15;

    const springMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.75 : 1,
      }),
    );
    const pistonGeo = shadeGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 10));
    for (const px of [-1.02, 1.02]) {
      for (const pz of [-1.02, 1.02]) {
        const piston = new THREE.Mesh(pistonGeo, springMat);
        piston.position.set(px, -0.09, pz);
        launcherPlate.add(piston);
      }
    }

    const platePad = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(3.12, 0.12, 3.12)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: mixColorWithEmissive(0x16a34a, 0x15803d, 0.35),
          vertexColors: true,
          transparent: ghost,
          opacity: ghost ? 0.75 : 1,
        }),
      ),
    );
    platePad.position.y = 0.06;
    launcherPlate.add(platePad);

    // Bold launch direction chevron pointing along +X (flush top at y = 4.00)
    const chevMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: ghost,
        opacity: ghost ? 0.92 : 1,
      }),
    );
    const chevShape = new THREE.Shape();
    chevShape.moveTo(-0.8, -0.2);
    chevShape.lineTo(0.1, -0.2);
    chevShape.lineTo(0.1, -0.62);
    chevShape.lineTo(0.95, 0);
    chevShape.lineTo(0.1, 0.62);
    chevShape.lineTo(0.1, 0.2);
    chevShape.lineTo(-0.8, 0.2);
    chevShape.closePath();
    const chevGeo = trackGeo(
      new THREE.ExtrudeGeometry(chevShape, { depth: 0.025, bevelEnabled: false }),
    );
    chevGeo.rotateX(-Math.PI / 2);
    const chevMesh = new THREE.Mesh(chevGeo, chevMat);
    chevMesh.position.y = 0.122;
    launcherPlate.add(chevMesh);

    root.add(launcherPlate);

    if (ghost) {
      // 8-unit parabolic arc guide along +X showing clearance over walls
      const arcPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const frac = i / 20;
        const ax = frac * 8.0;
        const ay = h + 0.2 + 4 * 3.0 * frac * (1 - frac);
        arcPts.push(new THREE.Vector3(ax, ay, 0));
      }
      const arcLine = new THREE.Line(
        trackGeo(new THREE.BufferGeometry().setFromPoints(arcPts)),
        trackMat(
          new THREE.LineBasicMaterial({
            color: 0x4ade80,
            transparent: true,
            opacity: 0.85,
          }),
        ),
      );
      root.add(arcLine);
    }
  } else {
    // Grounded block (y: 0.0 -> 4.0)
    const lower = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(w, h - 0.55, d)),
      baseMat,
    );
    lower.position.y = (h - 0.55) / 2;
    root.add(lower);

    const band = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(Math.max(0.4, w - 0.12), 0.2, Math.max(0.4, d - 0.12))),
      bandMat,
    );
    band.position.y = h - 0.45;
    root.add(band);

    const deck = new THREE.Mesh(shadeGeo(new THREE.BoxGeometry(w, 0.35, d)), capMat);
    deck.position.y = h - 0.175;
    root.add(deck);
  }

  if (kind === 'spike_4x4') {
    spikePlate = new THREE.Group();
    const spikeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xe2e8f0, 0xbe123c, 0.25),
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const holeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.6 : 1,
      }),
    );
    const spikeGeo = shadeGeo(
      new THREE.ConeGeometry(HAZARD_SPEC.spikeConeRadius, HAZARD_SPEC.spikeHeightUnits, 8),
    );
    const holeGeo = shadeGeo(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 10));

    for (const sx of HAZARD_SPEC.spikeCoords) {
      for (const sz of HAZARD_SPEC.spikeCoords) {
        const hole = new THREE.Mesh(holeGeo, holeMat);
        hole.position.set(sx, h + 0.005, sz);
        root.add(hole);

        const spike = new THREE.Mesh(spikeGeo, spikeMat);
        spike.position.set(sx, HAZARD_SPEC.spikeHeightUnits / 2, sz);
        spikePlate.add(spike);
      }
    }
    spikePlate.position.y = h;
    root.add(spikePlate);
  } else if (kind === 'spinner_4x4') {
    spinnerPivot = new THREE.Group();
    spinnerPivot.position.y = h + 0.44;

    const hub = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.22, 0.28, 0.36, 12)),
      baseMat,
    );
    hub.position.y = h + 0.16;
    root.add(hub);

    const cylMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xf43f5e, 0x9f1239, 0.3),
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const spikeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf1f5f9,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );

    // 0.5 unit diameter (r=0.25), 3.5 units long horizontal cylinder along local Z
    const drumR = HAZARD_SPEC.spinnerWidthUnits / 2; // 0.25
    const drumGeo = shadeGeo(
      new THREE.CylinderGeometry(
        drumR,
        drumR,
        HAZARD_SPEC.spinnerLengthUnits,
        14,
      ),
    );
    const drum = new THREE.Mesh(drumGeo, cylMat);
    drum.rotation.x = Math.PI / 2;
    spinnerPivot.add(drum);

    // Radial spikes mounted along the 3.5-unit narrowed cylinder (1:1 with checkHazardHit)
    const spikeLen = HAZARD_SPEC.spinnerSpikeReach - drumR; // 0.23
    const spikeGeo = shadeGeo(
      new THREE.ConeGeometry(HAZARD_SPEC.spinnerSpikeBaseRadius, spikeLen + 0.02, 5),
    );
    for (const zo of HAZARD_SPEC.spinnerZOffsets) {
      for (let a = 0; a < 4; a++) {
        const theta = (a * Math.PI) / 2 + (zo > 0 ? 0.35 : 0);
        const sp = new THREE.Mesh(spikeGeo, spikeMat);
        const rMid = drumR + spikeLen * 0.5 - 0.01;
        sp.position.set(Math.cos(theta) * rMid, Math.sin(theta) * rMid, zo);
        sp.rotation.z = theta - Math.PI / 2;
        spinnerPivot.add(sp);
      }
    }
    root.add(spinnerPivot);
  } else if (kind === 'fire_1x1') {
    fireTurretPivot = new THREE.Group();
    fireTurretPivot.position.y = h + 0.34;

    const nozzleMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb45309,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const turretCore = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.4, 0.44, 0.58, 12)),
      nozzleMat,
    );
    fireTurretPivot.add(turretCore);

    const nozzleBarrel = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(0.36, 0.34, 1.05)),
      nozzleMat,
    );
    fireTurretPivot.add(nozzleBarrel);

    const flameOuterMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: ghost ? 0.48 : 0.86,
        depthWrite: false,
      }),
    );
    const flameCoreMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: ghost ? 0.52 : 0.96,
        depthWrite: false,
      }),
    );

    const flameLen = HAZARD_SPEC.fireLengthUnits; // 6.0
    const flameW = HAZARD_SPEC.fireWidthUnits; // 0.5
    const outerGeo = trackGeo(new THREE.BoxGeometry(flameW, 0.42, flameLen));
    const coreGeo = trackGeo(new THREE.BoxGeometry(flameW * 0.48, 0.24, flameLen * 0.88));

    for (const dir of [-1, 1] as const) {
      const outerBeam = new THREE.Mesh(outerGeo, flameOuterMat);
      outerBeam.position.z = dir * (0.5 + flameLen / 2);
      outerBeam.renderOrder = 6;
      fireTurretPivot.add(outerBeam);

      const coreBeam = new THREE.Mesh(coreGeo, flameCoreMat);
      coreBeam.position.z = dir * (0.5 + (flameLen * 0.88) / 2);
      coreBeam.renderOrder = 7;
      fireTurretPivot.add(coreBeam);

      if (dir === 1) {
        fireFwdOuter = outerBeam;
        fireFwdCore = coreBeam;
      } else {
        fireBwdOuter = outerBeam;
        fireBwdCore = coreBeam;
      }
    }

    root.add(fireTurretPivot);
  } else if (kind === 'crossbow_1x1') {
    const bowGroup = new THREE.Group();
    bowGroup.position.y = h + 0.42;

    const woodMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x78350f,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const steelMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );

    const mountPost = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.42, 10)),
      baseMat,
    );
    mountPost.position.y = -0.21;
    bowGroup.add(mountPost);

    // Stock running along local +X
    const stock = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(1.05, 0.18, 0.22)),
      woodMat,
    );
    stock.position.x = 0.08;
    bowGroup.add(stock);

    // Angled crossbow prod limbs
    const limbGeo = shadeGeo(new THREE.BoxGeometry(0.14, 0.1, 0.78));
    const limbL = new THREE.Mesh(limbGeo, steelMat);
    limbL.position.set(0.38, 0.04, -0.36);
    limbL.rotation.y = 0.35;
    bowGroup.add(limbL);

    const limbR = new THREE.Mesh(limbGeo, steelMat);
    limbR.position.set(0.38, 0.04, 0.36);
    limbR.rotation.y = -0.35;
    bowGroup.add(limbR);

    // Bowstring stretched across tips
    const bowstring = new THREE.Mesh(
      shadeGeo(new THREE.BoxGeometry(0.03, 0.03, 1.32)),
      steelMat,
    );
    bowstring.position.set(0.08, 0.05, 0);
    bowGroup.add(bowstring);

    // Loaded bolt sitting in the track — shares exact geometry & colors with the fired projectile bolt
    crossbowLoadedBolt = new THREE.Group();
    crossbowLoadedBolt.position.set(0.22, 0.11, 0);
    populateCrossbowBoltGroup(crossbowLoadedBolt, trackMat, ghost);
    bowGroup.add(crossbowLoadedBolt);

    root.add(bowGroup);

    if (ghost) {
      const aimMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x34d399,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
      );
      const aimShape = new THREE.Shape();
      aimShape.moveTo(0.7, -0.08);
      aimShape.lineTo(3.2, -0.08);
      aimShape.lineTo(3.2, -0.28);
      aimShape.lineTo(3.85, 0);
      aimShape.lineTo(3.2, 0.28);
      aimShape.lineTo(3.2, 0.08);
      aimShape.lineTo(0.7, 0.08);
      aimShape.closePath();
      const aimGeo = trackGeo(
        new THREE.ExtrudeGeometry(aimShape, { depth: 0.05, bevelEnabled: false }),
      );
      aimGeo.rotateX(-Math.PI / 2);
      const aimLine = new THREE.Mesh(aimGeo, aimMat);
      aimLine.position.y = h + 0.05;
      aimLine.renderOrder = 6;
      root.add(aimLine);
    }
  } else if (kind === 'moving_2x2') {
    movingArrowGroup = new THREE.Group();
    movingArrowGroup.position.y = h + 0.015;

    const arrowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: ghost,
        opacity: ghost ? 0.92 : 1,
      }),
    );

    // Bold flat directional arrow pointing along local +X
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(-0.56, -0.13);
    arrowShape.lineTo(0.06, -0.13);
    arrowShape.lineTo(0.06, -0.42);
    arrowShape.lineTo(0.64, 0);
    arrowShape.lineTo(0.06, 0.42);
    arrowShape.lineTo(0.06, 0.13);
    arrowShape.lineTo(-0.56, 0.13);
    arrowShape.closePath();

    const arrowGeo = trackGeo(
      new THREE.ExtrudeGeometry(arrowShape, {
        depth: 0.07,
        bevelEnabled: false,
      }),
    );
    arrowGeo.rotateX(-Math.PI / 2);
    const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    movingArrowGroup.add(arrowMesh);

    root.add(movingArrowGroup);

    // In ghost placement mode, also render a 6-unit travel range arrow guide along +X
    if (ghost) {
      const guideMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
      );
      const travelLen = MOVING_BLOCK_SPEC.travelDistance; // 6 units
      const guideShape = new THREE.Shape();
      guideShape.moveTo(1.0, -0.1);
      guideShape.lineTo(travelLen + 0.25, -0.1);
      guideShape.lineTo(travelLen + 0.25, -0.38);
      guideShape.lineTo(travelLen + 0.95, 0);
      guideShape.lineTo(travelLen + 0.25, 0.38);
      guideShape.lineTo(travelLen + 0.25, 0.1);
      guideShape.lineTo(1.0, 0.1);
      guideShape.closePath();

      const guideGeo = trackGeo(
        new THREE.ExtrudeGeometry(guideShape, {
          depth: 0.06,
          bevelEnabled: false,
        }),
      );
      guideGeo.rotateX(-Math.PI / 2);
      const guideMesh = new THREE.Mesh(guideGeo, guideMat);
      guideMesh.position.y = h - 0.45;
      guideMesh.renderOrder = 6;
      root.add(guideMesh);
    }
  } else if (kind === 'sticky_4x4') {
    // Rich golden honey spill spread broadly across the 4x4 top deck + rounded edge drips
    const honeyMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xfbbf24, 0xb45309, 0.3),
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.72 : 1,
      }),
    );
    const honeyHighlightMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(0xfde68a, 0xd97706, 0.22),
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.72 : 1,
      }),
    );
    const centerGeo = shadeGeo(new THREE.CylinderGeometry(1.42, 1.5, 0.055, 24));
    const centerPool = new THREE.Mesh(centerGeo, honeyMat);
    centerPool.position.set(0, h + 0.025, 0);
    root.add(centerPool);

    const lobeGeo = shadeGeo(new THREE.CylinderGeometry(0.78, 0.84, 0.055, 18));
    for (const [gx, gz, sc] of [
      [-1.02, -0.98, 1.05],
      [1.06, 0.94, 1.08],
      [-0.98, 1.02, 0.95],
      [1.04, -0.94, 0.98],
      [0.05, -1.16, 0.88],
      [-0.08, 1.18, 0.9],
    ] as const) {
      const lobe = new THREE.Mesh(lobeGeo, honeyMat);
      lobe.scale.set(sc, 1, sc);
      lobe.position.set(gx, h + 0.024, gz);
      root.add(lobe);
    }

    const glossGeo = shadeGeo(new THREE.CylinderGeometry(0.54, 0.62, 0.03, 16));
    for (const [hx, hz, sc] of [
      [-0.25, -0.2, 1.05],
      [0.85, 0.65, 0.72],
      [-0.85, 0.78, 0.64],
    ] as const) {
      const gloss = new THREE.Mesh(glossGeo, honeyHighlightMat);
      gloss.scale.set(sc, 1, sc);
      gloss.position.set(hx, h + 0.048, hz);
      root.add(gloss);
    }
  } else if (kind === 'ice_4x4') {
    // Crisp frosted crystal sheen strips across sliding surface
    const frostMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf0f9ff,
        transparent: true,
        opacity: ghost ? 0.55 : 0.78,
      }),
    );
    const stripeGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.03, 3.1));
    for (const [sx, sz, rot] of [
      [-0.95, -0.1, 0.42],
      [0.2, 0.15, 0.42],
      [1.15, -0.25, 0.42],
    ] as const) {
      const sMesh = new THREE.Mesh(stripeGeo, frostMat);
      sMesh.position.set(sx, h + 0.015, sz);
      sMesh.rotation.y = rot;
      root.add(sMesh);
    }
  } else if (kind === 'fan_wall') {
    // Spinning 4-blade turbine pivot facing +X
    fanBladePivot = new THREE.Group();
    fanBladePivot.position.set(0.14, bottomY + thickness / 2, 0);

    const hub = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(0.18, 0.2, 0.22, 12)),
      bandMat,
    );
    hub.rotation.z = Math.PI / 2;
    fanBladePivot.add(hub);

    const bladeGeo = shadeGeo(new THREE.BoxGeometry(0.06, 0.62, 0.24));
    for (let i = 0; i < 4; i++) {
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.x = (i * Math.PI) / 2;
      const blade = new THREE.Mesh(bladeGeo, capMat);
      blade.position.y = 0.4;
      blade.rotation.y = 0.42;
      bladeWrap.add(blade);
      fanBladePivot.add(bladeWrap);
    }
    root.add(fanBladePivot);

    // 3D volumetric airflow tubes & vortex rings across the 2x2 wind tunnel (+X)
    fanWindStreams = [];
    const tubeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: ghost ? 0.34 : 0.32,
        depthWrite: false,
      }),
    );
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: ghost ? 0.28 : 0.24,
        depthWrite: false,
      }),
    );

    const baseLen = 1.45;
    const tubeGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.044, baseLen, 7));
    tubeGeo.rotateZ(-Math.PI / 2);

    const streamSpecs: Array<[number, number, number, number]> = [
      [bottomY + 1.56, -0.62, 0.0, 1.35],
      [bottomY + 1.32, 0.58, 0.22, 1.45],
      [bottomY + 1.04, -0.18, 0.45, 1.55],
      [bottomY + 0.96, 0.78, 0.68, 1.25],
      [bottomY + 0.66, -0.74, 0.14, 1.3],
      [bottomY + 0.48, 0.28, 0.54, 1.5],
      [bottomY + 1.44, 0.08, 0.78, 1.4],
      [bottomY + 0.72, -0.26, 0.9, 1.35],
    ];

    for (const [sy, sz, phase, spd] of streamSpecs) {
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.position.set(
        0.35 + phase * (FAN_SPEC.rangeUnits - 1.2),
        sy,
        sz,
      );
      tube.renderOrder = 6;
      root.add(tube);
      fanWindStreams.push({
        mesh: tube,
        kind: 'tube',
        phase,
        speed: spd,
        baseY: sy,
        baseZ: sz,
        baseLen,
      });
    }

    const ringGeo = trackGeo(new THREE.TorusGeometry(0.68, 0.026, 6, 18));
    ringGeo.rotateY(Math.PI / 2);
    for (const phase of [0.1, 0.45, 0.8]) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(
        0.4 + phase * (FAN_SPEC.rangeUnits - 0.6),
        bottomY + thickness / 2,
        0,
      );
      ring.renderOrder = 6;
      root.add(ring);
      fanWindStreams.push({
        mesh: ring,
        kind: 'ring',
        phase,
        speed: 0.95,
        baseY: bottomY + thickness / 2,
        baseZ: 0,
        baseLen: 0.1,
      });
    }

    if (ghost) {
      const aimMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
      );
      const aimShape = new THREE.Shape();
      aimShape.moveTo(0.45, -0.1);
      aimShape.lineTo(2.4, -0.1);
      aimShape.lineTo(2.4, -0.34);
      aimShape.lineTo(3.15, 0);
      aimShape.lineTo(2.4, 0.34);
      aimShape.lineTo(2.4, 0.1);
      aimShape.lineTo(0.45, 0.1);
      aimShape.closePath();
      const aimGeo = trackGeo(
        new THREE.ExtrudeGeometry(aimShape, { depth: 0.05, bevelEnabled: false }),
      );
      aimGeo.rotateX(-Math.PI / 2);
      const aimLine = new THREE.Mesh(aimGeo, aimMat);
      aimLine.position.y = bottomY + 0.12;
      aimLine.renderOrder = 7;
      root.add(aimLine);
    }
  } else if (kind === 'bot_16x24') {
    // 16x16x24px (0.5 x 0.5 x 0.75 u) armored guard bot standing on y = 4.00
    botFacingGroup = new THREE.Group();
    botFacingGroup.position.y = bottomY;

    const r = BOT_SPEC.radiusUnits; // 0.25
    const treadMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        vertexColors: true,
        transparent: ghost,
        opacity: ghost ? 0.65 : 1,
      }),
    );
    const visorMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: ghost,
        opacity: ghost ? 0.85 : 1,
      }),
    );

    const treadBase = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(r * 0.96, r, 0.16, 12)),
      treadMat,
    );
    treadBase.position.y = 0.08;
    botFacingGroup.add(treadBase);

    const chassis = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(r * 0.82, r * 0.9, 0.34, 12)),
      baseMat,
    );
    chassis.position.y = 0.33;
    botFacingGroup.add(chassis);

    const bumper = new THREE.Mesh(
      shadeGeo(new THREE.CylinderGeometry(r * 0.92, r * 0.92, 0.09, 12)),
      bandMat,
    );
    bumper.position.y = 0.25;
    botFacingGroup.add(bumper);

    const dome = new THREE.Mesh(
      shadeGeo(new THREE.SphereGeometry(r * 0.8, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
      capMat,
    );
    dome.position.y = 0.5;
    botFacingGroup.add(dome);

    const visor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.08)),
      visorMat,
    );
    visor.position.set(0, 0.54, r * 0.72);
    botFacingGroup.add(visor);

    root.add(botFacingGroup);
  }

  let setGhostValid: ((valid: boolean) => void) | undefined;
  if (ghost) {
    // Prevent coplanar Z-fighting glitch when overlapping solid placed blocks
    root.scale.set(1.006, 1.006, 1.006);
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine) {
        obj.renderOrder = Math.max(obj.renderOrder, 12);
      }
    });
    for (const mat of materials) {
      mat.depthWrite = false;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -4;
      mat.polygonOffsetUnits = -4;
    }

    const baseTintHexValid = 0x16a34a;
    const capTintHexValid = 0x4ade80;
    const bandTintHexValid = 0x86efac;
    const baseTintHexInvalid = 0xdc2626;
    const capTintHexInvalid = 0xf87171;
    const bandTintHexInvalid = 0xfca5a5;

    setGhostValid = (valid: boolean) => {
      const bHex = valid ? baseTintHexValid : baseTintHexInvalid;
      const cHex = valid ? capTintHexValid : capTintHexInvalid;
      const eHex = valid ? bandTintHexValid : bandTintHexInvalid;

      baseMat.color.setHex(bHex);
      capMat.color.setHex(cHex);
      bandMat.color.setHex(eHex);

      for (const mat of materials) {
        if (mat === baseMat || mat === capMat || mat === bandMat) continue;
        if (mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.LineBasicMaterial) {
          mat.color.setHex(eHex);
        }
      }
    };
    setGhostValid(true);
  }

  return {
    root,
    spikePlate,
    spinnerPivot,
    fireTurretPivot,
    fireFwdOuter,
    fireFwdCore,
    fireBwdOuter,
    fireBwdCore,
    crossbowLoadedBolt,
    movingArrowGroup,
    fanBladePivot,
    fanWindStreams,
    botFacingGroup,
    bombBeacon,
    bombCoreRing,
    launcherPlate,
    fragileCrackGroups,
    fragileSlabMat,
    teleporterRing,
    teleporterBeam,
    teleporterMats,
    bhCoreMesh,
    bhOrbitGroup,
    mineLed,
    setGhostValid,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

let cachedThumbnails: Record<BuildableBlockKind, string> | null = null;

function renderSingleCatalogThumbnail(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  kind: BuildableBlockKind,
): string {
  const built = createBuildableBlockMesh(kind);
  if (kind === 'fire_1x1' && built.fireTurretPivot) {
    built.fireTurretPivot.rotation.y = Math.PI * 0.38;
  }
  if (kind === 'spinner_4x4' && built.spinnerPivot) {
    built.spinnerPivot.rotation.y = Math.PI / 5;
  }
  if (kind === 'fragile_4x4' && built.fragileCrackGroups) {
    built.fragileCrackGroups[0].visible = true;
    built.fragileCrackGroups[1].visible = true;
  }
  scene.add(built.root);

  const dist =
    kind === 'fire_1x1'
      ? 13.8
      : kind === 'flat_2x6'
        ? 9.6
        : kind === 'crossbow_1x1'
          ? 7.2
          : kind === 'moving_2x2'
            ? 6.6
            : kind === 'wall_air'
              ? 6.6
              : kind === 'fan_wall'
                ? 5.8
                : kind === 'barbed_4x4'
                  ? 7.8
                  : kind === 'fragile_4x4'
                    ? 7.4
                    : kind === 'teleporter_1x1'
                      ? 2.3
                      : kind === 'mine_1x1'
                        ? 2.65
                        : kind === 'blackhole_1x1'
                          ? 2.85
                          : kind === 'bot_16x24'
                            ? 2.2
                            : kind === 'bomb_4x6'
                              ? 2.85
                              : 8.4;
  const targetY =
    kind === 'moving_2x2'
      ? 3.35
      : kind === 'crossbow_1x1'
        ? 2.8
        : kind === 'wall_air' || kind === 'fan_wall'
          ? 5.0
          : kind === 'barbed_4x4'
            ? 4.45
            : kind === 'fragile_4x4'
              ? 3.55
              : kind === 'teleporter_1x1'
                ? 4.18
                : kind === 'mine_1x1'
                  ? 4.12
                  : kind === 'blackhole_1x1'
                    ? 4.5
                    : kind === 'bot_16x24'
                      ? 4.38
                      : kind === 'bomb_4x6'
                        ? 4.68
                        : 2.35;
  camera.position.set(dist * 0.72, targetY + dist * 0.56, dist * 0.76);
  camera.lookAt(0, targetY, 0);

  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');

  scene.remove(built.root);
  built.dispose();
  return dataUrl;
}

function renderFallbackThumbnail(sizeLabel: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#334155';
    ctx.fillRect(56, 56, 144, 144);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sizeLabel, 128, 134);
  }
  return canvas.toDataURL('image/png');
}

function setupThumbnailStage() {
  const offCanvas = document.createElement('canvas');
  offCanvas.width = 256;
  offCanvas.height = 256;

  const renderer = new THREE.WebGLRenderer({
    canvas: offCanvas,
    antialias: false,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(256, 256);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f172a);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.2, 60);
  return { renderer, scene, camera };
}

export async function preloadBlockThumbnails(
  onProgress?: (loaded: number, total: number) => void,
): Promise<Record<BuildableBlockKind, string>> {
  const total = BUILDABLE_CATALOG.length;
  if (cachedThumbnails) {
    onProgress?.(total, total);
    return cachedThumbnails;
  }

  const result = {} as Record<BuildableBlockKind, string>;

  try {
    const { renderer, scene, camera } = setupThumbnailStage();
    for (let i = 0; i < total; i++) {
      const entry = BUILDABLE_CATALOG[i];
      result[entry.kind] = renderSingleCatalogThumbnail(
        renderer,
        scene,
        camera,
        entry.kind,
      );
      onProgress?.(i + 1, total);
      // Yield briefly every 2 thumbnails so loading progress paints smoothly
      if (i % 2 === 1 && i < total - 1) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
    }
    renderer.forceContextLoss();
    renderer.dispose();
  } catch {
    for (let i = 0; i < total; i++) {
      const entry = BUILDABLE_CATALOG[i];
      result[entry.kind] = renderFallbackThumbnail(entry.sizeLabel);
      onProgress?.(i + 1, total);
    }
  }

  cachedThumbnails = result;
  return result;
}

export function getBlockThumbnails(): Record<BuildableBlockKind, string> {
  if (cachedThumbnails) return cachedThumbnails;

  const result = {} as Record<BuildableBlockKind, string>;

  try {
    const { renderer, scene, camera } = setupThumbnailStage();
    for (const entry of BUILDABLE_CATALOG) {
      result[entry.kind] = renderSingleCatalogThumbnail(
        renderer,
        scene,
        camera,
        entry.kind,
      );
    }
    renderer.forceContextLoss();
    renderer.dispose();
  } catch {
    for (const entry of BUILDABLE_CATALOG) {
      result[entry.kind] = renderFallbackThumbnail(entry.sizeLabel);
    }
  }

  cachedThumbnails = result;
  return result;
}
