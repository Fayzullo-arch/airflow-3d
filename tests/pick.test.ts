import { BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { pickHit } from '../src/render/pick/pick';

const item = (id: string, x: number, selected: boolean) => {
  const group = new Group(), box = new BoxGeometry(0.4, 0.4, 0.4);
  group.add(new Mesh(box, new MeshBasicMaterial()));
  if (selected) group.add(new LineSegments(new EdgesGeometry(box), new LineBasicMaterial()));
  group.position.x = x;
  group.userData.pick = { selection: { type: 'object', id }, drag: 'floor' };
  group.updateMatrixWorld(true);
  return group;
};
const at = (x: number) => new Raycaster(new Vector3(x, 5, 0), new Vector3(0, -1, 0));

describe('selecting in the scene', () => {
  it('the frame of the selected object does not catch a click on the object next to it', () => {
    const items = [item('a', 0, true), item('b', 0.6, false)];
    expect(pickHit(at(0.6), items)?.info.selection).toEqual({ type: 'object', id: 'b' });
    expect(pickHit(at(0), items)?.info.selection).toEqual({ type: 'object', id: 'a' });
    expect(pickHit(at(0.3), items)).toBeNull();
  });
});
