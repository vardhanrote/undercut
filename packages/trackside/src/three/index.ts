import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import type { Layout } from '../layout';
import { buildBarriers } from './barriers';
import { buildAdBoards, buildSausages, buildSkids } from './dressing';
import { buildSky, sunDirection } from './sky';
import { buildTerrain, buildTrees } from './nature';
import { buildStructures, type StartLightRig } from './structures';
import { buildSurfaces, surfaceMaterials } from './surface';

export type { StartLightRig } from './structures';
export { sunDirection } from './sky';

export interface Venue {
  group: THREE.Group;
  startLights: StartLightRig;
  /** Sky dome; keep it centred on the camera. */
  sky: THREE.Object3D;
  /** Unit vector towards the sun, for the directional light. */
  sunDir: THREE.Vector3;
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
  group.add(new THREE.Mesh(surfaces.base, mats.base), new THREE.Mesh(surfaces.asphalt, mats.asphalt), new THREE.Mesh(surfaces.paint, mats.paint));
  group.add(buildTerrain(layout));
  group.add(...buildBarriers(track, layout));
  const structures = buildStructures(track, layout);
  group.add(...structures.objects);
  group.add(...buildTrees(layout));
  group.add(...buildAdBoards(track, layout), ...buildSausages(track, layout), ...buildSkids(track, layout));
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
