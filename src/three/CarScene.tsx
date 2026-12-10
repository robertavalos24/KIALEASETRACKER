import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { CarModel } from './CarModel';
import type { BodyStyle } from '../lib/lease';

export interface CarSceneProps {
  color: string;
  bodyStyle: BodyStyle;
  /** Fraction of the mileage allowance used (0..1+) */
  milesPct: number;
  /** Fraction of the lease term elapsed (0..1) */
  timePct: number;
  /** Ring colour for the miles arc */
  ringColor: string;
}

const RING_IN = 2.85;
const RING_OUT = 3.08;

/** A gauge drawn on the floor around the car: arc = miles used, marker = time elapsed. */
function FloorGauge({ milesPct, timePct, ringColor }: Pick<CarSceneProps, 'milesPct' | 'timePct' | 'ringColor'>) {
  const arcRef = useRef<THREE.Mesh>(null);
  const shown = useRef(0);
  const target = Math.min(Math.max(milesPct, 0), 1);
  const [len, setLen] = useState(0.0001);

  useFrame((_, dt) => {
    const next = THREE.MathUtils.damp(shown.current, target, 3, dt);
    if (Math.abs(next - shown.current) > 0.0005) {
      shown.current = next;
      setLen(Math.max(0.0001, next));
    }
  });

  // Start at 12 o'clock (towards the camera's back edge) and sweep clockwise when seen from above.
  const start = Math.PI / 2;
  const arcGeo = useMemo(
    () => new THREE.RingGeometry(RING_IN, RING_OUT, 160, 1, start - len * Math.PI * 2, len * Math.PI * 2),
    [len, start],
  );
  useEffect(() => () => arcGeo.dispose(), [arcGeo]);

  const t = Math.min(Math.max(timePct, 0), 1);
  const markerAngle = start - t * Math.PI * 2;
  const mr = (RING_IN + RING_OUT) / 2;

  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
      <mesh>
        <ringGeometry args={[RING_IN, RING_OUT, 160]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.07} />
      </mesh>
      <mesh ref={arcRef} geometry={arcGeo} position={[0, 0, 0.002]}>
        <meshBasicMaterial color={ringColor} toneMapped={false} transparent opacity={0.95} />
      </mesh>
      {/* tick marks every 10% */}
      {Array.from({ length: 10 }, (_, i) => {
        const a = start - (i / 10) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * (RING_OUT + 0.12), Math.sin(a) * (RING_OUT + 0.12), 0]} rotation={[0, 0, a]}>
            <planeGeometry args={[0.14, 0.025]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.25} />
          </mesh>
        );
      })}
      {/* time-elapsed marker */}
      <mesh position={[Math.cos(markerAngle) * mr, Math.sin(markerAngle) * mr, 0.01]} rotation={[0, 0, markerAngle]}>
        <planeGeometry args={[0.55, 0.07]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Spins slowly on its own; horizontal drags (mouse or finger) spin it with momentum. */
function Turntable({ children, spin, auto }: { children: React.ReactNode; spin: React.RefObject<{ vel: number; drag: number }>; auto: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const g = ref.current;
    const s = spin.current;
    if (!g || !s) return;
    g.rotation.y += s.drag;
    s.drag = 0;
    g.rotation.y += s.vel * dt + (auto ? dt * 0.18 : 0);
    s.vel = THREE.MathUtils.damp(s.vel, 0, 2.5, dt);
  });
  return <group ref={ref} rotation-y={-0.6}>{children}</group>;
}

function LookAt({ y }: { y: number }) {
  useFrame(({ camera }) => camera.lookAt(0, y, 0));
  return null;
}

export default function CarScene({ color, bodyStyle, milesPct, timePct, ringColor }: CarSceneProps) {
  const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const spin = useRef({ vel: 0, drag: 0 });
  const last = useRef<{ x: number; t: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    last.current = { x: e.clientX, t: performance.now() };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!last.current) return;
    const now = performance.now();
    const dx = e.clientX - last.current.x;
    const dtS = Math.max(0.001, (now - last.current.t) / 1000);
    const delta = dx * 0.008;
    spin.current.drag += delta;
    spin.current.vel = delta / dtS;
    last.current = { x: e.clientX, t: now };
  };
  const end = () => {
    last.current = null;
  };

  return (
    <div
      className="scene"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={end}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [7.4, 3.4, 7.4], fov: 30 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, alpha: true }}
      >
        <LookAt y={0.45} />
        <ambientLight intensity={0.25} />
        <directionalLight position={[5, 8, 4]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />
        {/* Studio lighting built locally — no HDR download, works offline */}
        <Environment resolution={256} frames={1}>
          <Lightformer intensity={3} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 4, 1]} />
          <Lightformer intensity={2} position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer intensity={2} position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer intensity={1.2} color="#7fb2ff" position={[0, 2, -6]} scale={[10, 2, 1]} />
          <Lightformer intensity={0.8} color="#ff9a7a" position={[0, 2, 6]} rotation-y={Math.PI} scale={[10, 2, 1]} />
        </Environment>

        <Turntable spin={spin} auto={!reduceMotion}>
          <CarModel color={color} bodyStyle={bodyStyle} speed={reduceMotion ? 0 : 1} />
        </Turntable>
        <FloorGauge milesPct={milesPct} timePct={timePct} ringColor={ringColor} />
        <ContactShadows position={[0, 0.001, 0]} opacity={0.65} scale={8} blur={2.2} far={2} resolution={512} />
      </Canvas>
    </div>
  );
}
