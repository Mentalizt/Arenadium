import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ARENA_BLOCKS,
  BARRIER_SPEC,
  ENEMY_SPEC,
  HALF_TERRAIN_L,
  HALF_TERRAIN_W,
  PLAYER_SPEC,
  STADIUM_GAP,
  TEAM_COLORS,
  TERRAIN_SPEC,
  WATER_SPEC,
} from './arenaPhysics';
import { GOAL_CUBE_SPEC } from './soloMatch';
import { OceanSurfaceHandle, SeaMode, createOceanSurface } from './seaSystem';
import { createArenaFloorTexture } from './proceduralTextures';
import {
  bakeColoredPiece,
  bakeNeutralShading,
  mixColorWithEmissive,
} from './unlitShading';

export interface TeamCharacterHandle {
  rootGroup: THREE.Group;
  bodyGroup: THREE.Group;
  beltMat: THREE.MeshBasicMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

export interface BuiltArenaScene {
  slotCharacters: {
    left_0: TeamCharacterHandle;
    left_1: TeamCharacterHandle;
    right_0: TeamCharacterHandle;
    right_1: TeamCharacterHandle;
  };
  selfPlayCharacters: {
    champions: TeamCharacterHandle[];
    challengers: TeamCharacterHandle[];
  };
  enemyGroup: THREE.Group;
  enemyBodyGroup: THREE.Group;
  placedBlocksGroup: THREE.Group;
  projectilesGroup: THREE.Group;
  corpsesGroup: THREE.Group;
  buildGhostGroup: THREE.Group;
  buildGridLines: THREE.LineSegments;
  dashPreviewGroup: THREE.Group;
  dashPreviewBeam: THREE.Mesh;
  dashPreviewTarget: THREE.Mesh;
  ocean: OceanSurfaceHandle;
  barrierFlashMeshes: {
    left: THREE.Mesh;
    right: THREE.Mesh;
    top: THREE.Mesh;
    bottom: THREE.Mesh;
  };
  particleMesh: THREE.InstancedMesh;
  leftGoalCubeGroup: THREE.Group;
  leftGoalSpinGroup: THREE.Group;
  rightGoalCubeGroup: THREE.Group;
  rightGoalSpinGroup: THREE.Group;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

export function buildArenaScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialSeaMode: SeaMode = 'water',
): BuiltArenaScene {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Zero runtime lights or shadows: static world geometry is baked with directional vertex irradiance
  // and merged into single unlit MeshBasicMaterial draw calls.
  const staticPieces: THREE.BufferGeometry[] = [];
  const pieceDummy = new THREE.Object3D();

  const addBakedBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    baseHex: number,
    emissiveHex?: number,
    emissiveIntensity: number = 0,
  ) => {
    const src = new THREE.BoxGeometry(w, h, d);
    pieceDummy.position.set(x, y, z);
    pieceDummy.rotation.set(0, 0, 0);
    pieceDummy.scale.set(1, 1, 1);
    pieceDummy.updateMatrix();
    staticPieces.push(
      bakeColoredPiece(src, baseHex, pieceDummy.matrix, emissiveHex, emissiveIntensity),
    );
    src.dispose();
  };

  // 1. Outer Stadium Grounds (y = -0.25)
  {
    const src = new THREE.PlaneGeometry(360, 360);
    pieceDummy.position.set(0, -0.25, 0);
    pieceDummy.rotation.set(-Math.PI / 2, 0, 0);
    pieceDummy.scale.set(1, 1, 1);
    pieceDummy.updateMatrix();
    staticPieces.push(bakeColoredPiece(src, 0x0b1220, pieceDummy.matrix));
    src.dispose();
  }

  // 2. Disjoint 2-Unit Separation Moat around the 48x28 Arena (baked directly into static stadium mesh)
  const moatH = 0.14;
  const moatCenterY = -0.02 - moatH / 2;
  addBakedBox(STADIUM_GAP, moatH, TERRAIN_SPEC.length + STADIUM_GAP * 2, -HALF_TERRAIN_W - STADIUM_GAP / 2, moatCenterY, 0, 0x0f172a);
  addBakedBox(STADIUM_GAP, moatH, TERRAIN_SPEC.length + STADIUM_GAP * 2, HALF_TERRAIN_W + STADIUM_GAP / 2, moatCenterY, 0, 0x0f172a);
  addBakedBox(TERRAIN_SPEC.width, moatH, STADIUM_GAP, 0, moatCenterY, -HALF_TERRAIN_L - STADIUM_GAP / 2, 0x0f172a);
  addBakedBox(TERRAIN_SPEC.width, moatH, STADIUM_GAP, 0, moatCenterY, HALF_TERRAIN_L + STADIUM_GAP / 2, 0x0f172a);

  // 3. Clean 48x28x0 Arena Basin Floor (strictly at y = 0.0)
  const floorTex = trackTex(createArenaFloorTexture(maxAniso));
  const floorMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: floorTex,
    }),
  );
  const arenaFloor = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TERRAIN_SPEC.width, TERRAIN_SPEC.length)),
    floorMat,
  );
  arenaFloor.rotation.x = -Math.PI / 2;
  arenaFloor.position.y = 0;
  scene.add(arenaFloor);

  // Underside structural slab strictly below y=0
  addBakedBox(TERRAIN_SPEC.width, 0.18, TERRAIN_SPEC.length, 0, -0.095, 0, 0x1e293b);

  // Disjoint perimeter retaining curb walls framing the 1-unit water basin
  const curbW = 0.22;
  const curbH = 1.6;
  const curbY = -0.02 + curbH / 2;
  addBakedBox(TERRAIN_SPEC.width + curbW * 2, curbH, curbW, 0, curbY, HALF_TERRAIN_L + curbW / 2, 0x475569);
  addBakedBox(TERRAIN_SPEC.width + curbW * 2, curbH, curbW, 0, curbY, -HALF_TERRAIN_L - curbW / 2, 0x475569);
  addBakedBox(curbW, curbH, TERRAIN_SPEC.length, -HALF_TERRAIN_W - curbW / 2, curbY, 0, 0x475569);
  addBakedBox(curbW, curbH, TERRAIN_SPEC.length, HALF_TERRAIN_W + curbW / 2, curbY, 0, 0x475569);

  // 4. 1-Unit High Seamless Sea Surface (Kristal Siglik Water or Molten Lava)
  const ocean = createOceanSurface(scene, geometries, materials, initialSeaMode);

  // 5. Left (Red) & Right (Blue) Center 4x4x4 Monolith Blocks (Flat y=4.00 top deck)
  for (const block of ARENA_BLOCKS) {
    const isLeft = block.id === 'left';
    const accentHex = isLeft ? TEAM_COLORS.left : TEAM_COLORS.right;
    addBakedBox(block.width, 3.0, block.depth, block.x, 1.5, block.z, 0x334155);
    addBakedBox(
      block.width - 0.14,
      0.35,
      block.depth - 0.14,
      block.x,
      3.175,
      block.z,
      accentHex,
      accentHex,
      0.65,
    );
    addBakedBox(block.width, 0.55, block.depth, block.x, 3.625, block.z, 0x475569);
    addBakedBox(block.width - 0.3, 0.1, block.depth - 0.3, block.x, 3.95, block.z, 0x334155);
  }

  // 6. Stadium Bowl & Merged Static Geometry (1 draw call for entire stadium + moat + ground + monoliths)
  collectStadiumBowlPieces(scene, staticPieces, geometries, materials);

  const mergedStaticGeo = mergeGeometries(staticPieces, false);
  staticPieces.forEach((g) => g.dispose());
  if (mergedStaticGeo) {
    mergedStaticGeo.computeBoundingSphere();
    const staticStadiumMesh = new THREE.Mesh(
      trackGeo(mergedStaticGeo),
      trackMat(
        new THREE.MeshBasicMaterial({
          vertexColors: true,
        }),
      ),
    );
    scene.add(staticStadiumMesh);
  }

  // 7. Invisible Perimeter Barrier (flashes briefly only on impact)
  const makeBarrierFlash = (w: number, h: number) => {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, h)), mat);
    mesh.visible = false;
    return mesh;
  };

  const barrierHeight = BARRIER_SPEC.heightUnits; // 6 units
  const barrierCenterY = barrierHeight / 2;
  const flashLeft = makeBarrierFlash(TERRAIN_SPEC.length, barrierHeight);
  flashLeft.rotation.y = Math.PI / 2;
  flashLeft.position.set(-HALF_TERRAIN_W + 0.02, barrierCenterY, 0);
  scene.add(flashLeft);

  const flashRight = makeBarrierFlash(TERRAIN_SPEC.length, barrierHeight);
  flashRight.rotation.y = -Math.PI / 2;
  flashRight.position.set(HALF_TERRAIN_W - 0.02, barrierCenterY, 0);
  scene.add(flashRight);

  const flashTop = makeBarrierFlash(TERRAIN_SPEC.width, barrierHeight);
  flashTop.position.set(0, barrierCenterY, -HALF_TERRAIN_L + 0.02);
  scene.add(flashTop);

  const flashBottom = makeBarrierFlash(TERRAIN_SPEC.width, barrierHeight);
  flashBottom.position.set(0, barrierCenterY, HALF_TERRAIN_L - 0.02);
  scene.add(flashBottom);

  // 8. Dash Drag-to-Aim 3D Preview Indicator
  const dashPreviewGroup = new THREE.Group();
  dashPreviewGroup.visible = false;

  const previewBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const previewBeamGeo = trackGeo(new THREE.PlaneGeometry(0.32, 1));
  previewBeamGeo.rotateX(-Math.PI / 2);
  previewBeamGeo.translate(0, 0, 0.5);
  const dashPreviewBeam = new THREE.Mesh(previewBeamGeo, previewBeamMat);
  dashPreviewBeam.position.y = 0.04;
  dashPreviewBeam.renderOrder = 6;
  dashPreviewGroup.add(dashPreviewBeam);

  const dashPreviewTarget = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.28, 0.46, 24)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  dashPreviewTarget.rotation.x = -Math.PI / 2;
  dashPreviewTarget.position.y = 0.045;
  dashPreviewTarget.renderOrder = 7;
  dashPreviewGroup.add(dashPreviewTarget);
  scene.add(dashPreviewGroup);

  // 9. Player (Left Red) & Opponent (Right Blue) 16x16x32px Cylinder Characters (unlit vertex-shaded)
  const buildTeamCharacter = (teamHex: number, initialFacingAngle: number): TeamCharacterHandle => {
    const rootGroup = new THREE.Group();
    const bodyGroup = new THREE.Group();
    bodyGroup.rotation.y = initialFacingAngle;
    rootGroup.add(bodyGroup);

    const r = PLAYER_SPEC.radiusUnits; // 0.25

    const bootMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x1e293b,
        vertexColors: true,
      }),
    );
    const torsoMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf8fafc,
        vertexColors: true,
      }),
    );
    const beltMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: mixColorWithEmissive(teamHex, teamHex, 0.65),
        vertexColors: true,
      }),
    );
    const helmetMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: teamHex,
        vertexColors: true,
      }),
    );

    const bootMesh = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.CylinderGeometry(r * 0.94, r, 0.12, 20))),
      bootMat,
    );
    bootMesh.position.y = 0.06;
    bodyGroup.add(bootMesh);

    const lowerTorso = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.CylinderGeometry(r * 0.93, r * 0.94, 0.28, 20))),
      torsoMat,
    );
    lowerTorso.position.y = 0.26;
    bodyGroup.add(lowerTorso);

    const beltMesh = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.08, 20))),
      beltMat,
    );
    beltMesh.position.y = 0.44;
    bodyGroup.add(beltMesh);

    const upperTorso = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.CylinderGeometry(r * 0.9, r * 0.93, 0.16, 20))),
      torsoMat,
    );
    upperTorso.position.y = 0.56;
    bodyGroup.add(upperTorso);

    const collarMesh = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.CylinderGeometry(r * 0.76, r * 0.9, 0.08, 20))),
      bootMat,
    );
    collarMesh.position.y = 0.68;
    bodyGroup.add(collarMesh);

    const helmetMesh = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.CylinderGeometry(r * 0.76, r * 0.78, 0.28, 20))),
      helmetMat,
    );
    helmetMesh.position.y = 0.86;
    bodyGroup.add(helmetMesh);

    const visorMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(r * 1.0, 0.07, 0.05)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
        }),
      ),
    );
    visorMesh.position.set(0, 0.87, r * 0.82);
    bodyGroup.add(visorMesh);

    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: teamHex,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const ringMesh = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(r * 1.35, r * 1.75, 24)),
      ringMat,
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.025;
    ringMesh.renderOrder = 4;
    rootGroup.add(ringMesh);

    scene.add(rootGroup);
    return { rootGroup, bodyGroup, beltMat, ringMesh, ringMat };
  };

  const playerChar = buildTeamCharacter(TEAM_COLORS.left, Math.PI / 2);
  playerChar.rootGroup.position.set(
    PLAYER_SPEC.spawnX,
    PLAYER_SPEC.spawnY,
    PLAYER_SPEC.spawnZ,
  );

  const leftAllyChar = buildTeamCharacter(0xf43f5e, Math.PI / 2);
  leftAllyChar.rootGroup.position.set(
    PLAYER_SPEC.spawnX,
    PLAYER_SPEC.spawnY,
    PLAYER_SPEC.spawnZ + 1.0,
  );
  leftAllyChar.rootGroup.visible = false;

  const enemyChar = buildTeamCharacter(TEAM_COLORS.right, -Math.PI / 2);
  enemyChar.rootGroup.position.set(
    ENEMY_SPEC.spawnX,
    ENEMY_SPEC.spawnY,
    ENEMY_SPEC.spawnZ,
  );

  const rightAllyChar = buildTeamCharacter(0x60a5fa, -Math.PI / 2);
  rightAllyChar.rootGroup.position.set(
    ENEMY_SPEC.spawnX,
    ENEMY_SPEC.spawnY,
    ENEMY_SPEC.spawnZ - 1.0,
  );
  rightAllyChar.rootGroup.visible = false;

  const selfPlayChampions: TeamCharacterHandle[] = [];
  const selfPlayChallengers: TeamCharacterHandle[] = [];
  for (let i = 0; i < 10; i++) {
    const champ = buildTeamCharacter(TEAM_COLORS.left, Math.PI / 2);
    champ.rootGroup.visible = false;
    selfPlayChampions.push(champ);

    const chal = buildTeamCharacter(TEAM_COLORS.right, -Math.PI / 2);
    chal.rootGroup.visible = false;
    selfPlayChallengers.push(chal);
  }

  const placedBlocksGroup = new THREE.Group();
  scene.add(placedBlocksGroup);

  const projectilesGroup = new THREE.Group();
  scene.add(projectilesGroup);

  const corpsesGroup = new THREE.Group();
  scene.add(corpsesGroup);

  const buildGhostGroup = new THREE.Group();
  buildGhostGroup.visible = false;
  scene.add(buildGhostGroup);

  // 4-unit-high 32px (1-unit) grid displayed during Build Placement Mode
  const gridVerts: number[] = [];
  const gridY = 4.01;
  for (let gx = -HALF_TERRAIN_W; gx <= HALF_TERRAIN_W; gx += 1) {
    gridVerts.push(gx, gridY, -HALF_TERRAIN_L, gx, gridY, HALF_TERRAIN_L);
  }
  for (let gz = -HALF_TERRAIN_L; gz <= HALF_TERRAIN_L; gz += 1) {
    gridVerts.push(-HALF_TERRAIN_W, gridY, gz, HALF_TERRAIN_W, gridY, gz);
  }
  const buildGridGeo = trackGeo(new THREE.BufferGeometry());
  buildGridGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(gridVerts, 3),
  );
  const buildGridLines = new THREE.LineSegments(
    buildGridGeo,
    trackMat(
      new THREE.LineBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    ),
  );
  buildGridLines.renderOrder = 5;
  buildGridLines.visible = false;
  scene.add(buildGridLines);

  // 10. Zero-GC Pooled Particle Ring Buffer (InstancedMesh)
  const particleCount = 64;
  const particleGeo = trackGeo(new THREE.SphereGeometry(0.12, 8, 8));
  const particleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    }),
  );
  const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
  particleMesh.frustumCulled = false;
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const defaultColor = new THREE.Color(0x38bdf8);
  for (let i = 0; i < particleCount; i++) {
    particleMesh.setMatrixAt(i, zeroMat);
    particleMesh.setColorAt(i, defaultColor);
  }
  particleMesh.instanceMatrix.needsUpdate = true;
  if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
  scene.add(particleMesh);

  // 11. 1x1x1 Vertical Spinning Goal Cubes (> 4.5u high, near barriers on starting blocks)
  const buildGoalCube = (cubeDef: typeof GOAL_CUBE_SPEC.left, accentHex: number) => {
    const root = new THREE.Group();
    root.position.set(cubeDef.x, 0, cubeDef.z);
    root.visible = false;

    const ringMesh = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.36, 0.54, 24)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 4.025;
    root.add(ringMesh);

    const beamMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.22, 0.5, 16)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        }),
      ),
    );
    beamMesh.position.y = 4.28;
    root.add(beamMesh);

    const spinGroup = new THREE.Group();
    spinGroup.position.y = cubeDef.bottomY + cubeDef.size / 2;
    root.add(spinGroup);

    const outerShell = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.96, 0.96, 0.96)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: mixColorWithEmissive(accentHex, accentHex, 0.35),
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        }),
      ),
    );
    spinGroup.add(outerShell);

    const innerCore = new THREE.Mesh(
      trackGeo(bakeNeutralShading(new THREE.BoxGeometry(0.54, 0.54, 0.54))),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: mixColorWithEmissive(0xffffff, accentHex, 1.05),
          vertexColors: true,
        }),
      ),
    );
    innerCore.rotation.y = Math.PI / 4;
    spinGroup.add(innerCore);

    const cageEdges = new THREE.LineSegments(
      trackGeo(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.0, 1.0, 1.0))),
      trackMat(
        new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.92,
        }),
      ),
    );
    spinGroup.add(cageEdges);

    const orbitRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.38, 0.032, 8, 24)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
        }),
      ),
    );
    orbitRing.rotation.x = Math.PI / 2;
    spinGroup.add(orbitRing);

    scene.add(root);
    return { root, spinGroup };
  };

  const leftGoal = buildGoalCube(GOAL_CUBE_SPEC.left, TEAM_COLORS.left);
  const rightGoal = buildGoalCube(GOAL_CUBE_SPEC.right, TEAM_COLORS.right);

  return {
    slotCharacters: {
      left_0: playerChar,
      left_1: leftAllyChar,
      right_0: enemyChar,
      right_1: rightAllyChar,
    },
    selfPlayCharacters: {
      champions: selfPlayChampions,
      challengers: selfPlayChallengers,
    },
    enemyGroup: enemyChar.rootGroup,
    enemyBodyGroup: enemyChar.bodyGroup,
    placedBlocksGroup,
    projectilesGroup,
    corpsesGroup,
    buildGhostGroup,
    buildGridLines,
    dashPreviewGroup,
    dashPreviewBeam,
    dashPreviewTarget,
    ocean,
    barrierFlashMeshes: {
      left: flashLeft,
      right: flashRight,
      top: flashTop,
      bottom: flashBottom,
    },
    particleMesh,
    leftGoalCubeGroup: leftGoal.root,
    leftGoalSpinGroup: leftGoal.spinGroup,
    rightGoalCubeGroup: rightGoal.root,
    rightGoalSpinGroup: rightGoal.spinGroup,
    disposables: { geometries, materials, textures },
  };
}

function collectStadiumBowlPieces(
  scene: THREE.Scene,
  staticPieces: THREE.BufferGeometry[],
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
): void {
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const concreteHex = 0x334155;
  const stepHex = 0x1e293b;
  const fasciaHex = 0x0f172a;
  const canopyHex = 0x475569;
  const lightStripHex = 0xe0f2fe;
  const lightEmissiveHex = 0xbae6fd;

  const pieceDummy = new THREE.Object3D();
  const pushBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    baseHex: number,
    emissiveHex?: number,
    emissiveIntensity: number = 0,
  ) => {
    const src = new THREE.BoxGeometry(w, h, d);
    pieceDummy.position.set(x, y, z);
    pieceDummy.rotation.set(0, 0, 0);
    pieceDummy.scale.set(1, 1, 1);
    pieceDummy.updateMatrix();
    staticPieces.push(
      bakeColoredPiece(src, baseHex, pieceDummy.matrix, emissiveHex, emissiveIntensity),
    );
    src.dispose();
  };

  const innerLeftX = -HALF_TERRAIN_W - STADIUM_GAP; // -26
  const innerRightX = HALF_TERRAIN_W + STADIUM_GAP; // +26
  const innerTopZ = -HALF_TERRAIN_L - STADIUM_GAP; // -16
  const innerBottomZ = HALF_TERRAIN_L + STADIUM_GAP; // +16

  const tiers = 5;
  const tierDepth = 2.4;
  const tierStepY = 1.65;
  const baseWallH = 2.6;
  const wallDepth = 1.0;
  const totalStandDepth = wallDepth + tiers * tierDepth; // 13.0
  const maxTierH = baseWallH + tiers * tierStepY; // 10.85

  const crowdMatrices: THREE.Matrix4[] = [];
  const crowdColors: THREE.Color[] = [];
  const palette = [
    new THREE.Color(0x38bdf8),
    new THREE.Color(0xf59e0b),
    new THREE.Color(0xe2e8f0),
    new THREE.Color(0xef4444),
    new THREE.Color(0x10b981),
  ];
  const dummy = new THREE.Object3D();

  const topSpanX = TERRAIN_SPEC.width + STADIUM_GAP * 2; // 52
  pushBox(topSpanX, baseWallH, wallDepth, 0, baseWallH / 2, innerTopZ - wallDepth / 2, concreteHex);
  pushBox(topSpanX - 0.6, 0.52, 0.14, 0, 1.85, innerTopZ + 0.07, 0xfacc15, 0xeab308, 0.55);

  for (let t = 0; t < tiers; t++) {
    const tierH = baseWallH + (t + 1) * tierStepY;
    const tierZ = innerTopZ - wallDepth - t * tierDepth - tierDepth / 2;
    pushBox(topSpanX, tierH, tierDepth, 0, tierH / 2, tierZ, t % 2 === 0 ? stepHex : concreteHex);

    for (let cx = -24.0; cx <= 24.0; cx += 1.65) {
      if (Math.abs(cx % 10) < 0.9) continue;
      if (Math.abs(Math.round(cx * 3 + t * 7)) % 10 < 2) continue;
      dummy.position.set(cx, tierH + 0.28, tierZ);
      dummy.rotation.set(0, 0, 0);
      const scaleJitter = 0.88 + ((Math.abs(Math.sin(cx * 12.9 + t)) * 100) % 24) / 100;
      dummy.scale.set(1, scaleJitter, 1);
      dummy.updateMatrix();
      crowdMatrices.push(dummy.matrix.clone());
      crowdColors.push(palette[Math.abs(Math.round(cx * 7 + t * 13)) % palette.length]);
    }
  }

  const roofBottomY = maxTierH + 3.2;
  const roofThickness = 0.7;
  const canopyDepth = 7.6;
  const canopyBackOffset = totalStandDepth - canopyDepth / 2;

  pushBox(
    topSpanX,
    roofThickness,
    canopyDepth,
    0,
    roofBottomY + roofThickness / 2,
    innerTopZ - canopyBackOffset,
    canopyHex,
  );
  pushBox(
    topSpanX - 3,
    0.24,
    0.36,
    0,
    roofBottomY - 0.14,
    innerTopZ - (totalStandDepth - canopyDepth + 0.6),
    lightStripHex,
    lightEmissiveHex,
    1.0,
  );

  const sideSpanZ = TERRAIN_SPEC.length + STADIUM_GAP * 2; // 32
  for (const side of [-1, 1] as const) {
    const innerX = side < 0 ? innerLeftX : innerRightX;
    pushBox(wallDepth, baseWallH, sideSpanZ, innerX + side * (wallDepth / 2), baseWallH / 2, 0, concreteHex);
    pushBox(
      0.14,
      0.52,
      sideSpanZ - 0.6,
      innerX - side * 0.07,
      1.85,
      0,
      side < 0 ? 0xef4444 : 0x3b82f6,
      side < 0 ? 0xdc2626 : 0x2563eb,
      0.55,
    );

    for (let t = 0; t < tiers; t++) {
      const tierH = baseWallH + (t + 1) * tierStepY;
      const tierX = innerX + side * (wallDepth + t * tierDepth + tierDepth / 2);
      pushBox(tierDepth, tierH, sideSpanZ, tierX, tierH / 2, 0, t % 2 === 0 ? stepHex : concreteHex);

      for (let cz = -14.0; cz <= 14.0; cz += 1.65) {
        if (Math.abs(cz % 8) < 0.85) continue;
        if (Math.abs(Math.round(cz * 5 + t * 3)) % 10 < 2) continue;
        dummy.position.set(tierX, tierH + 0.28, cz);
        dummy.rotation.set(0, Math.PI / 2, 0);
        const scaleJitter = 0.88 + ((Math.abs(Math.sin(cz * 9.3 + t)) * 100) % 24) / 100;
        dummy.scale.set(1, scaleJitter, 1);
        dummy.updateMatrix();
        crowdMatrices.push(dummy.matrix.clone());
        crowdColors.push(palette[Math.abs(Math.round(cz * 5 + t * 11 + side)) % palette.length]);
      }
    }

    pushBox(
      canopyDepth,
      roofThickness,
      sideSpanZ,
      innerX + side * canopyBackOffset,
      roofBottomY + roofThickness / 2,
      0,
      canopyHex,
    );
    pushBox(
      0.36,
      0.24,
      sideSpanZ - 3,
      innerX + side * (totalStandDepth - canopyDepth + 0.6),
      roofBottomY - 0.14,
      0,
      lightStripHex,
      lightEmissiveHex,
      1.0,
    );

    const cornerCenterX = innerX + side * (totalStandDepth / 2);
    const cornerCenterZ = innerTopZ - totalStandDepth / 2;
    const cornerTowerH = roofBottomY;
    pushBox(totalStandDepth, cornerTowerH, totalStandDepth, cornerCenterX, cornerTowerH / 2, cornerCenterZ, stepHex);
    pushBox(totalStandDepth, roofThickness, totalStandDepth, cornerCenterX, roofBottomY + roofThickness / 2, cornerCenterZ, canopyHex);

    const mastH = 5.5;
    const roofTopY = roofBottomY + roofThickness;
    const mastSrc = new THREE.CylinderGeometry(0.32, 0.46, mastH, 12);
    pieceDummy.position.set(cornerCenterX - side * 2.5, roofTopY + mastH / 2, cornerCenterZ + 2.5);
    pieceDummy.rotation.set(0, 0, 0);
    pieceDummy.scale.set(1, 1, 1);
    pieceDummy.updateMatrix();
    staticPieces.push(bakeColoredPiece(mastSrc, canopyHex, pieceDummy.matrix));
    mastSrc.dispose();

    const floodSrc = new THREE.BoxGeometry(3.2, 1.3, 0.55);
    pieceDummy.position.set(cornerCenterX - side * 2.5, roofTopY + mastH + 0.65, cornerCenterZ + 2.5);
    pieceDummy.lookAt(0, 0, 0);
    pieceDummy.scale.set(1, 1, 1);
    pieceDummy.updateMatrix();
    staticPieces.push(
      bakeColoredPiece(floodSrc, lightStripHex, pieceDummy.matrix, lightEmissiveHex, 1.0),
    );
    floodSrc.dispose();
  }

  pushBox(topSpanX + 2, 0.75, 0.6, 0, 0.375, innerBottomZ + 0.3, fasciaHex);

  if (crowdMatrices.length > 0) {
    const spectatorGeo = trackGeo(
      bakeNeutralShading(new THREE.CylinderGeometry(0.26, 0.32, 0.54, 8)),
    );
    const spectatorMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
      }),
    );
    const crowdInstanced = new THREE.InstancedMesh(
      spectatorGeo,
      spectatorMat,
      crowdMatrices.length,
    );

    const headGeo = trackGeo(bakeNeutralShading(new THREE.SphereGeometry(0.18, 8, 6)));
    const headMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        vertexColors: true,
      }),
    );
    const headInstanced = new THREE.InstancedMesh(
      headGeo,
      headMat,
      crowdMatrices.length,
    );
    const headOffsetMat = new THREE.Matrix4().makeTranslation(0, 0.46, 0);
    const combinedHeadMat = new THREE.Matrix4();

    for (let i = 0; i < crowdMatrices.length; i++) {
      crowdInstanced.setMatrixAt(i, crowdMatrices[i]);
      crowdInstanced.setColorAt(i, crowdColors[i]);
      combinedHeadMat.multiplyMatrices(crowdMatrices[i], headOffsetMat);
      headInstanced.setMatrixAt(i, combinedHeadMat);
    }
    crowdInstanced.instanceMatrix.needsUpdate = true;
    if (crowdInstanced.instanceColor) crowdInstanced.instanceColor.needsUpdate = true;
    crowdInstanced.computeBoundingSphere();
    headInstanced.instanceMatrix.needsUpdate = true;
    headInstanced.computeBoundingSphere();
    scene.add(crowdInstanced);
    scene.add(headInstanced);
  }
}
