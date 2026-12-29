'use client';

import { forwardRef, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';

export interface CarHandle {
  group: THREE.Group;
  setWheels(steer: number, spin: number): void;
}

const CARBON = '#15151e';
const TYRE = '#1a1a1f';

/**
 * Grey-box single-seater: proportions of a modern open-wheel car (halo, wings, sidepods,
 * exposed wheels) built from primitives. Placeholder until the Blender model (week 3).
 * Local frame: +X forward, +Y up, +Z to the right. About 5.6 m long.
 */
export const GreyboxCar = forwardRef<CarHandle, { body: string; accent: string }>(function GreyboxCar({ body: BODY, accent: ACCENT }, ref) {
  const group = useRef<THREE.Group>(null!);
  const frontWheels = useRef<THREE.Group[]>([]);
  const wheels = useRef<THREE.Mesh[]>([]);

  useImperativeHandle(ref, () => ({
    get group() {
      return group.current;
    },
    setWheels(steer: number, spin: number) {
      frontWheels.current.forEach((w) => w && (w.rotation.y = steer));
      wheels.current.forEach((w) => w && (w.rotation.y = -spin)); // local Y is the axle after the X tilt
    },
  }));

  const wheel = (x: number, z: number, front: boolean, key: string) => (
    <group
      key={key}
      position={[x, 0.36, z]}
      ref={(g) => {
        if (g && front) frontWheels.current[z > 0 ? 0 : 1] = g;
      }}
    >
      <mesh
        rotation={[Math.PI / 2, 0, 0]}
        ref={(m) => {
          if (m) wheels.current[wheels.current.length] = m;
        }}
      >
        <cylinderGeometry args={[0.36, 0.36, front ? 0.36 : 0.42, 14]} />
        <meshLambertMaterial color={TYRE} />
      </mesh>
    </group>
  );

  return (
    <group ref={group}>
      {/* Nose and survival cell */}
      <mesh position={[1.4, 0.42, 0]}>
        <boxGeometry args={[2.6, 0.22, 0.34]} />
        <meshLambertMaterial color={BODY} />
      </mesh>
      <mesh position={[-0.2, 0.5, 0]}>
        <boxGeometry args={[1.6, 0.42, 0.75]} />
        <meshLambertMaterial color={BODY} />
      </mesh>
      {/* Sidepods */}
      <mesh position={[-0.4, 0.38, 0]}>
        <boxGeometry args={[1.5, 0.34, 1.45]} />
        <meshLambertMaterial color={BODY} />
      </mesh>
      {/* Engine cover and fin */}
      <mesh position={[-1.4, 0.55, 0]}>
        <boxGeometry args={[1.5, 0.38, 0.5]} />
        <meshLambertMaterial color={BODY} />
      </mesh>
      <mesh position={[-1.6, 0.85, 0]}>
        <boxGeometry args={[1.2, 0.3, 0.03]} />
        <meshLambertMaterial color={ACCENT} />
      </mesh>
      {/* Halo */}
      <mesh position={[0.2, 0.85, 0]} rotation={[0, 0, -0.25]}>
        <torusGeometry args={[0.34, 0.035, 6, 16, Math.PI]} />
        <meshLambertMaterial color={CARBON} />
      </mesh>
      {/* Floor */}
      <mesh position={[-0.3, 0.12, 0]}>
        <boxGeometry args={[3.4, 0.04, 1.6]} />
        <meshLambertMaterial color={CARBON} />
      </mesh>
      {/* Front wing */}
      <mesh position={[2.55, 0.14, 0]}>
        <boxGeometry args={[0.5, 0.05, 1.9]} />
        <meshLambertMaterial color={CARBON} />
      </mesh>
      <mesh position={[2.5, 0.24, 0]} rotation={[0, 0, 0.2]}>
        <boxGeometry args={[0.3, 0.03, 1.9]} />
        <meshLambertMaterial color={BODY} />
      </mesh>
      {/* Rear wing and endplates */}
      <mesh position={[-2.45, 0.95, 0]}>
        <boxGeometry args={[0.45, 0.05, 1.05]} />
        <meshLambertMaterial color={CARBON} />
      </mesh>
      {[-0.53, 0.53].map((z) => (
        <mesh key={z} position={[-2.4, 0.78, z]}>
          <boxGeometry args={[0.6, 0.45, 0.03]} />
          <meshLambertMaterial color={BODY} />
        </mesh>
      ))}
      {wheel(1.75, 0.8, true, 'fl')}
      {wheel(1.75, -0.8, true, 'fr')}
      {wheel(-1.85, 0.8, false, 'rl')}
      {wheel(-1.85, -0.8, false, 'rr')}
    </group>
  );
});
