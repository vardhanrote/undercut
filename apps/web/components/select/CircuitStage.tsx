'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { TrackData } from '@undercut/data';
import { token } from '@/lib/tokens';
import { PEAK, stageModel } from './stageModel';

const BASE = -0.35;
const DRAW_S = 1.8;

function TrackModel({ track, reduce }: { track: TrackData; reduce: boolean }) {
  const curve = useMemo(
    () => new THREE.CatmullRomCurve3(stageModel(track).points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal'),
    [track],
  );
  const colours = useMemo(() => ({ red: token('red'), glow: token('red-glow'), signal: token('signal') }), []);
  const segments = 900;

  const parts = useMemo(() => {
    const line = new THREE.TubeGeometry(curve, segments, 0.05, 6, true);
    const glow = new THREE.TubeGeometry(curve, segments, 0.18, 6, true);
    // Elevation curtain: a ribbon from the line down to the base, fading to nothing.
    const n = 400;
    const pos = new Float32Array((n + 1) * 2 * 3);
    const col = new Float32Array((n + 1) * 2 * 3);
    const red = new THREE.Color(token('red'));
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt((i % n) / n);
      pos.set([p.x, p.y, p.z, p.x, BASE, p.z], i * 6);
      const k = 0.18 + (p.y / PEAK) * 0.3;
      col.set([red.r * k, red.g * k, red.b * k, 0, 0, 0], i * 6);
    }
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const curtain = new THREE.BufferGeometry();
    curtain.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    curtain.setAttribute('color', new THREE.BufferAttribute(col, 3));
    curtain.setIndex(idx);
    const start = curve.getPointAt(0);
    const tangent = curve.getTangentAt(0);
    return { line, glow, curtain, start, angle: Math.atan2(tangent.x, tangent.z) };
  }, [curve]);

  useEffect(
    () => () => {
      parts.line.dispose();
      parts.glow.dispose();
      parts.curtain.dispose();
    },
    [parts],
  );

  const group = useRef<THREE.Group>(null!);
  const runner = useRef<THREE.Mesh>(null!);
  const clock = useRef(reduce ? DRAW_S : 0);
  const lapS = track.reference.lapTimeS / 8; // the marker laps at eight times real speed

  useFrame((_, dt) => {
    clock.current += dt;
    const t = clock.current;
    const k = Math.min(1, t / DRAW_S);
    const draw = 1 - Math.pow(1 - k, 3);
    const tri = (g: THREE.BufferGeometry, per: number) => g.setDrawRange(0, Math.floor(draw * (g.index!.count / per)) * per);
    tri(parts.line, 36);
    tri(parts.glow, 36);
    tri(parts.curtain, 6);
    if (!reduce) group.current.rotation.y += dt * 0.12;
    runner.current.visible = k >= 1;
    if (k >= 1) runner.current.position.copy(curve.getPointAt(((t - DRAW_S) / lapS) % 1));
  });

  return (
    <group ref={group} rotation={[0, -0.35, 0]}>
      <mesh geometry={parts.curtain}>
        <meshBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={parts.glow}>
        <meshBasicMaterial color={colours.red} transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh geometry={parts.line}>
        <meshBasicMaterial color={colours.glow} />
      </mesh>
      <mesh position={parts.start} rotation={[0, parts.angle, 0]}>
        <boxGeometry args={[0.5, 0.04, 0.06]} />
        <meshBasicMaterial color={colours.signal} />
      </mesh>
      <mesh ref={runner}>
        <sphereGeometry args={[0.11, 16, 12]} />
        <meshBasicMaterial color={colours.signal} />
      </mesh>
    </group>
  );
}

/** The selected circuit as a glowing 3D line with stretched elevation, turning slowly. */
export default function CircuitStage({ track, reduce }: { track: TrackData; reduce: boolean }) {
  const grid = useMemo(() => [token('graphite'), token('asphalt')] as const, []);
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 8.2, 12.8], fov: 38 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ camera }) => camera.lookAt(0, 0.2, 0)}
      aria-hidden
    >
      <gridHelper args={[16, 32, grid[0], grid[1]]} position={[0, BASE, 0]} />
      <TrackModel key={track.id} track={track} reduce={reduce} />
    </Canvas>
  );
}
