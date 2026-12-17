import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  bakeColoredPiece,
  bakeNeutralShading,
  computeDirectionalShade,
  mixColorWithEmissive,
} from './unlitShading';

test('computeDirectionalShade keeps all surface normals bright and contrasts top vs bottom', () => {
  const top = computeDirectionalShade(0, 1, 0);
  const side = computeDirectionalShade(1, 0, 0);
  const bottom = computeDirectionalShade(0, -1, 0);

  assert.ok(bottom.r >= 0.35 && bottom.g >= 0.35 && bottom.b >= 0.35);
  assert.ok(top.r > side.r && top.g > side.g);
  assert.ok(top.r > bottom.r && top.g > bottom.g && top.b > bottom.b);

  const unnormalized = computeDirectionalShade(0, 5, 0);
  assert.ok(Math.abs(unnormalized.r - top.r) < 1e-6);
  assert.ok(Math.abs(unnormalized.g - top.g) < 1e-6);
  assert.ok(Math.abs(unnormalized.b - top.b) < 1e-6);
});

test('mixColorWithEmissive boosts target color monotonically and handles zero intensity', () => {
  assert.equal(mixColorWithEmissive(0x1e293b, 0x38bdf8, 0), 0x1e293b);
  assert.equal(mixColorWithEmissive(0x1e293b, undefined, 0.8), 0x1e293b);

  const boosted = mixColorWithEmissive(0xd97706, 0xfef08a, 0.8);
  assert.notEqual(boosted, 0xd97706);
  const baseC = new THREE.Color(0xd97706);
  const boostC = new THREE.Color(boosted);
  assert.ok(boostC.r >= baseC.r && boostC.g >= baseC.g && boostC.b >= baseC.b);
});

test('bakeColoredPiece bakes vertex colors and strips uv/normal for merged static meshes', () => {
  const box = new THREE.BoxGeometry(2, 2, 2);
  const baked = bakeColoredPiece(
    box,
    0xffffff,
    new THREE.Matrix4().makeTranslation(0, 1, 0),
  );
  assert.ok(baked.attributes.color);
  assert.equal(baked.attributes.uv, undefined);
  assert.equal(baked.attributes.normal, undefined);

  const neutral = bakeNeutralShading(new THREE.BoxGeometry(1, 1, 1));
  assert.ok(neutral.attributes.color);
});
