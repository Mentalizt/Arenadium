import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  KRISTAL_SIGLIK_SPEC,
  LAVA_SEA_SPEC,
  createOceanSurface,
} from './seaSystem';

test('createOceanSurface uses single pool style in water & lava without fog uniforms or pitch-black lava', () => {
  const scene = new THREE.Scene();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const handle = createOceanSurface(scene, geometries, materials, 'water');
  const surfaceMat = materials[0] as THREE.ShaderMaterial;

  assert.equal(surfaceMat.uniforms.uIsLava.value, 0);
  assert.equal(surfaceMat.uniforms.uStyle, undefined);
  assert.equal(surfaceMat.uniforms.uFogDensity, undefined);
  assert.equal(surfaceMat.uniforms.uFogColor, undefined);
  assert.equal(surfaceMat.fragmentShader.includes('vFogDepth'), false);

  handle.setMode('lava');
  assert.equal(surfaceMat.uniforms.uIsLava.value, 1);

  // Lava deepHex must be warm crimson rather than near-black (Three.js stores linear RGB)
  const lavaDeep = new THREE.Color(LAVA_SEA_SPEC.deepHex);
  assert.ok(lavaDeep.r >= 0.25, `lava deep linear red (${lavaDeep.r}) should stay rich and non-black`);
  const waterDeep = new THREE.Color(KRISTAL_SIGLIK_SPEC.deepHex);
  assert.ok(waterDeep.b >= 0.15, `water deep linear blue (${waterDeep.b}) should stay vivid`);

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
});
