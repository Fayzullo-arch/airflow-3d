import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { flatten } from '../src/render/camera/compass';

const look = (x: number, y: number, z: number, tilt = 0) => {
  const camera = new PerspectiveCamera();
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return flatten(camera.matrixWorldInverse.elements, tilt);
};
const near = (v: number[], to: number[]) => v.forEach((n, k) => expect(n).toBeCloseTo(to[k], 4));

describe('wind compass', () => {
  it('from above: north (z = -1) is up, east is right', () => {
    const at = look(0, 10, 0.001);
    near(at(0, -1), [0, -1]);
    near(at(1, 0), [1, 0]);
  });
  it('seen from behind: north is down, east is left', () => {
    const at = look(0, 10, -10);
    near(at(0, -1), [0, Math.SQRT1_2]);
    near(at(1, 0), [-1, 0]);
  });
  it('seen from the horizon the ring does not vanish, from the right side north is right', () => {
    near(look(0, 0.001, 10, 0.38)(0, -1), [0, -0.38]);
    near(look(10, 5, 0, 0.38)(0, -1), [1, 0]);
  });
});
