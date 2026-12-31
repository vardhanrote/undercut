'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CarInstance } from '@undercut/car';
import { TEAMS } from '@undercut/data';
import type { Setup } from '@undercut/sim';
import { useCarModel, useEnvMap } from '@/components/drive/Cars';
import { token } from '@/lib/tokens';

/**
 * The car on the garage turntable under studio lights. It wears the setup on screen: the
 * candidate while it is out on test, the best setup otherwise. A test run spins the wheels
 * and pulses the platform ring.
 */
function Turntable({ setup, testing, reduce }: { setup: Setup; testing: boolean; reduce: boolean }) {
  const model = useCarModel();
  const envMap = useEnvMap(true);
  const spin = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const clock = useRef(0);
  const colours = useMemo(() => ({ asphalt: token('asphalt'), graphite: token('graphite'), red: token('red') }), []);
  const car = useMemo(
    () => (model ? new CarInstance(model, { livery: TEAMS[0]!.livery, compound: 'medium', quality: 'medium', hero: true, envMap }) : null),
    [model, envMap],
  );
  useEffect(() => {
    if (!car) return;
    const g = spin.current;
    g.add(car.group);
    return () => {
      g.remove(car.group);
      car.dispose();
    };
  }, [car]);
  useEffect(() => {
    car?.setSetup(setup);
  }, [car, setup]);

  useFrame((_, dt) => {
    clock.current += dt;
    if (!reduce) spin.current.rotation.y += dt * (testing ? 0.12 : 0.22);
    car?.update(dt, { wheelAngle: 0, speed: testing && !reduce ? 18 : 0, brake: 0, drsOpen: false });
    ring.current.opacity = testing ? 0.5 + 0.4 * Math.sin(clock.current * 5) ** 2 : 0.35;
  });

  return (
    <group>
      <group ref={spin} rotation={[0, reduce ? 0.9 : 0.5, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]}>
        <circleGeometry args={[3.1, 64]} />
        <meshStandardMaterial color={colours.asphalt} roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
        <ringGeometry args={[2.96, 3.1, 96]} />
        <meshBasicMaterial ref={ring} color={colours.red} transparent opacity={0.35} />
      </mesh>
      <gridHelper args={[24, 48, colours.graphite, colours.asphalt]} position={[0, -0.01, 0]} />
    </group>
  );
}

export default function GarageStage({ setup, testing, reduce }: { setup: Setup; testing: boolean; reduce: boolean }) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [7.4, 2.1, 6.6], fov: 30 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ camera }) => camera.lookAt(0, 0.25, 0)}
      aria-hidden
    >
      <hemisphereLight args={['#eef2ff', '#1a1a22', 1.0]} />
      <spotLight position={[0, 7, 0]} angle={0.6} penumbra={0.6} intensity={60} />
      <directionalLight position={[4, 5, 3]} intensity={1.6} />
      <directionalLight position={[-5, 3, -4]} intensity={1.0} color="#ffd9df" />
      <Turntable setup={setup} testing={testing} reduce={reduce} />
    </Canvas>
  );
}
