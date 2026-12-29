import * as THREE from 'three';
import type { Track } from '@undercut/sim';
import { BRANDS } from '../brands';
import { BARRIER, type Layout } from '../layout';
import { GeometryBuilder, col, strip, trackPoint } from './geom';

/** Brand artwork drawn once into an atlas: one row per brand, 8:1 like a 12 m x 1.5 m hoarding. */
function brandAtlas() {
  const w = 1024;
  const rowH = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = rowH * BRANDS.length;
  const ctx = canvas.getContext('2d')!;
  BRANDS.forEach((b, k) => {
    const y = k * rowH;
    ctx.fillStyle = b.bg;
    ctx.fillRect(0, y, w, rowH);
    // A speed-cut accent slash, the house motif.
    ctx.fillStyle = b.accent;
    ctx.beginPath();
    ctx.moveTo(40, y + rowH);
    ctx.lineTo(70, y);
    ctx.lineTo(100, y);
    ctx.lineTo(70, y + rowH);
    ctx.fill();
    ctx.fillStyle = b.fg;
    ctx.textBaseline = 'middle';
    ctx.font = '900 italic 78px "Titillium Web", "Arial Black", sans-serif';
    ctx.fillText(b.name, 130, y + rowH / 2 + 2);
    const nameW = ctx.measureText(b.name).width;
    ctx.font = '600 38px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.globalAlpha = 0.8;
    ctx.fillText(b.tagline, 160 + nameW, y + rowH / 2 + 4);
    ctx.globalAlpha = 1;
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Advertising hoardings: in front of armco, or up on the catch fence above tyre walls. */
export function buildAdBoards(t: Track, L: Layout): THREE.Object3D[] {
  if (typeof document === 'undefined' || !L.adBoards.length) return [];
  const pos: number[] = [];
  const uv: number[] = [];
  const rows = BRANDS.length;
  for (const a of L.adBoards) {
    const S = a.side === 'left' ? L.left : L.right;
    const sg = a.side === 'left' ? 1 : -1;
    const onFence = S.barrierKind[a.from] === BARRIER.tyres;
    const h0 = onFence ? 1.2 : 0.12;
    const h1 = h0 + 1.5;
    const d = (i: number) => sg * (S.barrier[i]! + (onFence ? 0.55 : -0.2));
    const v0 = 1 - (a.brand + 1) / rows;
    const v1 = 1 - a.brand / rows;
    const len = (a.to - a.from + t.n) % t.n;
    for (let k = 0; k < len; k++) {
      const i = t.wrap(a.from + k);
      const j = t.wrap(i + 1);
      // Text reads left to right from the track: forward on the left side, backward on the right.
      const u = (x: number) => (a.side === 'left' ? x / len : 1 - x / len);
      const p00 = trackPoint(t, i, d(i), h0);
      const p01 = trackPoint(t, i, d(i), h1);
      const p10 = trackPoint(t, j, d(j), h0);
      const p11 = trackPoint(t, j, d(j), h1);
      pos.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
      const ua = u(k);
      const ub = u(k + 1);
      uv.push(ua, v0, ub, v0, ub, v1, ua, v0, ub, v1, ua, v1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mat = L.style.night
    ? new THREE.MeshBasicMaterial({ map: brandAtlas(), side: THREE.DoubleSide }) // backlit LED boards at night
    : new THREE.MeshLambertMaterial({ map: brandAtlas(), side: THREE.DoubleSide });
  return [new THREE.Mesh(g, mat)];
}

/** Yellow sausage kerbs: raised, rounded, instanced. */
export function buildSausages(t: Track, L: Layout): THREE.Object3D[] {
  if (!L.sausages.length) return [];
  const geo = new THREE.CylinderGeometry(0.28, 0.28, 3.2, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#f2c200' }), L.sausages.length);
  L.sausages.forEach((p, k) => {
    const i = t.indexAt(p.s);
    const sg = p.side === 'left' ? 1 : -1;
    const [x, y, z] = trackPoint(t, i, sg * p.offset, 0);
    const m = new THREE.Matrix4().makeRotationY(Math.atan2(t.ty[i]!, t.tx[i]!));
    m.setPosition(x, y, z);
    mesh.setMatrixAt(k, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return [mesh];
}

/** Rubber laid down under braking: two dark, broken streaks per zone (one per wheel track). */
export function buildSkids(t: Track, L: Layout): THREE.Object3D[] {
  if (!L.skids.length) return [];
  const gb = new GeometryBuilder();
  const dark = col(L.style.skid);
  const mid = col(L.style.skid).lerp(col(L.style.asphalt), 0.5);
  for (const z of L.skids) {
    const from = t.indexAt(z.s);
    const to = t.indexAt(z.s + z.length);
    for (const wheel of [-0.8, 0.8]) {
      const o = z.offset + wheel;
      strip(gb, t, {
        a: () => o - 0.17,
        b: () => o + 0.17,
        ha: () => 0.005,
        from,
        to,
        // Heavier towards the corner, broken where the tyre unloads.
        color: (i) => {
          const k = (i - from + t.n) % t.n;
          const r = Math.sin(i * 12.9898 + wheel * 7) * 43758.5453;
          const n = r - Math.floor(r);
          if (n < 0.25) return null;
          return k > (to - from + t.n) % t.n / 2 ? dark : mid;
        },
      });
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  return [new THREE.Mesh(gb.build(), mat)];
}
