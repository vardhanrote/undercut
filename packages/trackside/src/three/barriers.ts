import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import { BARRIER, type Layout } from '../layout';
import { GeometryBuilder, col, trackPoint, wall } from './geom';

/** Armco, tyre walls and pit wall as one solid mesh; catch fencing as a second, see-through one. */
export function buildBarriers(t: Track, L: Layout) {
  const S = L.style;
  const armco = col(S.armco);
  const armcoDark = col(S.armco).multiplyScalar(0.7);
  const tyres = col(S.tyreWall);
  const tyreBand = col(S.kerbRed);
  const tyreBandWhite = col(S.kerbWhite);
  const concrete = col(S.concrete);
  const solid = new GeometryBuilder();
  const fence = new GeometryBuilder();
  const posts: THREE.Matrix4[] = [];

  for (const [side, sg] of [
    [L.left, 1],
    [L.right, -1],
  ] as const) {
    const d = (i: number) => sg * side.barrier[i]!;
    const is = (kind: number) => (i: number) => side.barrierKind[i] === kind;
    // Armco: two rails on posts.
    wall(solid, t, d, 0.35, 0.65, (i) => (is(BARRIER.armco)(i) ? armco : null));
    wall(solid, t, d, 0.7, 0.95, (i) => (is(BARRIER.armco)(i) ? armcoDark : null));
    // Tyre wall: 1.1 m stack, with coloured belts.
    wall(solid, t, d, 0, 1.1, (i) => (is(BARRIER.tyres)(i) ? (Math.floor(i / 3) % 4 === 0 ? (Math.floor(i / 12) % 2 ? tyreBand : tyreBandWhite) : tyres) : null));
    // Top of the tyre stack so it reads as a solid block from the car.
    const back = (i: number) => sg * (side.barrier[i]! + 1.2);
    for (let i = 0; i < t.n; i++) {
      if (!is(BARRIER.tyres)(i)) continue;
      const j = t.wrap(i + 1);
      solid.quad(trackPoint(t, i, d(i), 1.1), trackPoint(t, i, back(i), 1.1), trackPoint(t, j, d(j), 1.1), trackPoint(t, j, back(j), 1.1), tyres);
    }
    // Pit wall: 1.2 m concrete.
    wall(solid, t, d, 0, 1.2, (i) => (is(BARRIER.pitWall)(i) ? concrete : null));
    // Catch fence above tyre walls (where cars hit hardest), with posts every 6 m.
    wall(fence, t, (i) => sg * (side.barrier[i]! + 0.6), 1.1, 4.2, (i) => (is(BARRIER.tyres)(i) ? col(S.fence) : null));
    for (let i = 0; i < t.n; i += 3) {
      if (!is(BARRIER.tyres)(i)) continue;
      const [x, y, z] = trackPoint(t, i, sg * (side.barrier[i]! + 0.6), 2.1);
      posts.push(new THREE.Matrix4().makeTranslation(x, y, z));
    }
    // Armco posts every 4 m.
    for (let i = 0; i < t.n; i += 2) {
      if (!is(BARRIER.armco)(i)) continue;
      const [x, y, z] = trackPoint(t, i, sg * (side.barrier[i]! + 0.15), 0.45);
      posts.push(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeScale(0.6, 0.22, 0.6)));
    }
  }

  const postGeo = new THREE.BoxGeometry(0.12, 4.2, 0.12);
  const postMesh = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: S.fence }), posts.length);
  posts.forEach((m, k) => postMesh.setMatrixAt(k, m));
  postMesh.instanceMatrix.needsUpdate = true;

  const solidMesh = new THREE.Mesh(solid.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const fenceMesh = new THREE.Mesh(
    fence.build(),
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  return [solidMesh, fenceMesh, postMesh];
}
