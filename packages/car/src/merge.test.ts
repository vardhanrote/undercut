import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeRigid } from './merge';

const box = (name: string, mat: THREE.Material, x = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m.name = name;
  m.position.x = x;
  return m;
};

/** A toy car: body parts in two materials, a wheel (itself a mesh) with a rim, a DRS flap. */
function toyCar() {
  const paint = new THREE.MeshLambertMaterial({ name: 'paint' });
  const carbon = new THREE.MeshLambertMaterial({ name: 'carbon' });
  const rubber = new THREE.MeshLambertMaterial({ name: 'rubber' });
  const root = new THREE.Group();
  const holder = new THREE.Group();
  holder.name = 'car_lod1';
  root.add(holder);
  holder.add(box('nose', paint, 2), box('sidepod', paint, 0), box('floor', carbon, 0), box('halo', carbon, 0.5));
  const steer = new THREE.Group();
  steer.name = 'steer_fl';
  steer.position.set(1.8, 0.36, -0.8);
  const wheel = box('wheel_fl', rubber);
  wheel.add(box('rim_fl', carbon));
  steer.add(wheel);
  holder.add(steer);
  const drs = new THREE.Group();
  drs.name = 'drs_pivot';
  drs.position.set(-2.4, 0.9, 0);
  drs.add(box('flap', paint), box('endplate', carbon, 0.2));
  holder.add(drs);
  root.updateMatrixWorld(true);
  return { root, holder, wheel, drs, steer, paint, carbon, rubber };
}

const drawn = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  const cam = new THREE.Camera();
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.layers.test(cam.layers)) out.push(m);
  });
  return out;
};

/** World-space bounding box of everything that would be drawn. */
const bounds = (root: THREE.Object3D) => {
  root.updateMatrixWorld(true);
  const b = new THREE.Box3();
  for (const m of drawn(root)) b.union(new THREE.Box3().setFromObject(m));
  return b;
};

describe('mergeRigid', () => {
  it('draws one mesh per material per rigid part', () => {
    const car = toyCar();
    expect(drawn(car.root)).toHaveLength(8);
    mergeRigid(car.root, car.holder, (n) => n.startsWith('wheel_') || n.startsWith('steer_') || n === 'drs_pivot');
    // body: paint + carbon; wheel: rubber + carbon; drs: paint + carbon
    expect(drawn(car.root)).toHaveLength(6);
  });

  it('keeps the car looking the same', () => {
    const before = bounds(toyCar().root);
    const car = toyCar();
    mergeRigid(car.root, car.holder, (n) => n.startsWith('wheel_') || n.startsWith('steer_') || n === 'drs_pivot');
    const after = bounds(car.root);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-6);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-6);
  });

  it('moving parts still move their merged meshes', () => {
    const car = toyCar();
    const joint = (n: string) => n.startsWith('wheel_') || n.startsWith('steer_') || n === 'drs_pivot';
    const body = mergeRigid(car.root, car.holder, joint);
    const before = bounds(car.root);
    car.drs.position.y += 1; // the flap lifts
    const after = bounds(car.root);
    expect(after.max.y - before.max.y).toBeCloseTo(1, 6);
    // the merged body meshes are returned so ride height can move them
    expect(body.length).toBe(2);
    expect(body.every((m) => m.parent === car.holder)).toBe(true);
  });

  it('keeps per-car materials apart', () => {
    const car = toyCar();
    const other = new THREE.MeshLambertMaterial({ name: 'paint' }); // same name, a different car's paint
    (car.holder.getObjectByName('nose') as THREE.Mesh).material = other;
    car.root.updateMatrixWorld(true);
    mergeRigid(car.root, car.holder, () => false);
    const mats = new Set(drawn(car.root).map((m) => m.material));
    expect(mats.has(other)).toBe(true);
    expect(mats.has(car.paint)).toBe(true);
  });
});

describe('mergeRigid with nothing moving', () => {
  it('makes one mesh per material for the whole car', () => {
    const car = toyCar();
    mergeRigid(car.root, car.holder, () => false);
    expect(drawn(car.root)).toHaveLength(3); // paint, carbon, rubber
  });
});
