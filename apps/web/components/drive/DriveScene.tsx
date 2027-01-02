'use client';

import { timed } from '@/lib/perf/spans';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AutoDriver } from '@undercut/sim';
import { buildLayout, type Layout, type Quality, type TimeOfDay } from '@undercut/trackside';
import { buildVenue } from '@undercut/trackside/three';
import { CameraRig } from '@/lib/game/camera';
import { DirectorCamera } from '@/lib/replay/camera';
import type { DriveSession } from '@/lib/game/session';
import { Cars } from './Cars';
import { SensorCams } from './SensorCams';
import { PerfMeter } from './PerfMeter';

export function Venue({ session, layout }: { session: DriveSession; layout: Layout }) {
  const venue = useMemo(() => buildVenue(session.track, layout), [session, layout]);
  useEffect(() => () => venue.dispose(), [venue]);
  useFrame(({ clock, camera }) => {
    venue.update(clock.elapsedTime, camera);
    venue.startLights.set(session.getSnapshot().lightsOn);
  });
  // Sunlight comes from where the sky draws the sun.
  const sun = venue.sunDir.clone().multiplyScalar(800);
  return (
    <>
      <primitive object={venue.group} />
      <directionalLight position={[sun.x, sun.y, sun.z]} intensity={layout.style.sunIntensity} color={layout.style.sunColor} />
    </>
  );
}

/**
 * Dev only: lets automated checks drive and render while the tab is hidden (no rAF).
 * Each frame steps the session by exactly 1/60 s, then renders once at the end.
 */
function DevFrameHook({ session }: { session: DriveSession }) {
  const advance = useThree((s) => s.advance);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const setDpr = useThree((s) => s.setDpr);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as {
      __undercutAdvance?: (frames: number) => void;
      __undercutAutopilot?: (on: boolean) => void;
      __undercutSession?: DriveSession;
      __undercutThree?: { scene: THREE.Scene; gl: THREE.WebGLRenderer; setDpr: (dpr: number) => void };
    };
    w.__undercutSession = session;
    w.__undercutThree = { scene, gl, setDpr };
    w.__undercutAutopilot = (on) => {
      const ai = new AutoDriver(session.track, session.car.params);
      session.controlOverride = on ? () => ai.control(session.car) : null;
    };
    w.__undercutAdvance = (frames) => {
      for (let i = 0; i < frames; i++) session.update(1 / 60);
      session.cameraCut = true;
      advance(performance.now(), true);
    };
    return () => {
      delete w.__undercutAdvance;
      delete w.__undercutAutopilot;
      delete w.__undercutSession;
      delete w.__undercutThree;
    };
  }, [advance, session, scene, gl, setDpr]);
  return null;
}

/** Steps the session every frame and drives the camera. Must mount before <Cars>. */
function Simulation({ session }: { session: DriveSession }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const rig = useMemo(() => new CameraRig(), []);
  const director = useMemo(() => new DirectorCamera(session.track), [session]);
  const first = useRef(true);
  const wasGrid = useRef(false);

  useFrame((_, dt) => {
    timed('sim', () => session.update(dt));
    const replay = session.replay;
    if (replay) {
      const shot = replay.shot;
      if (shot) director.update(camera, shot, session.pose(shot.car), dt, replay.cut);
      replay.cut = false;
      first.current = true; // cut back cleanly when the replay ends
      return;
    }
    const grid = session.phase === 'ready';
    // Cut (don't ease) whenever the shot changes between the grid camera and the driver's.
    const cut = first.current || session.cameraCut || grid !== wasGrid.current;
    first.current = false;
    wasGrid.current = grid;
    session.cameraCut = false;
    if (grid) rig.updateGrid(camera, session.race.order().map((c) => session.pose(c.id)), dt, cut);
    else rig.update(camera, session.cameraMode, session.pose(0), dt, cut);
  });

  return null;
}

export default function DriveScene({
  session,
  quality,
  time,
  frameloop = 'always',
  onCreated,
}: {
  session: DriveSession;
  quality: Quality;
  time: TimeOfDay;
  /** 'never': the caller steps frames with advance(seconds) (the cinematic renderer). */
  frameloop?: 'always' | 'never';
  onCreated?: (state: { gl: THREE.WebGLRenderer; scene: THREE.Scene; advance: (timestamp: number, runGlobalEffects?: boolean) => void }) => void;
}) {
  const layout = useMemo(() => buildLayout(session.track, { quality, time }), [session, quality, time]);
  const S = layout.style;
  return (
    <Canvas
      // The cinematic renderer supersamples (1.5x, scaled down when composited).
      dpr={frameloop === 'never' ? 1.5 : layout.quality === 'low' ? 0.75 : [0.85, 1]}
      gl={{ antialias: layout.quality !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: frameloop === 'never' }}
      frameloop={frameloop}
      onCreated={onCreated}
      camera={{ fov: 58, near: 0.5, far: 3500 }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <color attach="background" args={[S.skyHorizon]} />
      <fog attach="fog" args={[S.fog, S.fogNear, S.fogFar]} />
      <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemiIntensity]} />
      <Venue session={session} layout={layout} />
      <Simulation session={session} />
      <Cars session={session} quality={layout.quality} />
      <SensorCams session={session} />
      <DevFrameHook session={session} />
      <PerfMeter />
    </Canvas>
  );
}
