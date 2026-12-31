import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import { CameraRig, toWorld } from '@/lib/game/camera';
import type { Pose } from '@/lib/game/session';
import type { Shot } from './director';

const CHASE_NEAR = 0.5;

/**
 * Broadcast cameras for the AI Director's replays. Trackside: a fixed long-lens camera beside
 * the track ahead of the car, panning as it passes. Heli: high and behind, slow. Chase: low
 * behind. Onboard: the T-cam.
 */
export class DirectorCamera {
  private rig = new CameraRig();
  private anchor = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private world = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private target = new THREE.Vector3();
  private shot: Shot | null = null;
  private side = 1;

  constructor(private readonly track: Track) {}

  update(camera: THREE.PerspectiveCamera, shot: Shot, p: Pose, dt: number, cut: boolean) {
    const fresh = cut || shot !== this.shot;
    this.shot = shot;
    if (shot.kind === 'onboard') {
      this.rig.update(camera, 'tcam', p, dt, fresh);
      return;
    }
    toWorld(p.x, p.y, p.z, this.world);
    this.fwd.set(Math.cos(p.heading), 0, -Math.sin(p.heading));
    let fov = 50;
    if (shot.kind === 'trackside') {
      if (fresh) {
        // Plant the camera beside the track where the car will be in about 2.5 s.
        const s = this.track.project(p.x, p.y).s + Math.max(60, p.speed * 2.5);
        this.side = -this.side;
        const q = this.track.pointAt(s, this.side * (this.track.halfWidth + 18));
        toWorld(q.x, q.y, q.z + 5, this.anchor);
      }
      this.pos.copy(this.anchor);
      this.target.copy(this.world);
      this.target.y += 0.8;
      this.look.lerp(this.target, fresh ? 1 : 1 - Math.exp(-dt * 12));
      // Long lens: keep the car about the same size in frame however far it is.
      const dist = this.pos.distanceTo(this.world);
      fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(9 / dist)), 6, 45);
    } else if (shot.kind === 'heli') {
      this.target.copy(this.world).addScaledVector(this.fwd, -45);
      this.target.y += 55;
      this.pos.lerp(this.target, fresh ? 1 : 1 - Math.exp(-dt * 1.5));
      this.look.lerp(this.world, fresh ? 1 : 1 - Math.exp(-dt * 4));
      fov = 38;
    } else {
      this.target.copy(this.world).addScaledVector(this.fwd, -10);
      this.target.y += 3.2;
      this.pos.lerp(this.target, fresh ? 1 : 1 - Math.exp(-dt * 6));
      this.target.copy(this.world).addScaledVector(this.fwd, 4);
      this.look.lerp(this.target, fresh ? 1 : 1 - Math.exp(-dt * 10));
      fov = 52;
    }
    camera.position.copy(this.pos);
    camera.lookAt(this.look);
    camera.near = CHASE_NEAR;
    camera.fov = fresh ? fov : camera.fov + (fov - camera.fov) * (1 - Math.exp(-dt * 5));
    camera.updateProjectionMatrix();
  }
}
