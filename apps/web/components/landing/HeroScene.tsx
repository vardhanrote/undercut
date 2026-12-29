'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HOUSE_RESERVE } from '@undercut/data';
import { RivalDriver, speedOf } from '@undercut/sim';
import { buildLayout, type Quality } from '@undercut/trackside';
import { Cars } from '@/components/drive/Cars';
import { Venue } from '@/components/drive/DriveScene';
import { toWorld } from '@/lib/game/camera';
import { DriveSession } from '@/lib/game/session';
import { token } from '@/lib/tokens';

export interface TickerRow {
  position: number;
  code: string;
  colour: string;
  speedKph: number;
  /** Interval to the car ahead in seconds; null for the leader. */
  interval: number | null;
}

/**
 * Seconds of racing simulated before the race is shown, so the field is strung out and at speed.
 * Run a slice per frame (WARM_UP_SLICE_S) so the page never stalls.
 */
const WARM_UP_S = 32;
const WARM_UP_SLICE_S = 2;
const SHOT_S = 6.5;
type Shot = 'trackside' | 'drone' | 'low' | 'heli';
const SHOTS: Shot[] = ['trackside', 'drone', 'low', 'heli'];

/** The landing page's background race: all eight cars driven by the AI, at night in Bahrain. */
function useHeroSession() {
  return useMemo(() => {
    const s = new DriveSession('bahrain');
    const ai = new RivalDriver(s.track, s.car.params, { pace: 0.7 });
    s.controlOverride = () => ai.control(s.car, s.race);
    s.startNow();
    return s;
  }, []);
}

const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const tmp = new THREE.Vector3();

/**
 * A small TV director: cuts every few seconds between a long-lens trackside camera, a drone
 * orbiting the leader, a low shot from the car behind, and a high helicopter view.
 */
function Director({ session }: { session: DriveSession }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const st = useRef({ shot: -1, t: SHOT_S, anchor: new THREE.Vector3(), focus: new THREE.Vector3(), orbit: 0, side: 1 });

  useFrame((_, dt) => {
    if (session.race.time < WARM_UP_S) {
      for (let i = 0; i < WARM_UP_SLICE_S * 60; i++) session.update(1 / 60);
      return;
    }
    session.update(dt);
    const d = st.current;
    const order = session.race.order();
    const lead = session.pose(order[0]!.id);
    const chaser = session.pose(order[1]!.id);
    toWorld(lead.x, lead.y, lead.z, tmp);
    d.t += dt;
    const cut = d.t >= SHOT_S;
    if (cut) {
      d.t = 0;
      d.shot = (d.shot + 1) % SHOTS.length;
      d.focus.copy(tmp);
      d.side = -d.side;
      if (SHOTS[d.shot] === 'trackside') {
        const s = (order[0]!.pos.s + 140) % session.track.length;
        const p = session.track.pointAt(s, d.side * (session.track.data.widthM / 2 + 10));
        toWorld(p.x, p.y, p.z + 4, d.anchor); // above the barrier, like a TV camera platform
      }
      d.orbit = lead.heading + Math.PI * 0.8;
    }
    d.focus.lerp(tmp, cut ? 1 : 1 - Math.exp(-dt * 6));
    fwd.set(Math.cos(lead.heading), 0, -Math.sin(lead.heading));
    right.set(Math.sin(lead.heading), 0, Math.cos(lead.heading));

    let fov = 40;
    switch (SHOTS[d.shot]) {
      case 'trackside':
        camera.position.copy(d.anchor);
        camera.lookAt(d.focus.x, d.focus.y + 0.6, d.focus.z);
        fov = 26;
        break;
      case 'drone': {
        d.orbit += dt * 0.22;
        camera.position.set(d.focus.x + Math.cos(d.orbit) * 10, d.focus.y + 3, d.focus.z - Math.sin(d.orbit) * 10);
        camera.lookAt(d.focus.x, d.focus.y + 0.6, d.focus.z);
        fov = 44;
        break;
      }
      case 'low': {
        const back = new THREE.Vector3(Math.cos(chaser.heading), 0, -Math.sin(chaser.heading));
        toWorld(chaser.x, chaser.y, chaser.z, camera.position);
        camera.position.addScaledVector(back, -5.5);
        camera.position.y += 0.75;
        camera.lookAt(d.focus.x, d.focus.y + 0.5, d.focus.z);
        fov = 48;
        break;
      }
      case 'heli':
        camera.position.copy(d.focus).addScaledVector(fwd, -34).addScaledVector(right, 22);
        camera.position.y += 42;
        camera.lookAt(d.focus);
        fov = 34;
        break;
    }
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

const TRAIL = 30;

/** Rain-light trails: a short glowing ribbon behind every car that fades with age. */
function Trails({ session }: { session: DriveSession }) {
  const n = session.race.cars.length;
  const { mesh, history } = useMemo(() => {
    const verts = n * TRAIL * 2;
    const pos = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const red = new THREE.Color(token('red-glow'));
    const idx: number[] = [];
    for (let c = 0; c < n; c++) {
      for (let i = 0; i < TRAIL; i++) {
        const k = Math.pow(1 - i / (TRAIL - 1), 1.6);
        const v = (c * TRAIL + i) * 2;
        col.set([red.r * k, red.g * k, red.b * k, red.r * k, red.g * k, red.b * k], v * 3);
        if (i < TRAIL - 1) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    return { mesh: m, history: Array.from({ length: n }, () => [] as THREE.Vector3[]) };
  }, [n]);

  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    },
    [mesh],
  );

  useFrame(() => {
    // Wait for the warm-up: its big jumps between frames would draw streaks across the track.
    if (session.race.time < WARM_UP_S) return;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (const car of session.race.cars) {
      const p = session.pose(car.id);
      const h = history[car.id]!;
      // Reuse the oldest point once the trail is full: no allocation per frame.
      const light = toWorld(p.x, p.y, p.z + 0.56, h.length >= TRAIL ? h.pop()! : new THREE.Vector3());
      light.x -= Math.cos(p.heading) * 2.45;
      light.z += Math.sin(p.heading) * 2.45;
      h.unshift(light);
      for (let i = 0; i < TRAIL; i++) {
        const q = h[Math.min(i, h.length - 1)]!;
        const v = (car.id * TRAIL + i) * 2;
        pos.setXYZ(v, q.x, q.y + 0.07, q.z);
        pos.setXYZ(v + 1, q.x, q.y - 0.07, q.z);
      }
    }
    pos.needsUpdate = true;
  });

  return <primitive object={mesh} />;
}

/** Publishes the live running order a few times a second for the ticker overlay. */
function Ticker({ session, onTicker }: { session: DriveSession; onTicker: (rows: TickerRow[]) => void }) {
  const clock = useRef(0);
  useFrame((_, dt) => {
    if (session.race.time < WARM_UP_S) return; // still warming up: keep the overlay hidden
    clock.current += dt;
    if (clock.current < 0.25) return;
    clock.current = 0;
    onTicker(
      session.race.order().map((c) => {
        const team = session.teams[c.id]!;
        return {
          position: c.position,
          code: team.driver.code === 'YOU' ? HOUSE_RESERVE.code : team.driver.code,
          colour: team.livery.primary,
          speedKph: speedOf(c.state) * 3.6,
          interval: c.interval === null ? null : Math.max(0, c.interval),
        };
      }),
    );
  });
  return null;
}

export default function HeroScene({
  quality,
  paused,
  onTicker,
}: {
  quality: Quality;
  paused: boolean;
  onTicker: (rows: TickerRow[]) => void;
}) {
  const session = useHeroSession();
  const layout = useMemo(() => buildLayout(session.track, { quality, time: 'night' }), [session, quality]);
  const S = layout.style;
  return (
    <Canvas
      frameloop={paused ? 'never' : 'always'}
      dpr={quality === 'low' ? 0.75 : [0.85, 1]}
      gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
      camera={{ fov: 40, near: 0.5, far: 3500 }}
      style={{ position: 'absolute', inset: 0 }}
      aria-hidden
    >
      <color attach="background" args={[S.skyHorizon]} />
      <fog attach="fog" args={[S.fog, S.fogNear, S.fogFar]} />
      <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemiIntensity]} />
      <Venue session={session} layout={layout} />
      <Director session={session} />
      <Cars session={session} quality={layout.quality} />
      <Trails session={session} />
      <Ticker session={session} onTicker={onTicker} />
    </Canvas>
  );
}
