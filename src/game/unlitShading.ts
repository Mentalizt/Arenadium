import * as THREE from 'three';

// Matches the warm key floodlight (18, 42, 24), cool sky/ground hemisphere,
// and cool rim (-24, 20, -28) irradiance without runtime lights or shadows.
const KEY_LEN = Math.hypot(18, 42, 24);
const KEY_X = 18 / KEY_LEN;
const KEY_Y = 42 / KEY_LEN;
const KEY_Z = 24 / KEY_LEN;

const RIM_LEN = Math.hypot(-24, 20, -28);
const RIM_X = -24 / RIM_LEN;
const RIM_Y = 20 / RIM_LEN;
const RIM_Z = -28 / RIM_LEN;

export function computeDirectionalShade(
  nx: number,
  ny: number,
  nz: number,
): { r: number; g: number; b: number } {
  const len = Math.hypot(nx, ny, nz);
  const x = len > 1e-5 ? nx / len : 0;
  const y = len > 1e-5 ? ny / len : 1;
  const z = len > 1e-5 ? nz / len : 0;

  const hemiT = y * 0.5 + 0.5;
  const hemiR = 0.36 + (0.52 - 0.36) * hemiT;
  const hemiG = 0.4 + (0.56 - 0.4) * hemiT;
  const hemiB = 0.48 + (0.62 - 0.48) * hemiT;

  const keyDot = Math.max(0, x * KEY_X + y * KEY_Y + z * KEY_Z);
  const rimDot = Math.max(0, x * RIM_X + y * RIM_Y + z * RIM_Z);

  return {
    r: Math.min(1.18, hemiR + keyDot * 0.56 + rimDot * 0.12),
    g: Math.min(1.18, hemiG + keyDot * 0.51 + rimDot * 0.19),
    b: Math.min(1.18, hemiB + keyDot * 0.43 + rimDot * 0.25),
  };
}

export function mixColorWithEmissive(
  baseHex: number,
  emissiveHex?: number,
  emissiveIntensity: number = 0,
): number {
  if (emissiveHex === undefined || emissiveIntensity <= 0) return baseHex;
  const c = new THREE.Color(baseHex);
  const e = new THREE.Color(emissiveHex);
  c.r = Math.min(1, c.r + e.r * emissiveIntensity * 0.65);
  c.g = Math.min(1, c.g + e.g * emissiveIntensity * 0.65);
  c.b = Math.min(1, c.b + e.b * emissiveIntensity * 0.65);
  return c.getHex();
}

export function bakeNeutralShading(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const norm = geo.attributes.normal;
  const count = norm.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const s = computeDirectionalShade(
      norm.getX(i),
      norm.getY(i),
      norm.getZ(i),
    );
    colors[i * 3] = s.r;
    colors[i * 3 + 1] = s.g;
    colors[i * 3 + 2] = s.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function bakeColoredPiece(
  sourceGeo: THREE.BufferGeometry,
  baseHex: number,
  matrix: THREE.Matrix4,
  emissiveHex?: number,
  emissiveIntensity: number = 0,
): THREE.BufferGeometry {
  const nonIndexed = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  nonIndexed.applyMatrix4(matrix);
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }
  const norm = nonIndexed.attributes.normal;
  const count = norm.count;

  const base = new THREE.Color(baseHex);
  const em = emissiveHex !== undefined ? new THREE.Color(emissiveHex) : null;
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const s = computeDirectionalShade(
      norm.getX(i),
      norm.getY(i),
      norm.getZ(i),
    );
    let r = base.r * s.r;
    let g = base.g * s.g;
    let b = base.b * s.b;
    if (em && emissiveIntensity > 0) {
      r += em.r * emissiveIntensity;
      g += em.g * emissiveIntensity;
      b += em.b * emissiveIntensity;
    }
    colors[i * 3] = Math.min(1.5, r);
    colors[i * 3 + 1] = Math.min(1.5, g);
    colors[i * 3 + 2] = Math.min(1.5, b);
  }

  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Drop uv and normal to save VRAM and vertex bandwidth for unlit MeshBasicMaterial
  if (nonIndexed.attributes.uv) nonIndexed.deleteAttribute('uv');
  if (nonIndexed.attributes.normal) nonIndexed.deleteAttribute('normal');
  return nonIndexed;
}
