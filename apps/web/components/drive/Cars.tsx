'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarInstance, Sparks, loadCarModel, type CarModel } from '@undercut/car';
import type { Quality } from '@undercut/trackside';
import type { DriveSession } from '@/lib/game/session';
import { GreyboxCar, type CarHandle } from './GreyboxCar';

const MODEL_URL = '/cars/car.glb';

/** sim (x, y, z-up) -> three (x, y-up, z). */
const toWorld = (x: number, y: number, z: number, out = new THREE.Vector3()) => out.set(x, z, -y);

/** Loads the car model once per page; every scene shares it. */
let modelPromise: Promise<CarModel> | null = null;
export function useCarModel() {
  const [model, setModel] = useState<CarModel | null>(null);
  useEffect(() => {
    let alive = true;
    modelPromise ??= loadCarModel(MODEL_URL);
    modelPromise.then((m) => alive && setModel(m)).catch((e) => console.error('car model failed to load', e));
    return () => {
      alive = false;
    };
  }, []);
  return model;
}

/** A soft studio reflection for car paint on Medium and High. Built once per canvas. */
export function useEnvMap(enabled: boolean) {
  const gl = useThree((s) => s.gl);
  const env = useMemo(() => {
    if (!enabled) return null;
    const pmrem = new THREE.PMREMGenerator(gl);
    const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return tex;
  }, [gl, enabled]);
  useEffect(() => () => env?.dispose(), [env]);
  return env;
}

const tmp = new THREE.Vector3();
const fwd = new THREE.Vector3();
const plank = new THREE.Vector3();

/** Every car on track: the Blender model in team liveries, or grey boxes while it loads. */
export function Cars({ session, quality }: { session: DriveSession; quality: Quality }) {
  const model = useCarModel();
  const envMap = useEnvMap(quality !== 'low');
  const group = useRef<THREE.Group>(null!);
  const boxes = useRef<(CarHandle | null)[]>([]);
  const spin = useRef<number[]>(session.race.cars.map(() => 0));
  const compounds = useRef<string[]>([]);

  const instances = useMemo(() => {
    if (!model) return null;
    return session.teams.map(
      (t, i) =>
        new CarInstance(model, {
          livery: t.livery,
          compound: session.race.cars[i]!.tyres.compound,
          quality,
          hero: i === 0,
          envMap,
        }),
    );
  }, [model, session, quality, envMap]);

  const sparks = useMemo(() => (quality === 'low' ? null : new Sparks(quality === 'high' ? 500 : 250)), [quality]);

  useEffect(() => {
    const g = group.current;
    instances?.forEach((c) => g.add(c.group));
    if (sparks) g.add(sparks.points);
    return () => {
      instances?.forEach((c) => {
        g.remove(c.group);
        c.dispose();
      });
      if (sparks) {
        g.remove(sparks.points);
        sparks.dispose();
      }
    };
  }, [instances, sparks]);

  useFrame((_, dt) => {
    for (const c of session.race.cars) {
      const q = session.pose(c.id);
      toWorld(q.x, q.y, q.z, tmp);
      const inst = instances?.[c.id];
      if (inst) {
        inst.group.position.copy(tmp);
        inst.group.rotation.y = q.heading;
        inst.update(dt, q);
        if (compounds.current[c.id] !== c.tyres.compound) {
          compounds.current[c.id] = c.tyres.compound;
          inst.setCompound(c.tyres.compound);
        }
        // Sparks from the plank: flat out at high speed, and when braking hard from it.
        if (sparks && q.speed > 70) {
          const chance = (q.speed - 70) * 0.012 + (q.brake > 0.6 ? 0.25 : 0);
          if (Math.random() < chance * dt * 6) {
            fwd.set(Math.cos(q.heading), 0, -Math.sin(q.heading));
            plank.copy(tmp).addScaledVector(fwd, -1.6);
            sparks.emit(plank, fwd.multiplyScalar(q.speed), 3 + Math.floor(Math.random() * 5));
          }
        }
      } else {
        const box = boxes.current[c.id];
        if (!box) continue;
        box.group.position.copy(tmp);
        box.group.rotation.y = q.heading;
        spin.current[c.id]! += (q.speed / 0.36) * dt;
        box.setWheels(q.wheelAngle, spin.current[c.id]!);
      }
    }
    sparks?.update(dt);
  });

  return (
    <group ref={group}>
      {!instances &&
        session.teams.map((t, i) => (
          <GreyboxCar
            key={t.id}
            body={t.livery.primary}
            accent={t.livery.secondary}
            ref={(h) => {
              boxes.current[i] = h;
            }}
          />
        ))}
    </group>
  );
}
