import * as THREE from 'three';
import { PIT_RAMP_M, type Track } from '@undercut/sim';
import type { Board, Layout, Prop, Stand } from '../layout';
import { GeometryBuilder, col, strip, trackPoint } from './geom';

const CROWD_SHARE = { low: 0.25, medium: 0.6, high: 1 } as const;
const CROWD_COLOURS = ['#e8002d', '#f4f4f6', '#1f3d8a', '#f2c200', '#1d8a4a', '#ff7a1a', '#15151e', '#8a8a99', '#00a6c8'];

function heading(t: Track, i: number) {
  return Math.atan2(t.ty[i]!, t.tx[i]!);
}

/** Simple deterministic hash noise in [0, 1). */
function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Grandstands (stepped seating, roof, columns) plus an instanced, gently moving crowd. */
function buildStands(t: Track, L: Layout, gb: GeometryBuilder) {
  const S = L.style;
  const seat = col(S.standSeat);
  const seatDark = col(S.standSeat).multiplyScalar(0.75);
  const concrete = col(S.concrete);
  const roof = col(S.roof);
  const people: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const flags: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const share = CROWD_SHARE[L.quality];
  const palette = CROWD_COLOURS.map(col);
  const seg = 8;
  const rise = 0.55;
  const tread = 1.1;
  const place = (st: Stand) => {
    const sg = st.side === 'left' ? 1 : -1;
    for (let s = st.sFrom; s < st.sTo; s += seg) {
      const i = t.indexAt(s);
      const yaw = heading(t, i);
      for (let r = 0; r < st.rows; r++) {
        const d = st.offset + r * tread + tread / 2;
        const h = (r + 1) * rise;
        const [x, y, z] = trackPoint(t, i, sg * d, 0);
        gb.box(x, y + h / 2, z, seg + 0.05, h, tread, yaw, r % 2 ? seatDark : seat, r % 2 ? seatDark : seat);
        // Spectators on this row, facing the track.
        for (let p = -seg / 2 + 0.3; p < seg / 2; p += 0.6) {
          if (hash(i * 131 + r * 17 + p * 7) > share * 0.8) continue;
          const px = x + Math.cos(yaw) * p;
          const pz = z - Math.sin(yaw) * p;
          const m = new THREE.Matrix4().makeRotationY(yaw + (sg > 0 ? 0 : Math.PI));
          m.setPosition(px, y + h + 0.42, pz);
          const c = palette[Math.floor(hash(i * 7 + r * 3 + p) * palette.length)]!;
          people.push({ m, c });
          // About one in twenty-five waves a flag.
          if (L.quality !== 'low' && hash(i * 3.3 + r * 5.1 + p * 2.7) < 0.04) {
            const fm = m.clone();
            fm.setPosition(px, y + h + 1.45, pz);
            flags.push({ m: fm, c: palette[Math.floor(hash(i + r + p * 3) * palette.length)]! });
          }
        }
      }
      // Back wall, roof and columns.
      const back = st.offset + st.rows * tread + 0.3;
      const top = st.rows * rise;
      const [bx, by, bz] = trackPoint(t, i, sg * back, 0);
      gb.box(bx, by + (top + 4) / 2, bz, seg + 0.05, top + 4, 0.6, yaw, concrete);
      const [rx, ry, rz] = trackPoint(t, i, sg * (st.offset + (st.rows * tread) / 2), 0);
      gb.box(rx, ry + top + 4.2, rz, seg + 0.05, 0.35, st.rows * tread + 2, yaw, roof, roof);
      const [cx, cy, cz] = trackPoint(t, i, sg * (st.offset - 0.4), 0);
      gb.box(cx, cy + (top + 4.2) / 2, cz, 0.3, top + 4.2, 0.3, yaw, concrete);
    }
  };
  L.grandstands.forEach(place);

  const geo = new THREE.PlaneGeometry(0.45, 0.85);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const time = { value: 0 };
  const night = { value: L.style.night ? 1 : 0 };
  if (L.quality !== 'low') {
    // Each spectator bobs on their own rhythm; at night, phone and camera flashes pop.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.uniforms.uNight = night;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vFlash;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float ph = float(gl_InstanceID) * 1.618;
          transformed.y += max(0.0, sin(uTime * (3.0 + mod(ph, 3.0)) + ph)) * 0.12;
          vFlash = step(0.9985, fract(sin(float(gl_InstanceID) * 12.9898 + floor(uTime * 8.0) * 78.233) * 43758.5453));`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vFlash;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(vFlash * uNight * 4.0);');
    };
  }
  const crowd = new THREE.InstancedMesh(geo, mat, people.length);
  people.forEach((p, k) => {
    crowd.setMatrixAt(k, p.m);
    crowd.setColorAt(k, p.c);
  });
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;

  // Flags on short poles, rippling: the free edge sways more than the edge at the pole.
  const flagGeo = new THREE.PlaneGeometry(0.9, 0.55, 4, 1).translate(0.45, 0, 0);
  const flagMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  flagMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float fp = float(gl_InstanceID) * 2.399;
      float sway = sin(uTime * 5.0 + fp + position.x * 4.0) * position.x;
      transformed.z += sway * 0.35;
      transformed.x += sin(uTime * 1.3 + fp) * 0.15;`,
    );
  };
  const flagMesh = new THREE.InstancedMesh(flagGeo, flagMat, flags.length);
  flags.forEach((f, k) => {
    flagMesh.setMatrixAt(k, f.m);
    flagMesh.setColorAt(k, f.c);
  });
  flagMesh.instanceMatrix.needsUpdate = true;
  if (flagMesh.instanceColor) flagMesh.instanceColor.needsUpdate = true;
  return { crowd, flags: flagMesh, time };
}

/** Pit lane surface, pit building with garages and the start/finish gantry structure. */
function buildPits(t: Track, L: Layout, gb: GeometryBuilder, ground: GeometryBuilder) {
  const S = L.style;
  const p = L.pitBuilding;
  const sg = p.side === 'left' ? 1 : -1;
  const hw = t.halfWidth;
  const concrete = col(S.concrete);
  const door = col('#1c1c22');
  const glass = col('#20304a');
  const roof = col(S.roof);
  const accent = col(S.kerbRed);
  // Pit lane asphalt and its white line.
  const from = t.indexAt(p.laneFrom);
  const to = t.indexAt(p.laneTo);
  strip(ground, t, { a: () => sg * (hw + 2.5), b: () => sg * p.offset, ha: () => -0.02, from, to, color: () => col(S.asphalt) });
  strip(ground, t, { a: () => sg * (hw + 6.2), b: () => sg * (hw + 6.5), ha: () => -0.01, from, to, color: () => col(S.line) });
  // Pit entry and exit: the lane peels away from the track edge, bounded by a solid white line.
  const blend = (i: number, startI: number, len: number, rising: boolean) => {
    const k = ((i - startI + t.n) % t.n) / len;
    const u = Math.min(1, Math.max(0, rising ? k : 1 - k));
    return u * u * (3 - 2 * u);
  };
  const entryLen = Math.round(PIT_RAMP_M / t.step);
  const entryFrom = t.wrap(from - entryLen);
  const exitTo = t.wrap(to + entryLen);
  const laneEdge = (i: number, startI: number, rising: boolean) => sg * (hw + 0.3 + 2.2 * blend(i, startI, entryLen, rising));
  strip(ground, t, { a: () => sg * hw, b: (i) => sg * (hw + 0.4 + (p.offset - hw) * blend(i, entryFrom, entryLen, true)), ha: () => -0.02, from: entryFrom, to: from, color: () => col(S.asphalt) });
  strip(ground, t, { a: () => sg * hw, b: (i) => sg * (hw + 0.4 + (p.offset - hw) * blend(i, to, entryLen, false)), ha: () => -0.02, from: to, to: exitTo, color: () => col(S.asphalt) });
  strip(ground, t, { a: (i) => laneEdge(i, entryFrom, true) - sg * 0.15, b: (i) => laneEdge(i, entryFrom, true) + sg * 0.15, ha: () => -0.005, from: entryFrom, to: from, color: () => col(S.line) });
  strip(ground, t, { a: (i) => laneEdge(i, to, false) - sg * 0.15, b: (i) => laneEdge(i, to, false) + sg * 0.15, ha: () => -0.005, from: to, to: exitTo, color: () => col(S.line) });

  const seg = 6;
  for (let s = p.sFrom; s < p.sTo; s += seg) {
    const i = t.indexAt(s);
    const yaw = Math.atan2(t.ty[i]!, t.tx[i]!);
    const at = (d: number) => trackPoint(t, i, sg * d, 0);
    const [x, y, z] = at(p.offset + p.depth / 2);
    gb.box(x, y + 2.4, z, seg + 0.02, 4.8, p.depth, yaw, concrete);
    const [fx, fy, fz] = at(p.offset - 0.05);
    gb.box(fx, fy + 2, fz, seg - 0.6, 4, 0.12, yaw, door); // garage door
    const [ux, uy, uz] = at(p.offset + 0.8 + (p.depth - 0.8) / 2);
    gb.box(ux, uy + 6.2, uz, seg + 0.02, 2.8, p.depth - 0.8, yaw, glass, roof); // hospitality floor
    const [ax, ay, az] = at(p.offset + 0.7);
    gb.box(ax, ay + 4.95, az, seg + 0.02, 0.3, 0.25, yaw, accent);
  }
  // Podium on the pit building roof, overlooking the start/finish straight.
  const mi = t.indexAt((p.sFrom + p.sTo) / 2);
  const myaw = Math.atan2(t.ty[mi]!, t.tx[mi]!);
  const [px, py, pz] = trackPoint(t, mi, sg * (p.offset + 3), 0);
  gb.box(px, py + 8.1, pz, 14, 0.4, 6, myaw, col('#15151e'), col('#2a2a35')); // balcony
  const step = (along: number, height: number, colour: string) => {
    const x = px + Math.cos(myaw) * along;
    const z = pz - Math.sin(myaw) * along;
    gb.box(x, py + 8.3 + height / 2, z, 2.2, height, 1.8, myaw, col(colour), col('#f4f4f6'));
  };
  step(0, 1.2, '#e8002d');
  step(-2.4, 0.8, '#2a2a35');
  step(2.4, 0.5, '#2a2a35');
}

export interface StartLightRig {
  group: THREE.Group;
  /** Light up the first n of the 5 columns (0 = all out). */
  set(n: number): void;
}

function buildGantry(t: Track, L: Layout): StartLightRig {
  const S = L.style;
  const hw = t.halfWidth;
  const i = t.indexAt(L.gantry.s + 4);
  const yaw = Math.atan2(t.ty[i]!, t.tx[i]!);
  const group = new THREE.Group();
  const gb = new GeometryBuilder();
  const steel = col('#2a2a35');
  for (const d of [hw + 2, -(hw + 2)]) {
    const [x, y, z] = trackPoint(t, i, d, 0);
    gb.box(x, y + 4, z, 0.8, 8, 0.8, yaw, steel);
  }
  const [cx, cy, cz] = trackPoint(t, i, 0, 0);
  gb.box(cx, cy + 7.6, cz, 1, 0.8, 2 * hw + 4.8, yaw, steel);
  gb.box(cx, cy + 6.6, cz, 0.5, 1.6, 4.2, yaw, col('#0a0a0f'));
  group.add(new THREE.Mesh(gb.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  const off = new THREE.Color(S.night ? '#2a0008' : '#3a0a10');
  const on = new THREE.Color('#ff1a3c');
  const lamps: THREE.MeshBasicMaterial[] = [];
  const lampGeo = new THREE.CircleGeometry(0.28, 14);
  for (let c = 0; c < 5; c++) {
    const m = new THREE.MeshBasicMaterial({ color: off, side: THREE.DoubleSide });
    lamps.push(m);
    for (const row of [0, 1]) {
      const lamp = new THREE.Mesh(lampGeo, m);
      const lateral = (c - 2) * 0.8;
      // Facing back down the straight, towards the grid.
      lamp.position.set(cx - Math.cos(yaw) * 0.27 + Math.sin(yaw) * lateral, cy + 6.95 - row * 0.7, cz + Math.sin(yaw) * 0.27 + Math.cos(yaw) * lateral);
      lamp.rotation.y = yaw - Math.PI / 2;
      group.add(lamp);
    }
  }
  return {
    group,
    set(n) {
      lamps.forEach((m, k) => m.color.copy(k < n ? on : off));
    },
  };
}

/** One texture atlas for every board label, so all boards are a single draw call. */
function buildBoards(t: Track, L: Layout) {
  if (typeof document === 'undefined') return null;
  const labels = [...new Set(L.boards.map((b) => b.label))];
  const grid = Math.ceil(Math.sqrt(labels.length));
  const px = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = grid * px;
  const ctx = canvas.getContext('2d')!;
  const cellOf = new Map<string, [number, number]>();
  labels.forEach((label, k) => {
    const gx = k % grid;
    const gy = Math.floor(k / grid);
    cellOf.set(label, [gx, gy]);
    const isDrs = label === 'DRS';
    const isBrake = /^\d+$/.test(label) && Number(label) >= 50;
    ctx.fillStyle = isDrs ? '#f4f4f6' : isBrake ? '#f4f4f6' : '#15151e';
    ctx.fillRect(gx * px, gy * px, px, px);
    ctx.strokeStyle = isDrs ? '#1d8a4a' : '#e8002d';
    ctx.lineWidth = 8;
    ctx.strokeRect(gx * px + 6, gy * px + 6, px - 12, px - 12);
    ctx.fillStyle = isDrs ? '#1d8a4a' : isBrake ? '#15151e' : '#f4f4f6';
    ctx.font = `700 ${label.length > 2 ? 46 : 60}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, gx * px + px / 2, gy * px + px / 2 + 3);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const pos: number[] = [];
  const uv: number[] = [];
  const poles = new GeometryBuilder();
  const pole = col('#8a8a99');
  for (const b of L.boards as Board[]) {
    const i = t.indexAt(b.s);
    const sg = b.side === 'left' ? 1 : -1;
    const [x, y, z] = trackPoint(t, i, sg * b.offset, 0);
    const yaw = Math.atan2(t.ty[i]!, t.tx[i]!);
    const w = b.kind === 'drs' ? 2.2 : 1.3;
    const h = b.kind === 'drs' ? 1.1 : 1.3;
    const base = 1.0;
    // Face towards oncoming cars: the board's plane is the local lateral axis.
    const lx = Math.sin(yaw);
    const lz = Math.cos(yaw);
    const v = (u: number, hh: number): [number, number, number] => [x + lx * u, y + base + hh, z + lz * u];
    const [gx, gy] = cellOf.get(b.label)!;
    const u0 = gx / grid,
      u1 = (gx + 1) / grid,
      v1 = 1 - gy / grid,
      v0 = 1 - (gy + 1) / grid;
    const a = v(-w / 2, 0),
      bb = v(w / 2, 0),
      c = v(w / 2, h),
      d = v(-w / 2, h);
    pos.push(...a, ...bb, ...c, ...a, ...c, ...d);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    poles.box(x, y + base / 2, z, 0.08, base, 0.08, yaw, pole);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const boards = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  const poleMesh = new THREE.Mesh(poles.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  return [boards, poleMesh];
}

/** Marshal huts with LED flag panels (panel colour is per instance, for live flags later). */
function buildMarshals(t: Track, L: Layout, gb: GeometryBuilder) {
  const hut = col(L.style.concrete);
  const panelGeo = new THREE.PlaneGeometry(0.9, 0.6);
  const panels = new THREE.InstancedMesh(panelGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), L.marshalPosts.length);
  const idle = new THREE.Color('#0d2a14');
  L.marshalPosts.forEach((m: Prop, k) => {
    const i = t.indexAt(m.s);
    const sg = m.side === 'left' ? 1 : -1;
    const yaw = Math.atan2(t.ty[i]!, t.tx[i]!);
    const [x, y, z] = trackPoint(t, i, sg * (m.offset + 0.8), 0);
    gb.box(x, y + 1.25, z, 1.6, 2.5, 1.6, yaw, hut, col('#e8e8ee'));
    const [px, py, pz] = trackPoint(t, i - 1, sg * (m.offset + 0.8), 0);
    const mat = new THREE.Matrix4().makeRotationY(yaw - Math.PI / 2);
    mat.setPosition(px, py + 3, pz);
    panels.setMatrixAt(k, mat);
    panels.setColorAt(k, idle);
  });
  panels.instanceMatrix.needsUpdate = true;
  return panels;
}

/** Tall floodlight masts for night races, with glowing heads. */
function buildFloodlights(t: Track, L: Layout) {
  if (!L.floodlights.length) return [];
  const mast = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.4, 24, 6), new THREE.MeshLambertMaterial({ color: '#8a8a99' }), L.floodlights.length);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1.4, 0.5), new THREE.MeshBasicMaterial({ color: '#fff7e0' }), L.floodlights.length);
  L.floodlights.forEach((f, k) => {
    const i = t.indexAt(f.s);
    const sg = f.side === 'left' ? 1 : -1;
    const [x, y, z] = trackPoint(t, i, sg * f.offset, 0);
    const yaw = Math.atan2(t.ty[i]!, t.tx[i]!);
    mast.setMatrixAt(k, new THREE.Matrix4().makeTranslation(x, y + 12, z));
    const m = new THREE.Matrix4().makeRotationY(yaw);
    m.setPosition(x, y + 24.5, z);
    head.setMatrixAt(k, m);
  });
  mast.instanceMatrix.needsUpdate = true;
  head.instanceMatrix.needsUpdate = true;
  return [mast, head];
}

export function buildStructures(t: Track, L: Layout) {
  const gb = new GeometryBuilder();
  const ground = new GeometryBuilder();
  const stands = buildStands(t, L, gb);
  buildPits(t, L, gb, ground);
  const marshals = buildMarshals(t, L, gb);
  const lights = buildGantry(t, L);
  const solid = new THREE.Mesh(gb.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const groundMesh = new THREE.Mesh(
    ground.build(),
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
  );
  const objects: THREE.Object3D[] = [solid, groundMesh, stands.crowd, stands.flags, marshals, lights.group, ...buildFloodlights(t, L), ...(buildBoards(t, L) ?? [])];
  return { objects, lights, crowdTime: stands.time };
}
