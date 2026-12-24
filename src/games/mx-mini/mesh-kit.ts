import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Triple = [number, number, number];

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const cylinder = (top: number, bottom: number, height: number, sides = 8) =>
  new THREE.CylinderGeometry(top, bottom, height, sides);
export const ball = (radius: number, detail = 1) => new THREE.IcosahedronGeometry(radius, detail);

/** Bakes a colour and a placement into a geometry so many parts can share one draw call. */
export function part(
  geometry: THREE.BufferGeometry,
  color: number,
  position: Triple = [0, 0, 0],
  rotation: Triple = [0, 0, 0],
): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation));
  flat.applyMatrix4(matrix.setPosition(...position));
  const tint = new THREE.Color(color);
  const count = flat.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) tint.toArray(colors, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  return flat;
}

export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  parts.forEach((entry) => entry.dispose());
  return merged;
}

export function toyMaterial(options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, ...options });
}

export function toyMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeParts(parts), toyMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export interface Placement {
  x: number;
  y: number;
  z: number;
  heading?: number;
  scale?: number;
  color?: number;
}

export function instances(
  geometry: THREE.BufferGeometry,
  placements: Placement[],
  options: { shadow?: boolean; material?: THREE.Material } = {},
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, options.material ?? toyMaterial(), placements.length);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  placements.forEach((place, i) => {
    dummy.position.set(place.x, place.y, place.z);
    dummy.rotation.y = place.heading ?? 0;
    dummy.scale.setScalar(place.scale ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (place.color !== undefined) mesh.setColorAt(i, color.set(place.color));
  });
  mesh.castShadow = options.shadow ?? true;
  mesh.receiveShadow = true;
  return mesh;
}
