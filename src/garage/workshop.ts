import * as THREE from 'three';
import { PALETTE } from '../engine/palette';
import { box, cylinder, mergeByMaterial, type Vec3 } from '../vehicle-kit';
import { VEHICLE_PAINTS } from '../vehicle-paints';

export const TURNTABLE_HEIGHT = 0.34;
const TURNTABLE_RADIUS = 2.75;
const WALL_Z = -6;
const TILE = 1.6;

/** Collects static props. Reusing one material per colour lets the whole room merge into a few draw calls. */
class PropSet {
  private readonly group = new THREE.Group();
  private readonly materials = new Map<number, THREE.Material>();

  add(geometry: THREE.BufferGeometry, look: number | THREE.Material, position: Vec3, rotation: Vec3 = [0, 0, 0]): void {
    const mesh = new THREE.Mesh(geometry, typeof look === 'number' ? this.tint(look) : look);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    this.group.add(mesh);
  }

  build(): THREE.Group {
    return mergeByMaterial(this.group);
  }

  private tint(color: number): THREE.Material {
    const existing = this.materials.get(color) ?? material(color);
    this.materials.set(color, existing);
    return existing;
  }
}

function material(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, ...extra });
}

/** The room around the vehicle. Returns the turntable, which the vehicle rides on. */
export function buildWorkshop(scene: THREE.Scene): THREE.Group {
  const room = new PropSet();
  room.add(box(60, 0.1, 60), 0xd9b271, [0, -0.12, 0]);
  addWalls(room);
  addDoor(room);
  addPegboard(room);
  addPaintShelf(room);
  addTyreStack(room, -4.7, -4.4);
  addToolChest(room);
  addCrates(room);
  addLamps(room);
  scene.add(room.build(), createFloorTiles(), createBunting());

  const turntable = createTurntable();
  scene.add(turntable);
  return turntable;
}

function createTurntable(): THREE.Group {
  const props = new PropSet();
  props.add(cylinder(TURNTABLE_RADIUS, TURNTABLE_RADIUS + 0.15, 0.24, 40), PALETTE.ink, [0, 0.12, 0]);
  props.add(cylinder(TURNTABLE_RADIUS - 0.1, TURNTABLE_RADIUS - 0.1, 0.1, 40), PALETTE.cream, [0, 0.29, 0]);
  props.add(new THREE.RingGeometry(1.95, 2.2, 40), PALETTE.mustard, [0, TURNTABLE_HEIGHT + 0.005, 0], [-Math.PI / 2, 0, 0]);

  const bulbs = 24;
  const lights = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.08, 8, 6),
    material(0xfff1b8, { emissive: 0xffc84a, emissiveIntensity: 0.8 }),
    bulbs,
  );
  const place = new THREE.Matrix4();
  for (let i = 0; i < bulbs; i += 1) {
    const angle = (i / bulbs) * Math.PI * 2;
    place.makeTranslation(Math.sin(angle) * (TURNTABLE_RADIUS + 0.09), 0.14, Math.cos(angle) * (TURNTABLE_RADIUS + 0.09));
    lights.setMatrixAt(i, place);
  }
  const turntable = props.build();
  turntable.add(lights);
  return turntable;
}

function createFloorTiles(): THREE.InstancedMesh {
  const columns = 26;
  const rows = 16;
  const tiles = new THREE.InstancedMesh(box(TILE - 0.05, 0.1, TILE - 0.05), material(PALETTE.white), columns * rows);
  const place = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < columns * rows; i += 1) {
    const column = i % columns;
    const row = Math.floor(i / columns);
    place.makeTranslation((column - (columns - 1) / 2) * TILE, -0.05, WALL_Z + (row + 0.5) * TILE);
    tiles.setMatrixAt(i, place);
    tiles.setColorAt(i, color.set((column + row) % 2 ? 0xf6dfae : 0xeccb8c));
  }
  tiles.receiveShadow = true;
  return tiles;
}

function addWalls(room: PropSet): void {
  room.add(box(60, 18, 0.4), material(0x9fd9ec, { emissive: 0x9fd9ec, emissiveIntensity: 0.22 }), [0, 9, WALL_Z - 0.2]);
  room.add(box(60, 1.5, 0.14), PALETTE.wood, [0, 0.75, WALL_Z + 0.07]);
  room.add(box(60, 0.16, 0.24), PALETTE.cream, [0, 1.55, WALL_Z + 0.1]);
}

function addDoor(room: PropSet): void {
  room.add(box(5.8, 4.6, 0.24), PALETTE.cream, [0, 2.3, WALL_Z + 0.16]);
  const slats = 0xffd98a;
  for (let i = 0; i < 6; i += 1) room.add(box(5.1, 0.6, 0.16), slats, [0, 0.42 + i * 0.68, WALL_Z + 0.32]);
  const glass = material(PALETTE.sky, { emissive: 0xbfeaf5, emissiveIntensity: 0.35 });
  for (let i = 0; i < 4; i += 1) room.add(box(0.95, 0.42, 0.1), glass, [(i - 1.5) * 1.2, 3.14, WALL_Z + 0.4]);
}

function addPegboard(room: PropSet): void {
  const x = -5.6;
  room.add(box(3.6, 2.4, 0.14), PALETTE.sand, [x, 3.4, WALL_Z + 0.1]);
  room.add(box(3.8, 0.16, 0.2), PALETTE.wood, [x, 4.66, WALL_Z + 0.12]);
  const z = WALL_Z + 0.26;
  const steel = 0x9aa3b5;
  // Spanner, hammer, saw and screwdriver.
  room.add(box(0.16, 1.1, 0.1), steel, [x - 1.3, 3.35, z]);
  room.add(new THREE.TorusGeometry(0.2, 0.08, 6, 10, Math.PI * 1.5), steel, [x - 1.3, 4.05, z], [0, 0, -0.8]);
  room.add(box(0.14, 1.2, 0.12), PALETTE.wood, [x - 0.45, 3.3, z]);
  room.add(box(0.7, 0.3, 0.24), PALETTE.ink, [x - 0.45, 3.95, z]);
  room.add(box(0.34, 1.2, 0.05), steel, [x + 0.45, 3.15, z], [0, 0, 0.12]);
  room.add(box(0.42, 0.4, 0.14), PALETTE.tomato, [x + 0.38, 3.95, z]);
  room.add(cylinder(0.05, 0.05, 0.7, 6), steel, [x + 1.25, 3.1, z]);
  room.add(cylinder(0.13, 0.1, 0.55, 8), PALETTE.teal, [x + 1.25, 3.7, z]);
}

function addPaintShelf(room: PropSet): void {
  const x = 5.5;
  const tin = 0xc7ccd6;
  for (const y of [2.5, 3.9]) room.add(box(3.6, 0.14, 0.8), PALETTE.wood, [x, y, WALL_Z + 0.5]);
  VEHICLE_PAINTS.forEach((paint, i) => {
    const px = x - 1.1 + (i % 3) * 1.1;
    const y = i < 3 ? 2.57 : 3.97;
    room.add(cylinder(0.32, 0.32, 0.6), tin, [px, y + 0.3, WALL_Z + 0.5]);
    room.add(cylinder(0.335, 0.335, 0.34), paint.color, [px, y + 0.28, WALL_Z + 0.5]);
    room.add(cylinder(0.28, 0.28, 0.04), paint.color, [px, y + 0.61, WALL_Z + 0.5]);
  });
}

function addTyreStack(room: PropSet, x: number, z: number): void {
  const rubber = material(0x3a3a45, { roughness: 0.95 });
  for (let i = 0; i < 4; i += 1) {
    const tyre = new THREE.TorusGeometry(0.5, 0.24, 8, 16);
    room.add(tyre, rubber, [x + Math.sin(i * 2.3) * 0.08, 0.24 + i * 0.44, z], [Math.PI / 2, 0, 0]);
  }
  room.add(new THREE.TorusGeometry(0.5, 0.24, 8, 16), rubber, [x + 1.15, 0.72, z - 0.5], [-0.25, 0.3, 0]);
}

function addToolChest(room: PropSet): void {
  const x = 4.6;
  const z = -4.6;
  room.add(box(1.8, 1.5, 1), PALETTE.tomato, [x, 0.95, z]);
  const steel = 0xd5dae4;
  for (let i = 0; i < 3; i += 1) {
    room.add(box(1.6, 0.36, 0.06), 0xd8402c, [x, 0.5 + i * 0.44, z + 0.52]);
    room.add(box(0.7, 0.07, 0.1), steel, [x, 0.56 + i * 0.44, z + 0.58]);
  }
  for (const side of [-1, 1]) room.add(cylinder(0.14, 0.14, 0.12, 10), PALETTE.ink, [x + side * 0.7, 0.14, z + 0.3], [0, 0, Math.PI / 2]);
  room.add(box(0.8, 0.4, 0.5), PALETTE.teal, [x - 0.2, 1.9, z]);
  room.add(box(0.4, 0.08, 0.1), PALETTE.ink, [x - 0.2, 2.16, z]);
}

function addCrates(room: PropSet): void {
  const crates: Array<[number, number, number, number]> = [
    [7.6, 0.6, -4.4, 0.2],
    [-7.8, 0.6, -4.3, -0.15],
    [-7.7, 1.8, -4.4, 0.25],
  ];
  for (const [x, y, z, turn] of crates) {
    room.add(box(1.2, 1.2, 1.2), PALETTE.wood, [x, y, z], [0, turn, 0]);
    for (const edge of [-0.5, 0.5]) room.add(box(1.26, 0.2, 1.26), 0xe0ab6c, [x, y + edge, z], [0, turn, 0]);
  }
}

function createBunting(): THREE.InstancedMesh {
  const colors = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.bubblegum, PALETTE.plum];
  const count = 25;
  const flag = new THREE.ConeGeometry(0.34, 0.6, 3).scale(1, 1, 0.12).rotateX(Math.PI);
  const flags = new THREE.InstancedMesh(flag, material(PALETTE.white), count);
  const place = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < count; i += 1) {
    const along = (i / (count - 1)) * 2 - 1;
    const sag = Math.abs(Math.sin(along * Math.PI * 2)) * 0.5;
    place.makeTranslation(along * 10, 5.9 - sag, WALL_Z + 0.5);
    flags.setMatrixAt(i, place);
    flags.setColorAt(i, color.set(colors[i % colors.length]));
  }
  flags.castShadow = true;
  return flags;
}

function addLamps(room: PropSet): void {
  const shade = material(PALETTE.teal, { side: THREE.DoubleSide });
  const bulb = material(0xfff6c9, { emissive: 0xffe08a, emissiveIntensity: 0.9 });
  for (const x of [-4, 4]) {
    room.add(cylinder(0.03, 0.03, 6, 5), PALETTE.ink, [x, 9.4, -3]);
    room.add(new THREE.ConeGeometry(0.8, 0.7, 14, 1, true), shade, [x, 6.4, -3]);
    room.add(new THREE.SphereGeometry(0.24, 10, 8), bulb, [x, 6.1, -3]);
  }
}
