import * as THREE from 'three';
import { TERRAIN_SPEC, WATER_SPEC } from './arenaPhysics';

export type SeaMode = 'water' | 'lava';

export interface OceanSurfaceHandle {
  update: (dt: number) => void;
  setMode: (mode: SeaMode) => void;
}

export const KRISTAL_SIGLIK_SPEC = {
  deepHex: 0x0a4d78,
  midHex: 0x0ea5d9,
  crestHex: 0x99e9ff,
  sideHex: 0x0b7ba8,
  waveHeight: 0.16,
  waveSpeed: 0.95,
  waveFreq: 0.54,
  opacity: 0.78,
} as const;

export const LAVA_SEA_SPEC = {
  deepHex: 0x991b1b,
  midHex: 0xdc2626,
  crestHex: 0xfde047,
  sideHex: 0xb91c1c,
  waveHeight: 0.14,
  waveSpeed: 0.68,
  waveFreq: 0.46,
  opacity: 0.94,
} as const;

// Visible, natural standing pool waves: lively in-place undulation without one-way river drift
const SEA_VERTEX_SHADER = `
  precision highp float;

  uniform float uClock;
  uniform float uWaveHeight;
  uniform float uWaveFreq;

  varying vec2 vArenaXZ;
  varying float vElevation;

  float computeStandingPoolHeight(vec2 xz, float t) {
    float f = uWaveFreq * 0.95;
    float s1 = sin(xz.x * f + sin(t * 1.1) * 0.75) * cos(xz.y * f + cos(t * 0.95) * 0.75);
    float s2 = cos(xz.x * f * 0.75 - sin(t * 1.35) * 0.65) * sin(xz.y * f * 0.8 + cos(t * 1.2) * 0.65);
    return (s1 * 0.56 + s2 * 0.44) * (uWaveHeight * 0.85);
  }

  void main() {
    vec3 pos = position;
    vec2 worldXZ = vec2(pos.x, -pos.y);
    float h = computeStandingPoolHeight(worldXZ, uClock);
    pos.z += h;

    vArenaXZ = worldXZ;
    vElevation = clamp((h / max(0.04, uWaveHeight * 0.85)) * 0.5 + 0.5, 0.0, 1.0);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

// Single enclosed pool water (+ lava) shader with harmonized bright tones (no pitch-black troughs)
const SEA_FRAGMENT_SHADER = `
  precision mediump float;

  uniform highp float uClock;
  uniform float uIsLava;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uCrestColor;
  uniform float uOpacity;

  varying highp vec2 vArenaXZ;
  varying highp float vElevation;

  vec2 poolCalmDepth(vec2 xz, float t) {
    float swayX = sin(t * 1.25) * 1.15;
    float swayY = cos(t * 1.05) * 1.15;
    float p1 = sin(xz.x * 0.28 + cos(xz.y * 0.24 + swayX) * 0.95);
    float p2 = cos(xz.y * 0.3 - sin(xz.x * 0.26 + swayY) * 0.95);
    float depth = clamp(0.42 + (p1 + p2) * 0.24 + (vElevation - 0.5) * 0.26, 0.0, 1.0);
    float sheen = smoothstep(0.36, 0.9, 0.5 + (p1 * p2) * 0.68);
    return vec2(depth, sheen * 0.6);
  }

  void main() {
    float t = uClock * (uIsLava > 0.5 ? 0.86 : 1.05);
    vec2 res = poolCalmDepth(vArenaXZ, t);

    float bodyTone = res.x;
    float crestGlow = res.y;
    float edgeDist = min(24.0 - abs(vArenaXZ.x), 14.0 - abs(vArenaXZ.y));
    float shore = 1.0 - smoothstep(0.0, 0.75, edgeDist);

    vec3 col = mix(uDeepColor, uMidColor, smoothstep(0.08, 0.85, bodyTone));
    if (uIsLava > 0.5) {
      col = mix(col, uCrestColor, clamp(crestGlow * 0.62, 0.0, 1.0));
      col = mix(col, uCrestColor, shore * 0.18);
    } else {
      col = mix(col, uCrestColor, clamp(crestGlow * 0.72, 0.0, 1.0));
      col = mix(col, uCrestColor, shore * 0.24);
    }

    gl_FragColor = vec4(col, uOpacity);
  }
`;

export function createOceanSurface(
  scene: THREE.Scene,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  initialMode: SeaMode = 'water',
): OceanSurfaceHandle {
  let currentMode: SeaMode = initialMode;
  const spec = initialMode === 'lava' ? LAVA_SEA_SPEC : KRISTAL_SIGLIK_SPEC;

  const uniforms = {
    uClock: { value: 0 },
    uIsLava: { value: initialMode === 'lava' ? 1 : 0 },
    uWaveHeight: { value: spec.waveHeight },
    uWaveFreq: { value: spec.waveFreq },
    uDeepColor: { value: new THREE.Color(spec.deepHex) },
    uMidColor: { value: new THREE.Color(spec.midHex) },
    uCrestColor: { value: new THREE.Color(spec.crestHex) },
    uOpacity: { value: spec.opacity },
  };

  const surfaceGeo = new THREE.PlaneGeometry(
    TERRAIN_SPEC.width - 0.04,
    TERRAIN_SPEC.length - 0.04,
    24,
    14,
  );
  geometries.push(surfaceGeo);

  const surfaceMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SEA_VERTEX_SHADER,
    fragmentShader: SEA_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  materials.push(surfaceMat);

  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  surfaceMesh.rotation.x = -Math.PI / 2;
  surfaceMesh.position.y = WATER_SPEC.height;
  surfaceMesh.renderOrder = 2;
  scene.add(surfaceMesh);

  // Translucent 1-unit basin liquid side walls
  const sideWallMat = new THREE.MeshBasicMaterial({
    color: spec.sideHex,
    transparent: true,
    opacity: initialMode === 'lava' ? 0.72 : 0.44,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  materials.push(sideWallMat);

  const addSideWall = (w: number, x: number, z: number, rotY: number) => {
    const wallGeo = new THREE.PlaneGeometry(w, WATER_SPEC.height - 0.04);
    geometries.push(wallGeo);
    const wall = new THREE.Mesh(wallGeo, sideWallMat);
    wall.position.set(x, WATER_SPEC.height / 2, z);
    wall.rotation.y = rotY;
    wall.renderOrder = 1;
    scene.add(wall);
  };

  const halfW = TERRAIN_SPEC.width / 2;
  const halfL = TERRAIN_SPEC.length / 2;
  addSideWall(TERRAIN_SPEC.width - 0.06, 0, halfL - 0.03, 0);
  addSideWall(TERRAIN_SPEC.width - 0.06, 0, -halfL + 0.03, Math.PI);
  addSideWall(TERRAIN_SPEC.length - 0.06, -halfW + 0.03, 0, Math.PI / 2);
  addSideWall(TERRAIN_SPEC.length - 0.06, halfW - 0.03, 0, -Math.PI / 2);

  return {
    update: (dt: number) => {
      const activeSpec = currentMode === 'lava' ? LAVA_SEA_SPEC : KRISTAL_SIGLIK_SPEC;
      uniforms.uClock.value += dt * activeSpec.waveSpeed;
    },
    setMode: (mode: SeaMode) => {
      currentMode = mode;
      const next = mode === 'lava' ? LAVA_SEA_SPEC : KRISTAL_SIGLIK_SPEC;
      uniforms.uIsLava.value = mode === 'lava' ? 1 : 0;
      uniforms.uWaveHeight.value = next.waveHeight;
      uniforms.uWaveFreq.value = next.waveFreq;
      uniforms.uDeepColor.value.setHex(next.deepHex);
      uniforms.uMidColor.value.setHex(next.midHex);
      uniforms.uCrestColor.value.setHex(next.crestHex);
      uniforms.uOpacity.value = next.opacity;
      sideWallMat.color.setHex(next.sideHex);
      sideWallMat.opacity = mode === 'lava' ? 0.72 : 0.44;
    },
  };
}
