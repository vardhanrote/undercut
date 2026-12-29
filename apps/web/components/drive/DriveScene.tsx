'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AutoDriver } from '@undercut/sim';
import { buildLayout, type Layout, type Quality } from '@undercut/trackside';
import { buildVenue } from '@undercut/trackside/three';
import type { DriveSession } from '@/lib/game/session';
import { GreyboxCar, type CarHandle } from './GreyboxCar';

/** sim (x, y, z-up) -> three (x, y-up, z). */
const toWorld = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

/** ?quality=low|medium|high overrides; otherwise low on 4-thread-or-less machines. */
function pickQuality(): Quality {
  const q = new URLSearchParams(window.location.search).get('quality');
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  return (navigator.hardwareConcurrency ?? 4) <= 4 ? 'low' : 'medium';
}

function Venue({ session, layout }: { session: DriveSession; layout: Layout }) {
  const venue = useMemo(() => buildVenue(session.track, layout), [session, layout]);
  useEffect(() => () => venue.dispose(), [venue]);
  useFrame(({ clock }) => {
    venue.update(clock.elapsedTime);
    venue.startLights.set(session.getSnapshot().lightsOn);
  });
  return <primitive object={venue.group} />;
}

/**
 * Dev only: lets automated checks drive and render while the tab is hidden (no rAF).
 * Each frame steps the session by exactly 1/60 s, then renders once at the end.
 */
function DevFrameHook({ session }: { session: DriveSession }) {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as {
      __undercutAdvance?: (frames: number) => void;
      __undercutAutopilot?: (on: boolean) => void;
    };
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
    };
  }, [advance, session]);
  return null;
}

function Simulation({ session }: { session: DriveSession }) {
  const car = useRef<CarHandle>(null);
  const spin = useRef(0);
  const camera = useThree((s) => s.camera);
  const camPos = useRef(new THREE.Vector3());
  const camLook = useRef(new THREE.Vector3());
  const first = useRef(true);

  useFrame((_, dt) => {
    session.update(dt);
    const p = session.pose();
    const world = toWorld(p.x, p.y, p.z);
    const handle = car.current;
    if (handle) {
      handle.group.position.copy(world);
      handle.group.rotation.y = p.heading;
      spin.current += (p.speed / 0.36) * dt;
      handle.setWheels(p.wheelAngle, spin.current);
    }
    // Chase camera: behind and above, looking a little ahead; eased so it breathes with the car.
    const fwd = new THREE.Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading));
    const back = 7.2 + Math.min(2, p.speed / 40);
    const targetPos = world.clone().addScaledVector(fwd, -back).add(new THREE.Vector3(0, 2.3, 0));
    const targetLook = world.clone().addScaledVector(fwd, 6).add(new THREE.Vector3(0, 0.9, 0));
    const cut = first.current || session.cameraCut;
    first.current = false;
    session.cameraCut = false;
    camPos.current.lerp(targetPos, cut ? 1 : 1 - Math.exp(-dt * 9));
    camLook.current.lerp(targetLook, cut ? 1 : 1 - Math.exp(-dt * 14));
    camera.position.copy(camPos.current);
    camera.lookAt(camLook.current);
    const cam = camera as THREE.PerspectiveCamera;
    const fov = 58 + Math.min(10, p.speed / 9); // widen with speed for a sense of pace
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 3));
      cam.updateProjectionMatrix();
    }
  });

  return <GreyboxCar ref={car} />;
}

export default function DriveScene({ session }: { session: DriveSession }) {
  const layout = useMemo(() => buildLayout(session.track, { quality: pickQuality() }), [session]);
  const S = layout.style;
  return (
    <Canvas
      dpr={layout.quality === 'low' ? 0.75 : [0.85, 1]}
      gl={{ antialias: layout.quality !== 'low', powerPreference: 'high-performance' }}
      camera={{ fov: 58, near: 0.5, far: 3500 }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <color attach="background" args={[S.sky]} />
      <fog attach="fog" args={[S.fog, S.fogNear, S.fogFar]} />
      <hemisphereLight args={[S.hemiSky, S.hemiGround, S.hemiIntensity]} />
      <directionalLight position={[300, 500, 200]} intensity={S.sunIntensity} color={S.sunColor} />
      <Venue session={session} layout={layout} />
      <Simulation session={session} />
      <DevFrameHook session={session} />
    </Canvas>
  );
}
