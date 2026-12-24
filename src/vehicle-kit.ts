import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from './engine/palette';
import { paintColor } from './vehicle-paints';

export type Vec3 = [number, number, number];

export type VehicleMaterials = ReturnType<typeof createMaterials>;

/** Shared by every part of one vehicle. */
export function createMaterials(paintId?: string) {
  const glow = (color: number, emissiveIntensity: number, emissive = color) =>
    material(color, { emissive, emissiveIntensity });
  return {
    paint: material(paintColor(paintId)),
    cream: material(PALETTE.cream),
    ink: material(PALETTE.ink),
    glass: material(0xaee6f5, { roughness: 0.12, metalness: 0.1 }),
    steel: material(0x9aa3b5, { metalness: 0.35, roughness: 0.4 }),
    gold: material(PALETTE.mustard, { metalness: 0.3, roughness: 0.35 }),
    mustard: material(PALETTE.mustard),
    tomato: material(PALETTE.tomato),
    rubber: material(0x33333d, { roughness: 0.95 }),
    tread: material(0x4a4a57, { roughness: 0.95 }),
    lamp: glow(0xfff6c9, 0.6, 0xffe08a),
    tailLamp: glow(PALETTE.tomato, 0.5),
    flame: glow(PALETTE.mustard, 0.9, PALETTE.tomato),
    star: glow(PALETTE.mustard, 0.3),
    sirenRed: glow(PALETTE.tomato, 0.7),
    sirenBlue: glow(0x3c8dff, 0.7),
  };
}

function material(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, flatShading: true, ...extra });
}

export function mesh(
  geometry: THREE.BufferGeometry,
  mat: THREE.Material,
  position: Vec3 = [0, 0, 0],
  rotation: Vec3 = [0, 0, 0],
): THREE.Mesh {
  const result = new THREE.Mesh(geometry, mat);
  result.position.set(...position);
  result.rotation.set(...rotation);
  return result;
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

export const cylinder = (top: number, bottom: number, height: number, sides = 12) =>
  new THREE.CylinderGeometry(top, bottom, height, sides);

/**
 * A chunky bevelled slab from a side view: `points` are [z, y], extruded to `width` across X and centred.
 * `width` includes the bevel, which also grows the outline by the same amount.
 */
export function sideProfile(points: Array<[number, number]>, width: number, bevel = 0.08): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const depth = width - bevel * 2;
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
    curveSegments: 5,
  })
    .translate(0, 0, -depth / 2)
    .rotateY(-Math.PI / 2);
}

/** A curved mudguard over a wheel, centred on the axle and running across X. */
export function wheelArch(inner: number, outer: number, width: number, spread: number): THREE.BufferGeometry {
  const points: Array<[number, number]> = [];
  const steps = 6;
  for (let i = 0; i <= steps; i += 1) points.push(arcPoint(outer, Math.PI / 2 - spread + (2 * spread * i) / steps));
  for (let i = steps; i >= 0; i -= 1) points.push(arcPoint(inner, Math.PI / 2 - spread + (2 * spread * i) / steps));
  return sideProfile(points, width, 0);
}

function arcPoint(radius: number, angle: number): [number, number] {
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}

export function starShape(outer: number, inner: number, points = 5): THREE.Shape {
  const corners = Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = Math.PI / 2 + (i * Math.PI) / points;
    return new THREE.Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
  });
  return new THREE.Shape(corners);
}

/** Models are dozens of small shapes; one mesh per material keeps draw calls low. Consumes `source`. */
export function mergeByMaterial(source: THREE.Group): THREE.Group {
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  source.updateMatrixWorld(true);
  source.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const original: THREE.BufferGeometry = child.geometry;
    const geometry = original.index ? original.toNonIndexed() : original.clone();
    geometry.applyMatrix4(child.matrixWorld);
    original.dispose();
    byMaterial.set(child.material, [...(byMaterial.get(child.material) ?? []), geometry]);
  });

  const merged = new THREE.Group();
  for (const [material, geometries] of byMaterial) {
    const result = new THREE.Mesh(mergeGeometries(geometries), material);
    result.castShadow = true;
    result.receiveShadow = true;
    merged.add(result);
  }
  return merged;
}
