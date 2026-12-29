'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AutoDriver } from '@undercut/sim';
import type { DriveSession } from '@/lib/game/session';
import { buildVenue, toWorld } from '@/lib/game/track-mesh';
import { GreyboxCar, type CarHandle } from './GreyboxCar';

const DAY = {
  sky: '#9fb7c9',
  fog: '#b9c6cf',
  ground: '#3d5a2c',
  venue: { asphalt: '#3b3b42', asphaltRubber: '#2e2e34', line: '#f4f4f6', kerbRed: '#e8002d', kerbWhite: '#f4f4f6', verge: '#4b6b35' },
};
const NIGHT = {
  // Floodlit night race: dark sky, but the circuit itself is lit almost like day.
  sky: '#070912',
  fog: '#0c0f1c',
  ground: '#1b2418',
  venue: { asphalt: '#45454e', asphaltRubber: '#393940', line: '#f4f4f6', kerbRed: '#e8002d', kerbWhite: '#f0f0f4', verge: '#2c3d24' },
};

function Venue({ session }: { session: DriveSession }) {
  const night = session.track.data.timeOfDay === 'night';
  const pal = night ? NIGHT : DAY;
  const venue = useMemo(() => buildVenue(session.track, pal.venue), [session, pal]);
  const minZ = useMemo(() => Math.min(...session.track.z), [session]);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, minZ - 0.4, 0]}>
        <planeGeometry args={[9000, 9000]} />
        <meshLambertMaterial color={pal.ground} />
      </mesh>
      {venue.verges.map((g, i) => (
        <mesh key={`v${i}`} geometry={g}>
          <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh geometry={venue.surface}>
        <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
      </mesh>
      {[...venue.lines, ...venue.kerbs, venue.start].map((g, i) => (
        <mesh key={`l${i}`} geometry={g}>
          <meshLambertMaterial vertexColors side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} />
        </mesh>
      ))}
    </group>
  );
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
  const night = session.track.data.timeOfDay === 'night';
  const pal = night ? NIGHT : DAY;
  return (
    <Canvas
      dpr={[0.75, 1]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ fov: 58, near: 0.3, far: 3000 }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <color attach="background" args={[pal.sky]} />
      <fog attach="fog" args={[pal.fog, 250, night ? 1100 : 1800]} />
      <hemisphereLight args={[night ? '#c8d0ff' : '#dfe9f3', pal.ground, night ? 1.5 : 1.4]} />
      <directionalLight position={[300, 500, 200]} intensity={night ? 1.4 : 1.8} color={night ? '#eef2ff' : '#fff6e5'} />
      <Venue session={session} />
      <Simulation session={session} />
      <DevFrameHook session={session} />
    </Canvas>
  );
}
