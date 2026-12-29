import * as THREE from 'three';
import type { Pose } from './session';

export const CAMERA_MODES = ['chase', 'tcam', 'cockpit', 'nose'] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export const CAMERA_LABEL: Record<CameraMode, string> = {
  chase: 'Chase',
  tcam: 'T-cam',
  cockpit: 'Cockpit',
  nose: 'Nose',
};

const KEY = 'undercut.camera';

export function loadCameraMode(): CameraMode {
  try {
    const v = localStorage.getItem(KEY);
    if (CAMERA_MODES.includes(v as CameraMode)) return v as CameraMode;
  } catch {
    /* storage blocked: fall through */
  }
  return 'chase';
}

export function saveCameraMode(mode: CameraMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
}

export function nextCameraMode(mode: CameraMode): CameraMode {
  return CAMERA_MODES[(CAMERA_MODES.indexOf(mode) + 1) % CAMERA_MODES.length]!;
}

/**
 * Onboard rigs in the car's frame (metres, +x forward, +y up), taken from the Blender build:
 * the airbox mouth is at x -0.22, z 0.92; the helmet sphere ends at x 0.22, z 0.73; the nose
 * tip is at x 2.6, top z 0.29; at x 1.85 the nose top is z 0.44.
 */
interface Rig {
  eye: [number, number];
  look: [number, number];
  fov: number;
  near: number;
  /** How much of the car's vertical bump to pass on, for a touch of life. */
  shake: number;
}

const RIGS: Record<Exclude<CameraMode, 'chase'>, Rig> = {
  tcam: { eye: [-0.12, 1.2], look: [14, 0.6], fov: 66, near: 0.1, shake: 0.6 },
  cockpit: { eye: [0.24, 0.8], look: [12, 0.55], fov: 72, near: 0.05, shake: 1 },
  nose: { eye: [1.45, 0.6], look: [14, 0.35], fov: 70, near: 0.05, shake: 0.4 },
};

const CHASE_NEAR = 0.5;

/** Converts sim coordinates (x, y, z-up) to three (x, y-up, -y). */
export const toWorld = (x: number, y: number, z: number, out = new THREE.Vector3()) => out.set(x, z, -y);

/**
 * Moves the camera for the chosen mode. Chase eases behind the car; onboard cameras are fixed
 * to it, so they move exactly with the car.
 */
export class CameraRig {
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private world = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private target = new THREE.Vector3();
  private targetLook = new THREE.Vector3();
  private prevZ = 0;
  private bump = 0;

  update(camera: THREE.PerspectiveCamera, mode: CameraMode, p: Pose, dt: number, cut: boolean) {
    toWorld(p.x, p.y, p.z, this.world);
    this.fwd.set(Math.cos(p.heading), 0, -Math.sin(p.heading));
    // Vertical bump: how fast the car is rising or falling, smoothed, for onboard shake.
    const vz = dt > 0 ? (p.z - this.prevZ) / dt : 0;
    this.prevZ = p.z;
    this.bump += (THREE.MathUtils.clamp(vz, -3, 3) * 0.01 - this.bump) * (1 - Math.exp(-dt * 20));
    if (cut) this.bump = 0;

    let fov: number;
    let near: number;
    if (mode === 'chase') {
      const back = 7.2 + Math.min(2, p.speed / 40);
      this.target.copy(this.world).addScaledVector(this.fwd, -back);
      this.target.y += 2.3;
      this.targetLook.copy(this.world).addScaledVector(this.fwd, 6);
      this.targetLook.y += 0.9;
      this.pos.lerp(this.target, cut ? 1 : 1 - Math.exp(-dt * 9));
      this.look.lerp(this.targetLook, cut ? 1 : 1 - Math.exp(-dt * 14));
      fov = 58 + Math.min(10, p.speed / 9); // widen with speed for a sense of pace
      near = CHASE_NEAR;
    } else {
      const r = RIGS[mode];
      this.pos.copy(this.world).addScaledVector(this.fwd, r.eye[0]);
      this.pos.y += r.eye[1] + this.bump * r.shake;
      this.look.copy(this.world).addScaledVector(this.fwd, r.look[0]);
      this.look.y += r.look[1];
      fov = r.fov + Math.min(6, p.speed / 15);
      near = r.near;
    }

    camera.position.copy(this.pos);
    camera.lookAt(this.look);
    let dirty = false;
    if (camera.near !== near) {
      camera.near = near;
      dirty = true;
    }
    const f = cut ? fov : camera.fov + (fov - camera.fov) * (1 - Math.exp(-dt * 3));
    if (Math.abs(camera.fov - f) > 0.05 || cut) {
      camera.fov = f;
      dirty = true;
    }
    if (dirty) camera.updateProjectionMatrix();
  }

  private gridClock = 0;
  private gridSlot = 0;

  /**
   * Pre-race TV shot: a slow dolly down the grid from the outside, easing from car to car
   * in starting order (poses front to back).
   */
  updateGrid(camera: THREE.PerspectiveCamera, poses: Pose[], dt: number, cut: boolean) {
    if (cut) this.gridClock = 0;
    this.gridClock += dt;
    const n = poses.length;
    const f = (this.gridClock / 2.6) % n;
    const i = Math.floor(f);
    const k = THREE.MathUtils.smootherstep(f - i, 0, 1);
    if (i < this.gridSlot) cut = true; // back to pole: a hard cut, as a TV director would
    this.gridSlot = i;
    const a = poses[i]!;
    const b = poses[(i + 1) % n]!;
    const wrap = i === n - 1; // jump back to pole instead of panning across the whole grid
    const q = wrap ? a : b;
    const t = wrap ? 0 : k;
    const x = a.x + (q.x - a.x) * t;
    const y = a.y + (q.y - a.y) * t;
    const z = a.z + (q.z - a.z) * t;
    const h = a.heading;
    toWorld(x, y, z, this.world);
    this.fwd.set(Math.cos(h), 0, -Math.sin(h));
    const right = new THREE.Vector3(Math.sin(h), 0, Math.cos(h));
    this.target.copy(this.world).addScaledVector(this.fwd, 9).addScaledVector(right, 10);
    this.target.y += 2.4;
    this.targetLook.copy(this.world).addScaledVector(this.fwd, -1);
    this.targetLook.y += 0.5;
    const ease = cut ? 1 : 1 - Math.exp(-dt * 2.5);
    this.pos.lerp(this.target, ease);
    this.look.lerp(this.targetLook, ease);
    camera.position.copy(this.pos);
    camera.lookAt(this.look);
    if (camera.near !== CHASE_NEAR || Math.abs(camera.fov - 40) > 0.05) {
      camera.near = CHASE_NEAR;
      camera.fov = 40; // long lens, like a trackside TV camera
      camera.updateProjectionMatrix();
    }
  }
}
