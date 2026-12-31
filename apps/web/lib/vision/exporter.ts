/**
 * Synthetic training data for the vision models, rendered by the game itself (dev only).
 *
 * Runs races on autopilot and, every so often, renders the frame twice from a random camera:
 * 1. the normal picture (what the model will see), saved as JPEG;
 * 2. an unlit label pass where every car is drawn in a flat colour that encodes its id and
 *    the ground is drawn in flat colours that encode its class (track, kerb, run-off, grass);
 *    everything else is black, so it hides whatever is behind it exactly as in the picture.
 * The label pass gives pixel-exact car boxes (visible part only) and a class mask for free.
 *
 * Variety: both circuits, day / golden hour / night, every team's livery as the player car,
 * five camera views (chase, T-cam, cockpit, nose, rear-facing) with jitter. Seeded, so an export
 * can be repeated exactly.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarInstance, loadCarModel, type CarModel } from '@undercut/car';
import { TEAMS, TRACK_IDS, type TrackId } from '@undercut/data';
import { AutoDriver } from '@undercut/sim';
import { TIMES_OF_DAY, buildLayout, type TimeOfDay } from '@undercut/trackside';
import { SEG, SEG_STEP, buildSegmentationGround, buildVenue, type Venue } from '@undercut/trackside/three';
import { CameraRig, toWorld } from '@/lib/game/camera';
import { DriveSession } from '@/lib/game/session';
import { CAR_STEP, decodeLabelPixels, maskToGrey, yoloDetectLines } from './labels';

export const VIEWS = ['chase', 'tcam', 'cockpit', 'nose', 'rear'] as const;
export type View = (typeof VIEWS)[number];
/** How often each view is picked. Chase and rear matter most: they are what perception uses. */
const VIEW_WEIGHTS: Record<View, number> = { chase: 0.35, tcam: 0.12, cockpit: 0.1, nose: 0.1, rear: 0.33 };

export interface ExportOptions {
  dataset: string;
  frames: number;
  width?: number;
  height?: number;
  seed?: number;
  tracks?: readonly TrackId[];
  /** Frames captured per race before starting a fresh one with a new look. */
  perRace?: number;
  /** Share of frames with no car in view that are kept anyway (negatives help the model). */
  keepEmpty?: number;
  onProgress?: (p: ExportProgress) => void;
  /** Where frames go. Default: POST to the dev API route. */
  save?: (frame: SavedFrame) => Promise<void>;
}

export interface ExportProgress {
  done: number;
  total: number;
  race: number;
  track: TrackId;
  time: TimeOfDay;
  view: View;
  cars: number;
  /** Latest picture, for the preview. */
  image: string;
}

export interface SavedFrame {
  dataset: string;
  name: string;
  image: string;
  mask: string;
  labels: string[];
  meta: Record<string, string | number | boolean>;
}

/** mulberry32: small, fast, seeded. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An unlit material that writes its colour (or vertex colour) to the target untouched. */
function rawMaterial(colour: THREE.Color | null, vertexColors = false) {
  return new THREE.ShaderMaterial({
    vertexColors,
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: colour ?? new THREE.Color(0, 0, 0) } },
    vertexShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec3 vC;
      void main() {
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        #ifdef USE_COLOR
          vC = color;
        #else
          vC = uColor;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() { gl_FragColor = vec4(vC, 1.0); }`,
  });
}

const carColour = (id: number) => new THREE.Color().setRGB(0, ((id + 1) * CAR_STEP) / 255, 0, THREE.LinearSRGBColorSpace);

type Swap = { obj: THREE.Object3D; normal: THREE.Material | THREE.Material[] | null; label: THREE.Material | null };

interface RaceScene {
  session: DriveSession;
  venue: Venue;
  cars: CarInstance[];
  segGround: THREE.Mesh;
  swaps: Swap[];
  carSwaps: Swap[][];
  dispose(): void;
}

export class FrameExporter {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 3500);
  private readonly rig = new CameraRig();
  private readonly target: THREE.WebGLRenderTarget;
  private readonly pixels: Uint8Array;
  private readonly maskCanvas: HTMLCanvasElement;
  private readonly black = rawMaterial(null);
  private readonly segMaterial = rawMaterial(null, true);
  private readonly carMaterials: THREE.ShaderMaterial[] = [];
  private envMap: THREE.Texture | null = null;
  private model: CarModel | null = null;
  private stopped = false;
  readonly width: number;
  readonly height: number;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly opts: ExportOptions) {
    this.width = opts.width ?? 640;
    this.height = opts.height ?? 360;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.width, this.height, false);
    // Match the game's look (react-three-fiber's defaults).
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera.aspect = this.width / this.height;
    this.target = new THREE.WebGLRenderTarget(this.width, this.height, { depthBuffer: true, samples: 0 });
    this.pixels = new Uint8Array(this.width * this.height * 4);
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = this.width;
    this.maskCanvas.height = this.height;
    for (let i = 0; i < 12; i++) this.carMaterials.push(rawMaterial(carColour(i)));
  }

  stop() {
    this.stopped = true;
  }

  async run(): Promise<number> {
    const o = this.opts;
    const rand = rng(o.seed ?? 1);
    const tracks = o.tracks ?? TRACK_IDS;
    const perRace = o.perRace ?? 120;
    const keepEmpty = o.keepEmpty ?? 0.35;
    const save = o.save ?? postFrame;

    this.model ??= await loadCarModel('/cars/car.glb');
    if (!this.envMap) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }

    let done = 0;
    let race = 0;
    while (done < o.frames && !this.stopped) {
      const track = tracks[race % tracks.length]!;
      const time = TIMES_OF_DAY[Math.floor(rand() * TIMES_OF_DAY.length)]!;
      const team = TEAMS[Math.floor(rand() * TEAMS.length)]!;
      const rs = this.buildRace(track, time, team.id);
      await this.startRace(rs.session);
      let captured = 0;
      let guard = 0;
      while (captured < perRace && done < o.frames && !this.stopped && rs.session.phase === 'racing' && guard++ < perRace * 8) {
        // Let the race move on 0.5 to 4 s between samples.
        const steps = 30 + Math.floor(rand() * 210);
        for (let i = 0; i < steps; i++) rs.session.update(1 / 60);
        const view = pickView(rand);
        const frame = this.capture(rs, view, rand);
        if (!frame.labels.length && rand() > keepEmpty) continue;
        const name = `${o.dataset}_${String(done).padStart(6, '0')}`;
        await save({
          dataset: o.dataset,
          name,
          image: frame.image,
          mask: frame.mask,
          labels: frame.labels,
          meta: { track, time, view, team: team.id, race, lap: rs.session.car.timing.lap },
        });
        done++;
        captured++;
        o.onProgress?.({ done, total: o.frames, race, track, time, view, cars: frame.labels.length, image: frame.image });
        await new Promise((r) => setTimeout(r, 0)); // let the page breathe
      }
      rs.dispose();
      race++;
    }
    return done;
  }

  private buildRace(trackId: TrackId, time: TimeOfDay, teamId: string): RaceScene {
    const session = new DriveSession(trackId, teamId, 15);
    const ai = new AutoDriver(session.track, session.car.params);
    session.controlOverride = () => ai.control(session.car);

    const layout = buildLayout(session.track, { quality: 'high', time });
    const S = layout.style;
    const venue = buildVenue(session.track, layout);
    this.scene.background = new THREE.Color(S.skyHorizon);
    this.scene.fog = new THREE.Fog(S.fog, S.fogNear, S.fogFar);
    const hemi = new THREE.HemisphereLight(S.hemiSky, S.hemiGround, S.hemiIntensity);
    const sunPos = venue.sunDir.clone().multiplyScalar(800);
    const sun = new THREE.DirectionalLight(S.sunColor, S.sunIntensity);
    sun.position.copy(sunPos);
    this.scene.add(venue.group, hemi, sun);

    const cars = session.teams.map(
      (t, i) =>
        new CarInstance(this.model!, {
          livery: t.livery,
          compound: session.race.cars[i]!.tyres.compound,
          quality: 'high',
          hero: i === 0,
          envMap: this.envMap,
        }),
    );
    cars.forEach((c) => this.scene.add(c.group));

    const segGround = new THREE.Mesh(buildSegmentationGround(session.track, layout), this.segMaterial);
    segGround.visible = false;
    segGround.matrixAutoUpdate = false;
    this.scene.add(segGround);

    // Label-pass materials for everything in the venue, worked out once per race.
    const hidden = new Set<THREE.Object3D>([...venue.parts.ground, ...venue.parts.decals, venue.sky]);
    const swaps: Swap[] = [];
    venue.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!(m.isMesh || (obj as THREE.Points).isPoints || (obj as THREE.Line).isLine || (obj as THREE.Sprite).isSprite)) return;
      let label: THREE.Material | null = this.black;
      let under: THREE.Object3D | null = obj;
      while (under && under !== venue.group) {
        if (hidden.has(under)) label = null;
        if (under === venue.parts.terrain) label = this.segGrass();
        under = under.parent;
      }
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (!m.isMesh || mats.some((x) => x?.transparent)) label = null; // see-through fences, sparks
      swaps.push({ obj, normal: m.material ?? null, label });
    });
    const carSwaps = cars.map((c, id) => {
      const list: Swap[] = [];
      c.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) list.push({ obj, normal: m.material, label: this.carMaterials[id]! });
      });
      return list;
    });

    return {
      session,
      venue,
      cars,
      segGround,
      swaps,
      carSwaps,
      dispose: () => {
        this.scene.remove(venue.group, hemi, sun, segGround, ...cars.map((c) => c.group));
        venue.dispose();
        segGround.geometry.dispose();
        cars.forEach((c) => c.dispose());
      },
    };
  }

  private grassMaterial: THREE.ShaderMaterial | null = null;
  private segGrass() {
    // Terrain beyond the barriers is grass: same encoding as the segmentation ground.
    this.grassMaterial ??= rawMaterial(new THREE.Color().setRGB((SEG.grass * SEG_STEP) / 255, 0, 0, THREE.LinearSRGBColorSpace));
    return this.grassMaterial;
  }

  /** Lights out without a key press, then run until the field is racing. */
  private async startRace(session: DriveSession) {
    session.input.onFirstInput?.();
    for (let i = 0; i < 60 * 12 && session.phase !== 'racing'; i++) session.update(1 / 60);
    // A little racing first so the field spreads out from the grid.
    const settle = 60 * 3;
    for (let i = 0; i < settle; i++) session.update(1 / 60);
  }

  private placeCars(rs: RaceScene) {
    for (const c of rs.session.race.cars) {
      const q = rs.session.pose(c.id);
      const inst = rs.cars[c.id]!;
      toWorld(q.x, q.y, q.z, inst.group.position);
      inst.group.rotation.y = q.heading;
      inst.update(1 / 60, q);
    }
  }

  private aim(rs: RaceScene, view: View, rand: () => number) {
    const cam = this.camera;
    const p = rs.session.pose(0);
    if (view === 'rear') {
      // Looking back from just above the rear wing, like a mirror or a rear-facing camera.
      const w = toWorld(p.x, p.y, p.z);
      const fwd = new THREE.Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading));
      cam.position.copy(w).addScaledVector(fwd, -2.6).setY(w.y + 0.95 + rand() * 0.25);
      const look = w.clone().addScaledVector(fwd, -30);
      look.y += 0.4;
      cam.lookAt(look);
      cam.fov = 62 + rand() * 14;
      cam.near = 0.05;
    } else {
      this.rig.update(cam, view, p, 1 / 60, true);
      cam.fov += (rand() - 0.5) * 8;
      if (view === 'chase') {
        cam.position.y += (rand() - 0.3) * 0.6;
        cam.translateX((rand() - 0.5) * 0.8);
      }
    }
    cam.rotateZ((rand() - 0.5) * 0.04); // a touch of roll
    cam.updateProjectionMatrix();
    rs.venue.update(rs.session.race.time, cam);
    rs.venue.startLights.set(0);
  }

  private capture(rs: RaceScene, view: View, rand: () => number) {
    this.placeCars(rs);
    // The player's own car: a full car in the chase view; in onboard and rear views it is part of
    // the camera rig, so it is hidden (rear) or drawn as an unlabelled occluder (onboard).
    const own = rs.cars[0]!;
    own.group.visible = view !== 'rear';
    this.aim(rs, view, rand);

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
    const image = this.canvas.toDataURL('image/jpeg', 0.9);

    // Label pass.
    const fog = this.scene.fog;
    const bg = this.scene.background;
    this.scene.fog = null;
    this.scene.background = new THREE.Color(0, 0, 0);
    const restore: (() => void)[] = [];
    const apply = (s: Swap, label: THREE.Material | null) => {
      const m = s.obj as THREE.Mesh;
      const vis = s.obj.visible;
      if (label) m.material = label;
      else s.obj.visible = false;
      restore.push(() => {
        m.material = s.normal as THREE.Material;
        s.obj.visible = vis;
      });
    };
    rs.swaps.forEach((s) => apply(s, s.label));
    rs.carSwaps.forEach((list, id) => list.forEach((s) => apply(s, id === 0 && view !== 'chase' ? this.black : s.label)));
    rs.segGround.visible = true;
    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.readRenderTargetPixels(this.target, 0, 0, this.width, this.height, this.pixels);
    this.renderer.setRenderTarget(null);
    rs.segGround.visible = false;
    restore.forEach((r) => r());
    this.scene.fog = fog;
    this.scene.background = bg;
    own.group.visible = true;

    const decoded = decodeLabelPixels(this.pixels, this.width, this.height, true);
    const labels = yoloDetectLines(decoded.boxes, this.width, this.height);
    const ctx = this.maskCanvas.getContext('2d')!;
    ctx.putImageData(new ImageData(maskToGrey(decoded.classes) as Uint8ClampedArray<ArrayBuffer>, this.width, this.height), 0, 0);
    const mask = this.maskCanvas.toDataURL('image/png');
    return { image, mask, labels };
  }

  dispose() {
    this.stopped = true;
    this.target.dispose();
    this.envMap?.dispose();
    this.renderer.dispose();
  }
}

function pickView(rand: () => number): View {
  let r = rand();
  for (const v of VIEWS) {
    r -= VIEW_WEIGHTS[v];
    if (r <= 0) return v;
  }
  return 'chase';
}

async function postFrame(frame: SavedFrame) {
  const res = await fetch('/api/dev/frames', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(frame) });
  if (!res.ok) throw new Error(`saving ${frame.name} failed: ${res.status} ${await res.text()}`);
}
