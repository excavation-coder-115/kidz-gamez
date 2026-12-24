import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShapeName } from './rounds';

type Triple = [number, number, number];

export interface Placement {
  at?: Triple;
  size?: Triple | number;
  turn?: Triple;
}

const placer = new THREE.Object3D();

/** Places and vertex-colours a geometry so that many small parts can merge into one mesh. */
export function part(source: THREE.BufferGeometry, color: number, { at = [0, 0, 0], size = 1, turn = [0, 0, 0] }: Placement = {}) {
  const geometry = source.index ? source.toNonIndexed() : source;
  if (geometry !== source) source.dispose();
  geometry.deleteAttribute('uv');
  placer.position.set(...at);
  placer.rotation.set(...turn);
  if (typeof size === 'number') placer.scale.setScalar(size);
  else placer.scale.set(...size);
  placer.updateMatrix();
  geometry.applyMatrix4(placer.matrix);
  const tint = new THREE.Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) tint.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  parts.forEach((entry) => entry.dispose());
  return merged;
}

export function ball(detail = 2): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(1, detail);
}

export function cone(sides = 6): THREE.BufferGeometry {
  return new THREE.ConeGeometry(1, 1, sides);
}

export function rod(sides = 8): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1, 1, 1, sides);
}

export function box(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1);
}

/** Vertex colours, flat shaded: one material serves every merged prop. */
export function paintedMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
}

/** A chunky tile about two units wide, facing +Z. */
export function badgeTile(name: ShapeName, depth = 0.3): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(badgeOutline(name), { depth, bevelEnabled: false, curveSegments: 8 });
}

function badgeOutline(name: ShapeName): THREE.Shape {
  const shape = new THREE.Shape();
  switch (name) {
    case 'circle':
      return shape.absarc(0, 0, 0.95, 0, Math.PI * 2) as THREE.Shape;
    case 'square':
      return shape.moveTo(-0.82, -0.82).lineTo(0.82, -0.82).lineTo(0.82, 0.82).lineTo(-0.82, 0.82) as THREE.Shape;
    case 'star':
      for (let i = 0; i < 10; i += 1) {
        const angle = Math.PI / 2 + (i * Math.PI) / 5;
        const radius = i % 2 === 0 ? 1.15 : 0.55;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius - 0.08;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      }
      return shape;
    case 'heart':
      return shape
        .moveTo(0, -1)
        .bezierCurveTo(-0.6, -0.45, -1.1, -0.05, -1.05, 0.4)
        .bezierCurveTo(-1, 1, -0.25, 1.05, 0, 0.5)
        .bezierCurveTo(0.25, 1.05, 1, 1, 1.05, 0.4)
        .bezierCurveTo(1.1, -0.05, 0.6, -0.45, 0, -1) as THREE.Shape;
  }
}
