/**
 * The UNDERCUT car in three.js: loads the Blender-built GLB once, then makes per-team
 * instances with their own livery, tyre-compound stripe, levels of detail and animation
 * (wheel spin and steer, DRS flap, brake glow). Sparks are one shared particle system.
 *
 * Local frame (three): +X forward, +Y up, +Z right, origin on the ground mid-wheelbase.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Livery } from '@undercut/data';
import type { Compound } from '@undercut/sim';
import { baseName, mergeRigid } from './merge';

export { mergeRigid } from './merge';

export type CarQuality = 'low' | 'medium' | 'high';

export const WHEEL_RADIUS = 0.36;

export const COMPOUND_COLOURS: Record<Compound, string> = {
  soft: '#ff2d2d',
  medium: '#ffd12e',
  hard: '#f4f4f6',
};

/** Materials repainted per car; everything else is shared by every instance. */
const PER_CAR = new Set(['livery_primary', 'livery_secondary', 'livery_accent', 'tyre_stripe', 'brake_glow']);

export interface CarModel {
  /** car_lod0, car_lod1, car_lod2 from the GLB. */
  lods: THREE.Object3D[];
  dispose(): void;
}

export async function loadCarModel(url: string): Promise<CarModel> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const lods = [0, 1, 2].map((i) => {
    const node = gltf.scene.getObjectByName(`car_lod${i}`);
    if (!node) throw new Error(`car model is missing car_lod${i}`);
    return node;
  });
  return {
    lods,
    dispose() {
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
        }
      });
    },
  };
}

export interface CarOptions {
  livery: Livery;
  compound: Compound;
  quality: CarQuality;
  /** The player's car: full detail up close. Rivals start one level lower. */
  hero: boolean;
  /** Environment map for reflections on medium and high. */
  envMap?: THREE.Texture | null;
}

export interface CarFrame {
  /** Road-wheel steering angle (rad, positive = left). */
  wheelAngle: number;
  /** m/s */
  speed: number;
  /** 0..1 */
  brake: number;
  drsOpen: boolean;
}

interface LodParts {
  steer: THREE.Object3D[];
  wheels: THREE.Object3D[];
  drs: THREE.Object3D | null;
  /** Added at load: a hinge for the front wing, and the bodywork that moves with ride height. */
  frontWing: THREE.Object3D | null;
  body: { o: THREE.Object3D; y: number }[];
}

/** Garage pose in setup clicks (1..11, 6 is the base setup). */
export interface SetupPose {
  frontWing: number;
  rearWing: number;
  rideHeight: number;
}

/** Front wing hinge: near the main plane's leading edge (three: +X forward, +Y up). */
const FRONT_WING_HINGE = new THREE.Vector3(2.62, 0.14, 0);
/** Per click: front wing pitch (rad), rear flap angle (rad), ride height (m). Exaggerated so the turntable shows it. */
const POSE_PER_CLICK = { front: 0.022, rear: 0.045, ride: 0.008 };


const sharedLambert = new Map<string, THREE.Material>();

function toQualityMaterial(src: THREE.MeshStandardMaterial, quality: CarQuality, envMap: THREE.Texture | null | undefined, shared: boolean) {
  if (quality === 'low') {
    const key = src.name;
    if (shared && sharedLambert.has(key)) return sharedLambert.get(key)!;
    const m = new THREE.MeshLambertMaterial({ name: src.name, color: src.color, emissive: src.emissive, emissiveIntensity: src.emissiveIntensity });
    if (shared) sharedLambert.set(key, m);
    return m;
  }
  const m = shared ? src : src.clone();
  if (envMap) {
    m.envMap = envMap;
    m.envMapIntensity = 0.2;
  }
  return m;
}

export class CarInstance {
  readonly group: THREE.LOD;
  private readonly parts: LodParts[] = [];
  private readonly paint = new Map<string, THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>();
  private readonly owned: THREE.Material[] = [];
  private spin = 0;
  private drs = 0;
  private heat = 0;
  private pose = { front: 0, rear: 0, ride: 0 };
  private poseTarget = { front: 0, rear: 0, ride: 0 };

  constructor(model: CarModel, opts: CarOptions) {
    this.group = new THREE.LOD();
    const levels = opts.hero ? [0, 1, 2] : [1, 2];
    const distances = opts.hero ? [0, 30, 110] : opts.quality === 'low' ? [0, 45] : [0, 70];
    const perCar = new Map<string, THREE.Material>();
    levels.forEach((lod, i) => {
      const root = model.lods[lod]!.clone(true);
      root.position.set(0, 0, 0);
      const parts: LodParts = { steer: [], wheels: [], drs: null, frontWing: null, body: [] };
      let wing: THREE.Object3D | null = null;
      root.traverse((o) => {
        const name = baseName(o.name);
        if (name.startsWith('steer_')) parts.steer.push(o);
        else if (name.startsWith('wheel_')) parts.wheels.push(o);
        else if (name === 'drs_pivot') parts.drs = o;
        else if (name === 'front_wing') wing = o;
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const swap = (mat: THREE.Material) => {
          const src = mat as THREE.MeshStandardMaterial;
          const key = baseName(src.name);
          if (PER_CAR.has(key)) {
            let m = perCar.get(key);
            if (!m) {
              m = toQualityMaterial(src, opts.quality, opts.envMap, false);
              perCar.set(key, m);
              this.owned.push(m);
              this.paint.set(key, m as THREE.MeshStandardMaterial);
            }
            return m;
          }
          return toQualityMaterial(src, opts.quality, opts.envMap, true);
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      });
      const frontWing = wing as THREE.Object3D | null;
      if (frontWing?.parent) {
        const hinge = new THREE.Group();
        hinge.position.copy(FRONT_WING_HINGE);
        frontWing.parent.add(hinge);
        frontWing.position.sub(FRONT_WING_HINGE);
        hinge.add(frontWing);
        parts.frontWing = hinge;
      }
      // Bodywork: every direct child of the car except the wheels and their steering pivots.
      const holder = root.children.length === 1 && !baseName(root.children[0]!.name).startsWith('wheel_') ? root.children[0]! : root;
      for (const c of holder.children) {
        const n = baseName(c.name);
        if (!n.startsWith('steer_') && !n.startsWith('wheel_')) parts.body.push({ o: c, y: c.position.y });
      }
      // One mesh per material per moving part: about 36 draw calls a car down to about 15.
      // A rival's far level is one mesh per material: wheel spin and steering can't be seen there.
      const far = !opts.hero && i === levels.length - 1;
      const moving = (n: string) => !far && (n.startsWith('steer_') || n.startsWith('wheel_') || n === 'drs_pivot' || n === 'front_wing');
      for (const m of mergeRigid(root, holder, moving))
        parts.body.push({ o: m, y: m.position.y });
      this.parts.push(parts);
      this.group.addLevel(root, distances[i]);
    });
    this.setLivery(opts.livery);
    this.setCompound(opts.compound);
  }

  setLivery(l: Livery) {
    this.paint.get('livery_primary')?.color.set(l.primary);
    this.paint.get('livery_secondary')?.color.set(l.secondary);
    this.paint.get('livery_accent')?.color.set(l.accent);
  }

  setCompound(c: Compound) {
    this.paint.get('tyre_stripe')?.color.set(COMPOUND_COLOURS[c]);
  }

  /** Garage: show a setup on the car (wing angles, ride height); eases there in update(). */
  setSetup(s: SetupPose) {
    this.poseTarget = {
      front: (s.frontWing - 6) * POSE_PER_CLICK.front,
      rear: (s.rearWing - 6) * POSE_PER_CLICK.rear,
      ride: (s.rideHeight - 6) * POSE_PER_CLICK.ride,
    };
  }

  /** Animate from the car's state; dt in seconds. */
  update(dt: number, f: CarFrame) {
    this.spin = (this.spin + (f.speed / WHEEL_RADIUS) * dt) % (Math.PI * 2);
    this.drs += ((f.drsOpen ? 1 : 0) - this.drs) * Math.min(1, dt * 12);
    // Brakes heat with braking power and cool down over a few seconds.
    this.heat += f.brake * (f.speed / 70) * dt * 2.4;
    this.heat *= Math.exp(-dt * 0.8);
    const glow = this.paint.get('brake_glow');
    if (glow) glow.emissiveIntensity = Math.min(3, Math.max(0, this.heat - 0.25) * 2.2);
    for (const p of this.parts) {
      for (const s of p.steer) s.rotation.y = f.wheelAngle;
      // Wheels spin about the axle (three's Z after the export); forward roll is negative Z.
      for (const w of p.wheels) w.rotation.z = -this.spin;
      // More rear wing = steeper flap (DRS open flattens it).
      if (p.drs) p.drs.rotation.z = this.drs * 0.45 - this.pose.rear;
      if (p.frontWing) p.frontWing.rotation.z = -this.pose.front;
      for (const b of p.body) b.o.position.y = b.y + this.pose.ride;
    }
    const k = Math.min(1, dt * 4);
    this.pose.front += (this.poseTarget.front - this.pose.front) * k;
    this.pose.rear += (this.poseTarget.rear - this.pose.rear) * k;
    this.pose.ride += (this.poseTarget.ride - this.pose.ride) * k;
  }

  dispose() {
    this.owned.forEach((m) => m.dispose());
  }
}

/** One pool of sparks shared by every car: a single draw call. */
export class Sparks {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private next = 0;

  constructor(readonly capacity = 400) {
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('life', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float life;
        varying float vLife;
        void main() {
          vLife = life;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = life > 0.0 ? (2.0 + 5.0 * life) * (40.0 / -mv.z) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vLife;
        void main() {
          if (vLife <= 0.0) discard;
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(c));
          vec3 col = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.95, 0.7), vLife);
          gl_FragColor = vec4(col * a * (0.6 + vLife), a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  /** Throw `n` sparks from a world point, travelling roughly with `velocity` (m/s). */
  emit(at: THREE.Vector3, velocity: THREE.Vector3, n: number) {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      this.pos.set([at.x, at.y + 0.02, at.z], i * 3);
      const spread = 6;
      this.vel.set(
        [
          velocity.x * 0.55 + (Math.random() - 0.5) * spread,
          1.5 + Math.random() * 3.5,
          velocity.z * 0.55 + (Math.random() - 0.5) * spread,
        ],
        i * 3,
      );
      this.life[i] = 0.6 + Math.random() * 0.4;
    }
  }

  update(dt: number) {
    let alive = false;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i]! <= 0) continue;
      alive = true;
      this.life[i] = Math.max(0, this.life[i]! - dt * 2.2);
      const j = i * 3;
      this.vel[j + 1] = this.vel[j + 1]! - 9.81 * dt;
      this.pos[j] = this.pos[j]! + this.vel[j]! * dt;
      this.pos[j + 1] = Math.max(0, this.pos[j + 1]! + this.vel[j + 1]! * dt);
      this.pos[j + 2] = this.pos[j + 2]! + this.vel[j + 2]! * dt;
    }
    if (alive) {
      this.points.geometry.attributes.position!.needsUpdate = true;
      this.points.geometry.attributes.life!.needsUpdate = true;
    }
  }

  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
