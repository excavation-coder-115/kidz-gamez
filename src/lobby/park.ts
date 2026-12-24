import * as THREE from 'three';
import { PALETTE } from '../engine/palette';
import { RAMPS, TRAMPOLINE, type Ramp } from './car';
import { inFrontOf, PARK_RADIUS, POND, RING_TOY, treePositions, type Place } from './layout';
import { cssColor, ModelKit, toyMaterial } from './model-kit';

const GROUND_TEXTURE_SIZE = 2048;
const LAWN = 0x9bd35c;
const LAWN_STRIPE = 0x8ecb52;
const PATH = 0xf7dfae;
const PATH_EDGE = 0xe2bd7a;
const FENCE_POSTS = 126;

export interface Park {
  group: THREE.Group;
  trampoline: THREE.Object3D;
  animate(time: number): void;
}

export function createPark(places: Place[]): Park {
  const group = new THREE.Group();
  const duck = createDuck();
  const clouds = createClouds();
  const trampoline = createTrampoline();
  group.add(createLawn(places), createHills(), createFence(places), createTrees(places), createFlowers(places));
  group.add(createProps(), duck, clouds, trampoline, ...RAMPS.map(createRamp));
  return {
    group,
    trampoline,
    animate(time) {
      duck.position.set(POND.x + Math.sin(time * 0.35) * 2.6, 0.55 + Math.sin(time * 1.6) * 0.1, POND.z + Math.cos(time * 0.35) * 2.6);
      duck.rotation.y = time * 0.35 + Math.PI / 2;
      clouds.rotation.y = time * 0.006;
    },
  };
}

/** Lawn, paths and plaza painted into one texture. */
function createLawn(places: Place[]): THREE.Object3D {
  const size = PARK_RADIUS * 2 + 4;
  const canvas = document.createElement('canvas');
  canvas.width = GROUND_TEXTURE_SIZE;
  canvas.height = GROUND_TEXTURE_SIZE;
  const context = canvas.getContext('2d')!;
  const scale = GROUND_TEXTURE_SIZE / size;
  context.scale(scale, scale);
  context.translate(size / 2, size / 2);
  paintLawn(context, places);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const lawn = new THREE.Mesh(new THREE.CircleGeometry(size / 2, 72), new THREE.MeshLambertMaterial({ map: texture }));
  lawn.rotation.x = -Math.PI / 2;
  lawn.receiveShadow = true;
  return lawn;
}

function paintLawn(context: CanvasRenderingContext2D, places: Place[]): void {
  const extent = PARK_RADIUS + 2;
  context.fillStyle = cssColor(LAWN);
  context.fillRect(-extent, -extent, extent * 2, extent * 2);
  context.fillStyle = cssColor(LAWN_STRIPE);
  for (let x = -extent; x < extent; x += 12) context.fillRect(x, -extent, 6, extent * 2);

  context.lineCap = 'round';
  for (const [color, extra] of [
    [PATH_EDGE, 1],
    [PATH, 0],
  ]) {
    context.strokeStyle = cssColor(color);
    context.fillStyle = cssColor(color);
    context.lineWidth = 6.5 + extra;
    context.beginPath();
    context.arc(0, 0, 38, 0, Math.PI * 2);
    context.stroke();
    for (const place of places) {
      const door = inFrontOf(place, 7);
      strokeLine(context, 0, 0, door.x, door.z);
    }
    strokeLine(context, 0, 0, 0, PARK_RADIUS);
    context.beginPath();
    context.arc(0, TRAMPOLINE.z, 9 + extra / 2, 0, Math.PI * 2);
    context.fill();
  }
  // Dashes lead the way in from the entrance.
  context.strokeStyle = cssColor(PALETTE.white);
  context.lineWidth = 0.5;
  context.setLineDash([2, 2.6]);
  strokeLine(context, 0, 55, 0, 19);
  context.setLineDash([]);
}

function strokeLine(context: CanvasRenderingContext2D, x1: number, z1: number, x2: number, z2: number): void {
  context.beginPath();
  context.moveTo(x1, z1);
  context.lineTo(x2, z2);
  context.stroke();
}

/** Rolling hills close the horizon so the park feels like it sits in a bowl. */
function createHills(): THREE.Object3D {
  const kit = new ModelKit();
  kit.add(new THREE.RingGeometry(PARK_RADIUS + 1, 170, 48), PALETTE.leaf, [0, -0.15, 0], [-Math.PI / 2, 0, 0]);
  const greens = [0x6fb544, 0x5da73f, 0x7dc04c];
  for (let i = 0; i < 22; i += 1) {
    const angle = (i / 22) * Math.PI * 2;
    const distance = 88 + (i % 3) * 13;
    const radius = 15 + ((i * 7) % 5) * 2;
    kit.ball(radius, greens[i % 3], [Math.sin(angle) * distance, -2, Math.cos(angle) * distance], [1.2, 0.5 + (i % 4) * 0.14, 1.2]);
  }
  const hills = kit.build();
  hills.castShadow = false;
  hills.receiveShadow = false;
  return hills;
}

function createFence(places: Place[]): THREE.Object3D {
  const kit = new ModelKit();
  kit.box(0.7, 2, 0.35, PALETTE.white, [0, 1, 0]);
  kit.add(new THREE.ConeGeometry(0.5, 0.6, 4), PALETTE.white, [0, 2.3, 0], [0, Math.PI / 4, 0], [1, 1, 0.6]);
  const railLength = (Math.PI * 2 * PARK_RADIUS) / FENCE_POSTS;
  kit.box(railLength * 1.02, 0.3, 0.2, PALETTE.cream, [0, 1.35, 0.05]);
  const spots: Spot[] = [];
  for (let i = 0; i < FENCE_POSTS; i += 1) {
    const angle = (i / FENCE_POSTS) * Math.PI * 2;
    const x = Math.sin(angle) * (PARK_RADIUS + 0.2);
    const z = Math.cos(angle) * (PARK_RADIUS + 0.2);
    // Landmarks reach past the fence line.
    if (places.some((place) => Math.hypot(place.x - x, place.z - z) < 11)) continue;
    spots.push({ x, z, rotation: angle });
  }
  return scatter(kit, spots);
}

function createTrees(places: Place[]): THREE.Object3D {
  const kit = new ModelKit();
  kit.tube(0.45, 0.7, 2.6, PALETTE.wood, [0, 1.3, 0], [0, 0, 0], 7);
  kit.add(new THREE.IcosahedronGeometry(2.5, 1), PALETTE.leaf, [0, 4.4, 0]);
  kit.add(new THREE.IcosahedronGeometry(1.8, 1), 0x64b347, [0.7, 6.3, 0.3]);
  const inPark = treePositions(places).map(({ x, z }, i) => ({ x, z, rotation: i * 2.1, scale: 0.9 + (i % 3) * 0.14 }));
  const beyond = Array.from({ length: 40 }, (_, i) => {
    const angle = (i / 40) * Math.PI * 2 + 0.08;
    const distance = PARK_RADIUS + 9 + (i % 4) * 3.5;
    return { x: Math.sin(angle) * distance, z: Math.cos(angle) * distance, rotation: i, scale: 1.1 + (i % 5) * 0.15 };
  });
  return scatter(kit, [...inPark, ...beyond]);
}

function createFlowers(places: Place[]): THREE.Object3D {
  const kit = new ModelKit();
  kit.tube(0.07, 0.07, 0.7, PALETTE.leaf, [0, 0.35, 0], [0, 0, 0], 5);
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2;
    kit.add(new THREE.IcosahedronGeometry(0.2, 0), PALETTE.white, [Math.sin(angle) * 0.24, 0.75, Math.cos(angle) * 0.24]);
  }
  kit.add(new THREE.IcosahedronGeometry(0.17, 0), PALETTE.mustard, [0, 0.82, 0]);

  const spots: Spot[] = [];
  // Golden-angle spiral: even cover without visible rows.
  for (let i = 0; i < 260; i += 1) {
    const angle = i * 2.39996;
    const distance = 14 + Math.sqrt(i / 260) * 43;
    const x = Math.sin(angle) * distance;
    const z = Math.cos(angle) * distance;
    const onPath = Math.abs(distance - 38) < 4.4 || (Math.abs(x) < 4.4 && z > 0) || nearSpoke(x, z, places);
    const onProp =
      [POND, RING_TOY].some((prop) => Math.hypot(prop.x - x, prop.z - z) < prop.radius + 1) ||
      RAMPS.some((ramp) => Math.hypot(ramp.x - x, ramp.z - z) < 7.5) ||
      places.some((place) => Math.hypot(place.x - x, place.z - z) < 11);
    if (!onPath && !onProp) spots.push({ x, z, rotation: i, scale: 0.65 + (i % 3) * 0.15 });
  }
  const flowers = scatter(kit, spots);
  flowers.castShadow = false;
  const color = new THREE.Color();
  const petals = [PALETTE.white, PALETTE.bubblegum, PALETTE.mustard, 0xff9f8f];
  spots.forEach((_, i) => flowers.setColorAt(i, color.set(petals[i % petals.length])));
  return flowers;
}

function nearSpoke(x: number, z: number, places: Place[]): boolean {
  return places.some((place) => {
    const length = Math.hypot(place.x, place.z);
    const along = (x * place.x + z * place.z) / length;
    return along > 0 && Math.abs(x * place.z - z * place.x) / length < 4.4;
  });
}

function createProps(): THREE.Object3D {
  const kit = new ModelKit();
  const { x, z, radius } = POND;
  kit.tube(radius - 0.6, radius - 0.6, 0.3, 0x55c4e8, [x, 0.2, z], [0, 0, 0], 28);
  for (let i = 0; i < 18; i += 1) {
    const angle = (i / 18) * Math.PI * 2;
    kit.ball(1, i % 3 ? 0xd9dce6 : 0xbcc2d2, [x + Math.sin(angle) * (radius - 0.5), 0.3, z + Math.cos(angle) * (radius - 0.5)], [1.25, 0.75, 1]);
  }
  kit.tube(1, 1, 0.12, PALETTE.leaf, [x + 3.2, 0.4, z + 2.4], [0, 0, 0], 9);
  kit.tube(0.7, 0.7, 0.12, PALETTE.leaf, [x + 1.6, 0.4, z + 3.8], [0, 0, 0], 9);

  // Giant ring-stacking toy.
  kit.tube(3.9, 4.2, 0.9, PALETTE.wood, [RING_TOY.x, 0.45, RING_TOY.z], [0, 0, 0], 20);
  kit.tube(0.7, 0.7, 11, PALETTE.wood, [RING_TOY.x, 5.5, RING_TOY.z]);
  [PALETTE.plum, PALETTE.teal, PALETTE.grass, PALETTE.mustard, PALETTE.tomato].forEach((color, i) => {
    kit.add(new THREE.TorusGeometry(2.7 - i * 0.36, 1, 8, 18), color, [RING_TOY.x, 1.9 + i * 1.75, RING_TOY.z], [Math.PI / 2, 0, i * 0.4]);
  });
  kit.ball(1.3, PALETTE.bubblegum, [RING_TOY.x, 11.3, RING_TOY.z]);
  return kit.build();
}

function createDuck(): THREE.Object3D {
  const kit = new ModelKit();
  kit.ball(1.4, PALETTE.mustard, [0, 0.7, 0], [1, 0.75, 1.3]);
  kit.ball(0.95, PALETTE.mustard, [0, 2.1, 0.9]);
  kit.add(new THREE.ConeGeometry(0.5, 0.9, 8), PALETTE.mustard, [0, 1.3, -1.8], [-0.9, 0, 0]);
  kit.box(0.8, 0.25, 0.7, PALETTE.tomato, [0, 1.95, 1.95]);
  for (const side of [-1, 1]) {
    kit.ball(0.16, PALETTE.ink, [side * 0.42, 2.4, 1.68]);
    kit.ball(0.7, 0xffa50f, [side * 1.15, 0.9, -0.1], [0.4, 0.6, 1]);
  }
  return kit.build();
}

function createClouds(): THREE.Object3D {
  const kit = new ModelKit();
  for (let i = 0; i < 11; i += 1) {
    const angle = (i / 11) * Math.PI * 2;
    const x = Math.sin(angle) * 135;
    const z = Math.cos(angle) * 135;
    const y = 38 + (i % 3) * 11;
    for (let puff = 0; puff < 4; puff += 1) {
      const offset = (puff - 1.5) * 7;
      kit.ball(6 + ((puff * 3 + i) % 4), PALETTE.white, [x + Math.cos(angle) * offset, y, z - Math.sin(angle) * offset], [1, 0.6, 1]);
    }
  }
  const clouds = new THREE.Mesh(kit.geometry(), new THREE.MeshBasicMaterial({ color: 0xfdfcf6 }));
  return clouds;
}

function createTrampoline(): THREE.Object3D {
  const kit = new ModelKit();
  kit.add(new THREE.TorusGeometry(TRAMPOLINE.radius, 0.42, 8, 32), PALETTE.tomato, [0, 0.25, 0], [Math.PI / 2, 0, 0]);
  [PALETTE.plum, PALETTE.bubblegum, PALETTE.plum, PALETTE.mustard].forEach((color, i) => {
    const radius = TRAMPOLINE.radius * (1 - i * 0.26);
    kit.tube(radius, radius, 0.1, color, [0, 0.1 + i * 0.03, 0], [0, 0, 0], 32);
  });
  const trampoline = kit.build();
  trampoline.position.set(TRAMPOLINE.x, 0, TRAMPOLINE.z);
  return trampoline;
}

/** Matches the shape used by `groundHeight`. */
function createRamp(ramp: Ramp): THREE.Object3D {
  const { halfWidth: w, halfLength: l, height, endRun, sideRun } = ramp;
  const topW = w - sideRun;
  const topL = l - endRun;
  const mix = (outer: number, inner: number, t: number) => outer + (inner - outer) * t;
  const positions: number[] = [];
  const colors: number[] = [];
  const quad = (color: number, a: number[], b: number[], c: number[], d: number[]) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    const { r, g, b: blue } = new THREE.Color(color);
    for (let i = 0; i < 6; i += 1) colors.push(r, g, blue);
  };
  const STRIPES = 4;
  for (const end of [1, -1]) {
    for (let i = 0; i < STRIPES; i += 1) {
      const at = (t: number, side: number) => [side * end * mix(w, topW, t), height * t, end * mix(l, topL, t)];
      const [from, to] = [i / STRIPES, (i + 1) / STRIPES];
      quad(i % 2 ? PALETTE.white : PALETTE.mustard, at(from, -1), at(from, 1), at(to, 1), at(to, -1));
    }
  }
  for (const side of [1, -1]) {
    quad(PALETTE.tomato, [side * w, 0, side * l], [side * w, 0, -side * l], [side * topW, height, -side * topL], [side * topW, height, side * topL]);
  }
  quad(PALETTE.tomato, [-topW, height, topL], [topW, height, topL], [topW, height, -topL], [-topW, height, -topL]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, toyMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(ramp.x, 0.02, ramp.z);
  mesh.rotation.y = ramp.rotation;
  return mesh;
}

interface Spot {
  x: number;
  z: number;
  rotation: number;
  scale?: number;
}

function scatter(kit: ModelKit, spots: Spot[]): THREE.InstancedMesh {
  const mesh = kit.buildInstanced(spots.length);
  const dummy = new THREE.Object3D();
  spots.forEach(({ x, z, rotation, scale = 1 }, i) => {
    dummy.position.set(x, 0, z);
    dummy.rotation.y = rotation;
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  return mesh;
}
