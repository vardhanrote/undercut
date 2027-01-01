import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { chunkStatic } from './chunk';

/** A long strip of quads along X, 0..2000 m: like a circuit-wide merged mesh. */
function strip(len = 2000, step = 10) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let x = 0, i = 0; x < len; x += step, i += 4) {
    pos.push(x, 0, 0, x + step, 0, 0, x + step, 0, 5, x, 0, 5);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0.5), 2));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial());
}

const visibleTris = (root: THREE.Object3D, cam: THREE.Camera) => {
  let n = 0;
  root.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.layers.test(cam.layers)) return;
    if (m.frustumCulled && !frustum.intersectsObject(m)) return;
    n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position!.count) / 3;
  });
  return n;
};

describe('chunkStatic', () => {
  it('keeps every triangle, split into cells', () => {
    const group = new THREE.Group();
    const mesh = strip();
    group.add(mesh);
    chunkStatic(group, 300, 100);
    const cam = new THREE.Camera(); // identity camera layers only
    let tris = 0;
    let chunks = 0;
    mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m !== mesh && m.isMesh) {
        chunks++;
        tris += m.geometry.index!.count / 3;
        expect(m.geometry.attributes.uv).toBeDefined();
      }
    });
    expect(tris).toBe(400);
    expect(chunks).toBe(7); // 2000 m in 300 m cells
    expect(mesh.layers.test(cam.layers)).toBe(false); // the original draws nothing itself
  });

  it('lets the camera skip cells it cannot see', () => {
    const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.5, 3500);
    cam.position.set(100, 2, 2.5);
    cam.lookAt(0, 2, 2.5); // looking back along -X from x = 100
    cam.updateMatrixWorld(true);
    const before = new THREE.Group();
    before.add(strip());
    const after = new THREE.Group();
    after.add(strip());
    chunkStatic(after, 300, 100);
    expect(visibleTris(before, cam)).toBe(400);
    expect(visibleTris(after, cam)).toBeLessThan(100);
  });

  it('splits instanced meshes and their per-instance attributes by cell', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const n = 100;
    geo.setAttribute('phase', new THREE.InstancedBufferAttribute(new Float32Array([...Array(n).keys()]), 1));
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) inst.setMatrixAt(i, m.makeTranslation(i * 20, 0, 0)); // 0..1980 m
    const group = new THREE.Group();
    group.add(inst);
    chunkStatic(group, 300, 100);
    const parts = inst.children as THREE.InstancedMesh[];
    expect(parts.reduce((a, p) => a + p.count, 0)).toBe(n);
    // every instance keeps its own phase next to its own matrix
    for (const p of parts) {
      const phase = p.geometry.getAttribute('phase') as THREE.InstancedBufferAttribute;
      for (let i = 0; i < p.count; i++) {
        p.getMatrixAt(i, m);
        expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(phase.getX(i) * 20, 6);
      }
    }
  });

  it('leaves light meshes alone: more draw calls would cost more than it saves', () => {
    const group = new THREE.Group();
    const light = strip(); // 400 triangles
    group.add(light);
    chunkStatic(group, 300, 8000);
    expect(light.children).toHaveLength(0);
  });

  it('leaves small meshes and unculled ones (the sky) alone', () => {
    const group = new THREE.Group();
    const small = strip(200);
    const sky = strip();
    sky.frustumCulled = false;
    group.add(small, sky);
    chunkStatic(group, 300, 100);
    expect(small.children).toHaveLength(0);
    expect(sky.children).toHaveLength(0);
  });
});
