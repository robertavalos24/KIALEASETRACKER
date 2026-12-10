import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BodyStyle } from '../lib/lease';

// A stylised, procedurally built car (no external model files), so it loads
// instantly and works offline. Units are roughly metres; the car faces +X.

type Pt = [number, number];

interface Profile {
  length: number;
  width: number;
  wheelBase: number; // distance between axles
  wheelR: number;
  rideY: number; // body bottom
  body: Pt[]; // lower body outline, front→rear across the top
  cabin: Pt[]; // greenhouse outline
  roofRails: boolean;
}

const PROFILES: Record<BodyStyle, Profile> = {
  suv: {
    length: 4.6,
    width: 1.9,
    wheelBase: 2.75,
    wheelR: 0.38,
    rideY: 0.3,
    body: [
      [2.28, 0.4],
      [2.34, 0.6],
      [2.22, 0.8],
      [1.55, 0.94],
      [0.95, 1.0],
      [-1.9, 1.06],
      [-2.28, 1.0],
      [-2.32, 0.5],
    ],
    cabin: [
      [0.95, 0.98],
      [0.15, 1.56],
      [-1.65, 1.6],
      [-2.1, 1.04],
    ],
    roofRails: true,
  },
  sedan: {
    length: 4.9,
    width: 1.86,
    wheelBase: 2.85,
    wheelR: 0.35,
    rideY: 0.22,
    body: [
      [2.42, 0.34],
      [2.47, 0.52],
      [2.38, 0.7],
      [1.6, 0.82],
      [0.75, 0.88],
      [-1.75, 0.92],
      [-2.38, 0.86],
      [-2.45, 0.42],
    ],
    cabin: [
      [0.75, 0.86],
      [-0.1, 1.4],
      [-1.0, 1.42],
      [-1.9, 0.9],
    ],
    roofRails: false,
  },
};

function bodyShape(p: Profile): THREE.Shape {
  const s = new THREE.Shape();
  const front = p.wheelBase / 2;
  const rear = -p.wheelBase / 2;
  const arch = p.wheelR + 0.07;
  const cy = p.wheelR; // wheel centre height
  const bottom = p.rideY;
  const [first, ...rest] = p.body;
  // Start at the front-bottom corner and go up over the top to the rear.
  s.moveTo(first[0] - 0.05, bottom);
  for (const [x, y] of [first, ...rest]) s.lineTo(x, y);
  // Rear bottom → rear wheel arch → sill → front wheel arch → back to start.
  const tail = rest[rest.length - 1];
  s.lineTo(tail[0] + 0.05, bottom);
  s.lineTo(rear - arch, bottom);
  s.lineTo(rear - arch, cy);
  s.absarc(rear, cy, arch, Math.PI, 0, true);
  s.lineTo(rear + arch, bottom);
  s.lineTo(front - arch, bottom);
  s.lineTo(front - arch, cy);
  s.absarc(front, cy, arch, Math.PI, 0, true);
  s.lineTo(front + arch, bottom);
  s.closePath();
  return s;
}

function polyShape(pts: Pt[]): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
  s.closePath();
  return s;
}

function extrude(shape: THREE.Shape, width: number, bevel: number): THREE.ExtrudeGeometry {
  const depth = Math.max(0.01, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 24,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

function Wheel({ position, radius, spin }: { position: [number, number, number]; radius: number; spin: React.RefObject<number> }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.rotation.z = -spin.current;
  });
  const side = position[2] > 0 ? 1 : -1;
  return (
    <group position={position}>
      <group ref={ref}>
        {/* tyre */}
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[radius, radius, 0.26, 40]} />
          <meshStandardMaterial color="#111214" roughness={0.85} />
        </mesh>
        <mesh rotation={[0, 0, 0]} position={[0, 0, 0]}>
          <torusGeometry args={[radius - 0.02, 0.05, 12, 40]} />
          <meshStandardMaterial color="#16171a" roughness={0.9} />
        </mesh>
        {/* rim face */}
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, side * 0.125]}>
          <cylinderGeometry args={[radius * 0.68, radius * 0.68, 0.02, 40]} />
          <meshStandardMaterial color="#2a2d33" metalness={0.8} roughness={0.35} />
        </mesh>
        {/* spokes */}
        {Array.from({ length: 5 }, (_, i) => (
          <mesh key={i} rotation={[0, 0, (i / 5) * Math.PI * 2]} position={[0, 0, side * 0.14]}>
            <boxGeometry args={[radius * 1.25, 0.07, 0.03]} />
            <meshStandardMaterial color="#c9ced6" metalness={1} roughness={0.22} />
          </mesh>
        ))}
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, side * 0.155]}>
          <cylinderGeometry args={[0.06, 0.06, 0.02, 20]} />
          <meshStandardMaterial color="#9aa0a8" metalness={1} roughness={0.3} />
        </mesh>
      </group>
    </group>
  );
}

export function CarModel({ color, bodyStyle, speed = 1 }: { color: string; bodyStyle: BodyStyle; speed?: number }) {
  const p = PROFILES[bodyStyle];
  const bodyGeo = useMemo(() => extrude(bodyShape(p), p.width, 0.09), [p]);
  const cabinGeo = useMemo(() => extrude(polyShape(p.cabin), p.width - 0.22, 0.08), [p]);
  const spin = useRef(0);
  useFrame((_, dt) => {
    spin.current += dt * 2.2 * speed;
  });

  const paint = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color,
        metalness: 0.55,
        roughness: 0.28,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
      }),
    [color],
  );

  const front = p.wheelBase / 2;
  const rear = -p.wheelBase / 2;
  const halfW = p.width / 2;
  const wz = halfW - 0.13;
  const roofTop = Math.max(...p.cabin.map(([, y]) => y));
  const noseX = Math.max(...p.body.map(([x]) => x));
  const tailX = Math.min(...p.body.map(([x]) => x));
  const hoodY = p.body[2][1];
  const tailY = p.body[p.body.length - 2][1];

  return (
    <group position={[0, 0, 0]}>
      <mesh geometry={bodyGeo} material={paint} castShadow receiveShadow />
      {/* greenhouse glass */}
      <mesh geometry={cabinGeo} castShadow>
        <meshPhysicalMaterial color="#0b1118" metalness={0.2} roughness={0.05} clearcoat={1} transparent opacity={0.92} />
      </mesh>
      {/* roof panel in body colour */}
      <mesh position={[(p.cabin[1][0] + p.cabin[2][0]) / 2, roofTop + 0.035, 0]} material={paint} castShadow>
        <boxGeometry args={[Math.abs(p.cabin[1][0] - p.cabin[2][0]) + 0.1, 0.05, p.width - 0.3]} />
      </mesh>
      {/* B-pillars */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[(p.cabin[1][0] + p.cabin[2][0]) / 2 + 0.15, (roofTop + p.body[4][1]) / 2, s * (halfW - 0.16)]}>
          <boxGeometry args={[0.1, roofTop - p.body[4][1], 0.04]} />
          <meshStandardMaterial color="#0d0f12" roughness={0.4} />
        </mesh>
      ))}
      {p.roofRails &&
        [1, -1].map((s) => (
          <mesh key={s} position={[(p.cabin[1][0] + p.cabin[2][0]) / 2, roofTop + 0.1, s * (halfW - 0.3)]}>
            <boxGeometry args={[Math.abs(p.cabin[1][0] - p.cabin[2][0]) * 0.9, 0.05, 0.05]} />
            <meshStandardMaterial color="#1a1c20" metalness={0.6} roughness={0.35} />
          </mesh>
        ))}
      {/* grille */}
      <mesh position={[noseX + 0.1, (p.body[0][1] + p.body[1][1]) / 2 + 0.02, 0]}>
        <boxGeometry args={[0.05, 0.2, p.width * 0.55]} />
        <meshStandardMaterial color="#0a0b0d" metalness={0.6} roughness={0.3} />
      </mesh>
      {/* headlights: slim LED strips */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[noseX + 0.02, hoodY - 0.04, s * (halfW - 0.3)]}>
          <boxGeometry args={[0.16, 0.05, 0.42]} />
          <meshStandardMaterial color="#e8f4ff" emissive="#cfe8ff" emissiveIntensity={2.2} toneMapped={false} />
        </mesh>
      ))}
      {/* full-width tail light bar */}
      <mesh position={[tailX - 0.11, tailY - 0.14, 0]}>
        <boxGeometry args={[0.06, 0.06, p.width * 0.9]} />
        <meshStandardMaterial color="#ff2033" emissive="#ff1028" emissiveIntensity={2.4} toneMapped={false} />
      </mesh>
      {/* lower cladding */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[0, p.rideY + 0.06, s * (halfW + 0.005)]}>
          <boxGeometry args={[p.wheelBase - (p.wheelR + 0.07) * 2 - 0.04, 0.12, 0.02]} />
          <meshStandardMaterial color="#121316" roughness={0.7} />
        </mesh>
      ))}
      {/* mirrors */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[p.cabin[0][0] - 0.15, p.cabin[0][1] + 0.1, s * (halfW + 0.07)]} material={paint} castShadow>
          <boxGeometry args={[0.16, 0.1, 0.14]} />
        </mesh>
      ))}
      <Wheel position={[front, p.wheelR, wz]} radius={p.wheelR} spin={spin} />
      <Wheel position={[front, p.wheelR, -wz]} radius={p.wheelR} spin={spin} />
      <Wheel position={[rear, p.wheelR, wz]} radius={p.wheelR} spin={spin} />
      <Wheel position={[rear, p.wheelR, -wz]} radius={p.wheelR} spin={spin} />
    </group>
  );
}
