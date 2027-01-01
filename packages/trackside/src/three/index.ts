import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import type { Layout } from '../layout';
import { buildBarriers } from './barriers';
import { buildAdBoards, buildSausages, buildSkids } from './dressing';
import { buildSky, sunDirection } from './sky';
import { buildTerrain, buildTrees } from './nature';
import { buildStructures, type StartLightRig } from './structures';
import { buildSurfaces, surfaceMaterials } from './surface';
import { chunkStatic } from './chunk';

/** Culling cell for the venue's circuit-wide meshes (m). */
const CHUNK_M = 300;

export type { StartLightRig } from './structures';
export { SEG, SEG_CLASSES, SEG_STEP, segColour, buildSegmentationGround, type SegClass } from './segmentation';
export { sunDirection } from './sky';

export interface Venue {
  group: THREE.Group;
  startLights: StartLightRig;
  /** Sky dome; keep it centred on the camera. */
  sky: THREE.Object3D;
  /** Unit vector towards the sun, for the directional light. */
  sunDir: THREE.Vector3;
  /**
   * For the vision exporter: the ground meshes (hidden in the label pass, replaced by the
   * segmentation ground), decals lying on them (skid marks) and the far terrain (grass).
   */
  parts: { ground: THREE.Object3D[]; decals: THREE.Object3D[]; terrain: THREE.Object3D };
  /** Advance venue animation (crowd, flags) to time t seconds and follow the camera with the sky. */
  update(t: number, camera: THREE.Camera): void;
  dispose(): void;
}

/** Build the whole venue from a layout. Browser-only (uses canvas for board labels). */
export function buildVenue(track: Track, layout: Layout): Venue {
  const group = new THREE.Group();
  group.name = `venue:${track.data.id}`;
  const surfaces = buildSurfaces(track, layout);
  const mats = surfaceMaterials();
  const ground = [new THREE.Mesh(surfaces.base, mats.base), new THREE.Mesh(surfaces.asphalt, mats.asphalt), new THREE.Mesh(surfaces.paint, mats.paint)];
  group.add(...ground);
  const terrain = buildTerrain(layout);
  group.add(terrain);
  group.add(...buildBarriers(track, layout));
  const structures = buildStructures(track, layout);
  group.add(...structures.objects);
  group.add(...buildTrees(layout));
  const decals = buildSkids(track, layout);
  group.add(...buildAdBoards(track, layout), ...buildSausages(track, layout), ...decals);
  // Let the camera skip scenery behind and beside it.
  chunkStatic(group, CHUNK_M);
  // Static scenery never moves: skip per-frame matrix updates.
  group.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  const sky = buildSky(layout.style);
  group.add(sky);
  return {
    group,
    sky,
    sunDir: sunDirection(layout.style),
    startLights: structures.lights,
    parts: { ground, decals, terrain },
    update(t, camera) {
      structures.crowdTime.value = t;
      sky.position.copy(camera.position);
      sky.updateMatrix();
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => {
          (x as THREE.MeshBasicMaterial).map?.dispose();
          x.dispose();
        });
      });
    },
  };
}
