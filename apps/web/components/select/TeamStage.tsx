'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CarInstance } from '@undercut/car';
import type { Livery } from '@undercut/data';
import { useCarModel, useEnvMap } from '@/components/drive/Cars';
import { token } from '@/lib/tokens';

const hex = (c: THREE.Color) => `#${c.getHexString()}`;

/** The car on a slowly turning platform; its paint blends into the chosen team's livery. */
function Turntable({ livery, reduce }: { livery: Livery; reduce: boolean }) {
  const model = useCarModel();
  const envMap = useEnvMap(true);
  const spin = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const pulse = useRef(0);
  const drsUntil = useRef(0);
  const clock = useRef(0);
  const colours = useMemo(() => ({ asphalt: token('asphalt'), graphite: token('graphite'), red: token('red') }), []);

  const car = useMemo(
    () => (model ? new CarInstance(model, { livery, compound: 'soft', quality: 'medium', hero: true, envMap }) : null),
    // The livery is blended in per frame below, so a new team must not rebuild the car.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const current = useRef({ primary: new THREE.Color(livery.primary), secondary: new THREE.Color(livery.secondary), accent: new THREE.Color(livery.accent) });
  const target = useMemo(
    () => ({ primary: new THREE.Color(livery.primary), secondary: new THREE.Color(livery.secondary), accent: new THREE.Color(livery.accent) }),
    [livery],
  );
  useEffect(() => {
    pulse.current = 1;
    drsUntil.current = clock.current + 0.9;
  }, [target]);

  useFrame((_, dt) => {
    clock.current += dt;
    if (!reduce) spin.current.rotation.y += dt * 0.28;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 5);
    const c = current.current;
    c.primary.lerp(target.primary, k);
    c.secondary.lerp(target.secondary, k);
    c.accent.lerp(target.accent, k);
    if (car) {
      car.setLivery({ primary: hex(c.primary), secondary: hex(c.secondary), accent: hex(c.accent) });
      car.update(dt, { wheelAngle: Math.sin(clock.current * 0.7) * 0.18, speed: 0, brake: 0, drsOpen: clock.current < drsUntil.current });
    }
    pulse.current = Math.max(0, pulse.current - dt * 1.6);
    ring.current.opacity = 0.45 + pulse.current * 0.55;
  });

  return (
    <group>
      <group ref={spin} rotation={[0, reduce ? 0.7 : 0, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]}>
        <circleGeometry args={[3.1, 64]} />
        <meshStandardMaterial color={colours.asphalt} roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
        <ringGeometry args={[2.96, 3.1, 96]} />
        <meshBasicMaterial ref={ring} color={colours.red} transparent opacity={0.45} />
      </mesh>
      <gridHelper args={[24, 48, colours.graphite, colours.asphalt]} position={[0, -0.01, 0]} />
    </group>
  );
}

export default function TeamStage({ livery, reduce }: { livery: Livery; reduce: boolean }) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [6.6, 2.3, 6.9], fov: 30 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ camera }) => camera.lookAt(0, 0.1, 0)}
      aria-hidden
    >
      <hemisphereLight args={['#dfe6ff', '#15151e', 0.9]} />
      <directionalLight position={[4, 6, 3]} intensity={2.2} />
      <directionalLight position={[-5, 3, -4]} intensity={1.2} color="#ffd9df" />
      <Turntable livery={livery} reduce={reduce} />
    </Canvas>
  );
}
