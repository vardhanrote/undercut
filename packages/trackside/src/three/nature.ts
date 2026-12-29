import * as THREE from 'three';
import type { Layout } from '../layout';

function hash(n: number) {
  const x = Math.sin(n * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
}

/** Terrain heightfield, with subtle colour variation so the ground isn't a flat sheet. */
export function buildTerrain(L: Layout) {
  const { x0, y0, cell, nx, ny, heights } = L.terrain;
  const pos = new Float32Array(nx * ny * 3);
  const colours = new Float32Array(nx * ny * 3);
  const base = new THREE.Color(L.style.ground);
  const c = new THREE.Color();
  for (let gy = 0; gy < ny; gy++) {
    for (let gx = 0; gx < nx; gx++) {
      const k = gy * nx + gx;
      pos[k * 3] = x0 + gx * cell;
      pos[k * 3 + 1] = heights[k]!;
      pos[k * 3 + 2] = -(y0 + gy * cell);
      const v = 0.88 + hash(gx * 1.3 + gy * 7.9) * 0.2;
      c.copy(base).multiplyScalar(v);
      colours.set([c.r, c.g, c.b], k * 3);
    }
  }
  const idx: number[] = [];
  for (let gy = 0; gy < ny - 1; gy++) {
    for (let gx = 0; gx < nx - 1; gx++) {
      const a = gy * nx + gx;
      idx.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

/** Instanced trees: broadleaf for parkland, palms for the desert. Two draw calls in total. */
export function buildTrees(L: Layout) {
  const palm = L.style.tree === 'palm';
  const n = L.trees.length;
  const trunkGeo = palm ? new THREE.CylinderGeometry(0.18, 0.3, 9, 5).translate(0, 4.5, 0) : new THREE.CylinderGeometry(0.25, 0.4, 3.4, 5).translate(0, 1.7, 0);
  const crownGeo = palm
    ? new THREE.ConeGeometry(3.4, 1.6, 7, 1, true).rotateX(Math.PI).translate(0, 9.2, 0)
    : new THREE.IcosahedronGeometry(1, 0).scale(3.6, 4.6, 3.6).translate(0, 6.6, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: L.style.trunk }), n);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ side: palm ? THREE.DoubleSide : THREE.FrontSide }), n);
  const foliage = L.style.foliage.map((h) => new THREE.Color(h));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  L.trees.forEach((tr, k) => {
    q.setFromAxisAngle(up, hash(k) * Math.PI * 2);
    m.compose(new THREE.Vector3(tr.x, tr.z, -tr.y), q, new THREE.Vector3(tr.scale, tr.scale, tr.scale));
    trunks.setMatrixAt(k, m);
    crowns.setMatrixAt(k, m);
    crowns.setColorAt(k, foliage[tr.variant % foliage.length]!);
  });
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  return [trunks, crowns];
}
