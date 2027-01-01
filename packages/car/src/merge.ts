import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Strip the exporter's numeric suffixes (`wheel_fl_lod0.001` -> `wheel_fl`). */
export const baseName = (name: string) => name.replace(/_lod\d.*$/, '').replace(/\.\d+$/, '');

/** Camera layer for meshes whose geometry now lives in a merged mesh: hidden, children still drawn. */
const MERGED_AWAY = 31;

/**
 * Cuts a car's draw calls: every set of meshes that moves together (the bodywork, each wheel,
 * the DRS flap...) becomes one mesh per material, in the frame of the part that moves it.
 * `isJoint` names the moving parts. Originals stay in the tree (their transforms still carry
 * the animation) but are moved to a camera layer nobody renders.
 *
 * Call after materials are final and with world matrices up to date. Returns the merged
 * bodywork meshes (children of `holder`) so ride height can move them.
 */
export function mergeRigid(root: THREE.Object3D, holder: THREE.Object3D, isJoint: (name: string) => boolean): THREE.Mesh[] {
  root.updateMatrixWorld(true);
  // Group each mesh under its nearest moving ancestor (itself, if it moves), else the holder.
  const groups = new Map<THREE.Object3D, THREE.Mesh[]>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    let frame: THREE.Object3D = holder;
    for (let p: THREE.Object3D | null = mesh; p && p !== holder && p !== root; p = p.parent) {
      if (isJoint(baseName(p.name))) {
        frame = p;
        break;
      }
    }
    let list = groups.get(frame);
    if (!list) groups.set(frame, (list = []));
    list.push(mesh);
  });

  const body: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  for (const [frame, meshes] of groups) {
    inv.copy(frame.matrixWorld).invert();
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const m of meshes) {
      rel.multiplyMatrices(inv, m.matrixWorld);
      const g = m.geometry.clone().applyMatrix4(rel);
      // Merging needs matching attributes: position and normal are all any car material uses.
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.index) g.setIndex([...Array(g.attributes.position!.count).keys()]);
      g.morphAttributes = {};
      let list = byMaterial.get(m.material as THREE.Material);
      if (!list) byMaterial.set(m.material as THREE.Material, (list = []));
      list.push(g);
    }
    for (const [material, geos] of byMaterial) {
      const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
      if (!merged) continue; // incompatible geometry: keep those originals drawn
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = `merged_${material.name}`;
      frame.add(mesh);
      if (frame === holder) body.push(mesh);
      for (const m of meshes) if (m.material === material) m.layers.set(MERGED_AWAY);
    }
  }
  return body;
}
