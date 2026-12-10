import assert from 'node:assert/strict';
import test from 'node:test';
import { createContinuousMesh, deformContinuousMesh, drawContinuousMesh } from './continuous-mesh.js';

test('continuous mesh shares every grid vertex between adjacent triangles', () => {
  const mesh = createContinuousMesh(300, 600, 8, 16);
  assert.equal(mesh.vertices.length, 9 * 17);
  assert.equal(mesh.triangles.length, 8 * 16 * 2);
  for (const triangle of mesh.triangles) {
    assert.equal(triangle.length, 3);
    for (const index of triangle) assert.ok(index >= 0 && index < mesh.vertices.length);
  }
});

test('local joint movement deforms the texture continuously without changing mesh topology', () => {
  const mesh = createContinuousMesh(300, 600, 8, 16);
  const controls = [{ x: 60, y: 180, dx: -24, dy: 12, radius: 0.09 }];
  const moved = deformContinuousMesh(mesh, controls);
  assert.equal(moved.length, mesh.vertices.length);
  assert.ok(moved.some((point, index) => Math.abs(point.x - mesh.vertices[index].x) > 1));
  const far = moved.at(-1);
  assert.ok(Math.abs(far.x - mesh.vertices.at(-1).x) < 1);
});

test('continuous mesh renderer draws each triangle through a shared affine texture', () => {
  const mesh = createContinuousMesh(100, 200, 4, 8);
  const calls = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {},
    transform: (...matrix) => calls.push(matrix), drawImage: (...args) => calls.push(args),
  };
  assert.equal(drawContinuousMesh(ctx, {}, mesh, mesh.vertices, { x: 0, y: 0, width: 100, height: 200 }), true);
  assert.equal(calls.filter((entry) => Array.isArray(entry) && entry.length === 6).length, mesh.triangles.length);
});
