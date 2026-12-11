import test from 'node:test';
import assert from 'node:assert/strict';
import { getMobileRuntimeProfile } from './mobile-runtime.js';

test('activa perfil prudente para Android con 4 GB estimados', () => {
  const p = getMobileRuntimeProfile({ navigator: { userAgent: 'Android Mobile', deviceMemory: 4, hardwareConcurrency: 8 } });
  assert.equal(p.isConstrainedMobile, true);
  assert.deepEqual(p.verticalSize, [480, 854]);
  assert.equal(p.frameRate, 12);
  assert.equal(p.maxModelBytes, 20 * 1024 * 1024);
});
test('usa perfil prudente si Android no informa memoria', () => {
  const p = getMobileRuntimeProfile({ navigator: { userAgent: 'Android', hardwareConcurrency: 8 } });
  assert.equal(p.isConstrainedMobile, true);
});
test('mantiene perfil normal en escritorio', () => {
  const p = getMobileRuntimeProfile({ navigator: { userAgent: 'Windows Desktop', deviceMemory: 8, hardwareConcurrency: 8 } });
  assert.equal(p.isConstrainedMobile, false);
  assert.equal(p.frameRate, 15);
});
