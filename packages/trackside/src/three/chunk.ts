import * as THREE from 'three';

/** Camera layer for a mesh whose geometry now lives in its chunks: hidden, children still drawn. */
const CHUNKED_AWAY = 31;

const cellKey = (x: number, z: number, cell: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;

/**
 * Venue meshes are merged circuit-wide (few draw calls), which also means the camera can never
 * skip any of them: every triangle of the circuit is drawn every frame. This splits each large
 * mesh into square cells on the ground (by triangle centre, or instance position) so frustum
 * culling drops the cells behind and beside the camera.
 *
 * Chunks are children of the original mesh, which stops drawing itself but stays in the tree,
 * so anything that hides or finds the original (the vision exporter's label pass) still works.
 * Run before the venue's matrices are frozen.
 */
export function chunkStatic(group: THREE.Object3D, cell: number, minTris = 8000) {
  const targets: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.frustumCulled || Array.isArray(m.material)) return;
    const inst = m as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const per = (inst.geometry.index ? inst.geometry.index.count : inst.geometry.attributes.position!.count) / 3;
      if (inst.count * per < minTris) return; // splitting adds draw calls: only worth it for heavy meshes
      inst.computeBoundingSphere();
      if (inst.boundingSphere!.radius > cell) targets.push(m);
      return;
    }
    if ((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position!.count) / 3 < minTris) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere!.radius > cell) targets.push(m);
  });
  for (const m of targets) {
    const parts = (m as THREE.InstancedMesh).isInstancedMesh ? splitInstances(m as THREE.InstancedMesh, cell) : splitTriangles(m, cell);
    if (parts.length < 2) {
      parts.forEach((p) => p.geometry.dispose());
      continue;
    }
    for (const p of parts) {
      p.name = `${m.name || 'venue'}#chunk`;
      p.renderOrder = m.renderOrder;
      p.castShadow = m.castShadow;
      p.receiveShadow = m.receiveShadow;
      m.add(p);
    }
    m.layers.set(CHUNKED_AWAY);
  }
}

function splitTriangles(mesh: THREE.Mesh, cell: number): THREE.Mesh[] {
  const g = mesh.geometry;
  const pos = g.attributes.position!;
  const index = g.index ? Array.from(g.index.array) : [...Array(pos.count).keys()];
  const cells = new Map<string, number[]>();
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]!;
    const b = index[t + 1]!;
    const c = index[t + 2]!;
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const k = cellKey(x, z, cell);
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(a, b, c);
  }
  const out: THREE.Mesh[] = [];
  for (const tris of cells.values()) {
    // Copy just the vertices this cell uses, renumbered.
    const remap = new Map<number, number>();
    const newIndex = tris.map((v) => {
      let n = remap.get(v);
      if (n === undefined) remap.set(v, (n = remap.size));
      return n;
    });
    const order = [...remap.keys()];
    const part = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) {
      const src = attr as THREE.BufferAttribute;
      const Arr = src.array.constructor as new (n: number) => THREE.TypedArray;
      const dst = new Arr(order.length * src.itemSize);
      order.forEach((v, i) => {
        for (let k = 0; k < src.itemSize; k++) dst[i * src.itemSize + k] = src.array[v * src.itemSize + k]!;
      });
      part.setAttribute(name, new THREE.BufferAttribute(dst, src.itemSize, src.normalized));
    }
    part.setIndex(newIndex);
    part.computeBoundingSphere();
    out.push(new THREE.Mesh(part, mesh.material));
  }
  return out;
}

function splitInstances(mesh: THREE.InstancedMesh, cell: number): THREE.InstancedMesh[] {
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const cells = new Map<string, number[]>();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    const k = cellKey(p.x, p.z, cell);
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(i);
  }
  const src = mesh.geometry;
  const out: THREE.InstancedMesh[] = [];
  for (const ids of cells.values()) {
    // Shared per-vertex data; per-instance attributes split to match the instances.
    const geo = new THREE.BufferGeometry();
    geo.setIndex(src.index);
    for (const [name, attr] of Object.entries(src.attributes)) {
      const a = attr as THREE.BufferAttribute;
      if (!(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) {
        geo.setAttribute(name, a);
        continue;
      }
      const Arr = a.array.constructor as new (n: number) => THREE.TypedArray;
      const dst = new Arr(ids.length * a.itemSize);
      ids.forEach((id, i) => {
        for (let k = 0; k < a.itemSize; k++) dst[i * a.itemSize + k] = a.array[id * a.itemSize + k]!;
      });
      const inst = new THREE.InstancedBufferAttribute(dst, a.itemSize, a.normalized, (a as THREE.InstancedBufferAttribute).meshPerAttribute);
      geo.setAttribute(name, inst);
    }
    geo.boundingBox = src.boundingBox;
    geo.boundingSphere = src.boundingSphere;
    const part = new THREE.InstancedMesh(geo, mesh.material, ids.length);
    const c = new THREE.Color();
    ids.forEach((id, i) => {
      mesh.getMatrixAt(id, m);
      part.setMatrixAt(i, m);
      if (mesh.instanceColor) {
        mesh.getColorAt(id, c);
        part.setColorAt(i, c);
      }
    });
    part.computeBoundingSphere();
    out.push(part);
  }
  return out;
}
