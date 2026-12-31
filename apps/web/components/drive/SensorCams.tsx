'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { toWorld } from '@/lib/game/camera';
import type { DriveSession } from '@/lib/game/session';
import type { Pose } from '@/lib/game/session';
import { FRAME, FRONT_RIG, REAR_RIG, VIEW_H, VIEW_W, type SensorRig } from '@/lib/vision/sensors';

const world = new THREE.Vector3();
const fwd = new THREE.Vector3();
const look = new THREE.Vector3();

function aim(cam: THREE.PerspectiveCamera, rig: SensorRig, p: Pose) {
  toWorld(p.x, p.y, p.z, world);
  fwd.set(Math.cos(p.heading), 0, -Math.sin(p.heading));
  cam.position.copy(world).addScaledVector(fwd, rig.eye[0]);
  cam.position.y += rig.eye[1];
  look.copy(world).addScaledVector(fwd, rig.look[0]);
  look.y += rig.look[1];
  cam.lookAt(look);
}

/**
 * The car's two sensor cameras (front and rear-facing). When perception asks for a frame, both
 * are rendered small (320 x 160 each, stacked) into an offscreen target, read back and handed
 * to the vision worker. Nothing is drawn on screen. Costs two low-resolution renders about
 * 6 times a second, only while the vision overlay is on.
 */
export function SensorCams({ session }: { session: DriveSession }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  // Float target: three.js leaves render targets linear and un-tone-mapped; the worker applies
  // the same ACES + sRGB as the training frames. 8-bit fallback if float buffers are missing.
  const float = useMemo(() => gl.extensions.has('EXT_color_buffer_float'), [gl]);
  const rt = useMemo(
    () => new THREE.WebGLRenderTarget(FRAME, FRAME, { type: float ? THREE.FloatType : THREE.UnsignedByteType, depthBuffer: true }),
    [float],
  );
  useEffect(() => () => rt.dispose(), [rt]);
  const cams = useMemo(() => {
    const make = (rig: SensorRig) => new THREE.PerspectiveCamera(rig.fov, VIEW_W / VIEW_H, 0.05, 1500);
    return { front: make(FRONT_RIG), rear: make(REAR_RIG) };
  }, []);

  useFrame(() => {
    const p = session.perception;
    if (!p || session.phase === 'ready') return;
    const t = session.race.time;
    if (!p.wantsFrame(t)) return;
    const pose = session.pose(0);
    aim(cams.front, FRONT_RIG, pose);
    aim(cams.rear, REAR_RIG, pose);

    const prev = gl.getRenderTarget();
    rt.scissorTest = true;
    // GL rows run bottom-up: the front view goes in the upper half so it is on top once flipped.
    for (const [cam, y] of [
      [cams.front, VIEW_H],
      [cams.rear, 0],
    ] as const) {
      rt.viewport.set(0, y, VIEW_W, VIEW_H);
      rt.scissor.set(0, y, VIEW_W, VIEW_H);
      gl.setRenderTarget(rt);
      gl.clear();
      gl.render(scene, cam);
    }
    gl.setRenderTarget(prev);

    let linear: Float32Array;
    if (float) {
      linear = new Float32Array(FRAME * FRAME * 4);
      gl.readRenderTargetPixels(rt, 0, 0, FRAME, FRAME, linear);
    } else {
      const bytes = new Uint8Array(FRAME * FRAME * 4);
      gl.readRenderTargetPixels(rt, 0, 0, FRAME, FRAME, bytes);
      linear = Float32Array.from(bytes, (v) => v / 255);
    }
    p.submit(linear, { time: t, speed: pose.speed, lapS: session.track.data.reference.lapTimeS });
  });

  return null;
}
