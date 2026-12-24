import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { gardenLayout } from './layout';
import { createRng, type Rng } from './rounds';
import { ball, box, cone, merge, paintedMaterial, part, rod } from './shapes';

export interface Garden {
  root: THREE.Group;
  placeBurrows(at: THREE.Vector3[]): void;
  update(dt: number, time: number): void;
}

const LAWN = { width: 90, front: 30, back: -9.4 };
const FENCE_Z = -8.6;
const PATCH = new THREE.Vector3(-8.2, 0, 3.6);
const CLOUD_EDGE = 34;
const PETAL_COLORS = [PALETTE.tomato, PALETTE.white, PALETTE.bubblegum, PALETTE.mustard, PALETTE.plum];

export function createGarden(): Garden {
  const root = new THREE.Group();
  const painted = paintedMaterial();
  const rng = createRng(11);
  const burrows = createBurrows(painted);
  const clouds = createClouds();
  const butterflies = createButterflies();
  root.add(createLawn(), createFence(painted), createBackdrop(painted), burrows, clouds.group, butterflies.group);
  root.add(...createPlants(painted, rng), createWateringCan(painted), createVegetablePatch(painted));
  return {
    root,
    placeBurrows: (at) => placeInstances(burrows, at.map((position) => ({ position }))),
    update: (dt, time) => {
      clouds.update(dt);
      butterflies.update(time);
    },
  };
}

interface Spot {
  position: THREE.Vector3;
  scale?: number;
  turn?: number;
  color?: number;
}

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

function placeInstances(mesh: THREE.InstancedMesh, spots: Spot[]): void {
  spots.forEach(({ position, scale = 1, turn = 0, color }, i) => {
    dummy.position.copy(position);
    dummy.rotation.set(0, turn, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (color !== undefined) mesh.setColorAt(i, tint.set(color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function instances(geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], castShadow = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  placeInstances(mesh, spots);
  return mesh;
}

function createLawn(): THREE.Mesh {
  const stripe = 3;
  const parts: THREE.BufferGeometry[] = [];
  for (let x = -LAWN.width / 2, i = 0; x < LAWN.width / 2; x += stripe, i += 1) {
    parts.push(
      part(new THREE.PlaneGeometry(stripe, LAWN.front - LAWN.back), i % 2 === 0 ? 0x93cf55 : 0x86c44a, {
        at: [x + stripe / 2, 0, (LAWN.front + LAWN.back) / 2],
        turn: [-Math.PI / 2, 0, 0],
      }),
    );
  }
  const lawn = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  lawn.receiveShadow = true;
  return lawn;
}

function createBurrows(material: THREE.Material): THREE.InstancedMesh {
  const crumbs = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 9) * Math.PI * 2 + 0.3;
    return part(ball(0), i % 2 === 0 ? 0x9a5f31 : 0xc98650, {
      at: [Math.cos(angle) * 1.22, 0.1, Math.sin(angle) * 1.22],
      size: 0.13 + (i % 3) * 0.05,
    });
  });
  const mound = merge([
    part(new THREE.TorusGeometry(0.95, 0.3, 6, 14), PALETTE.dirt, { size: [1, 1, 1], turn: [Math.PI / 2, 0, 0] }),
    part(new THREE.CircleGeometry(0.95, 16), 0x4a2a16, { at: [0, 0.03, 0], turn: [-Math.PI / 2, 0, 0] }),
    ...crumbs,
  ]);
  return instances(mound, material, Array.from({ length: 9 }, () => ({ position: new THREE.Vector3() })));
}

function createFence(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const picket = merge([
    part(box(), PALETTE.white, { at: [0, 0.75, 0], size: [0.55, 1.5, 0.16] }),
    part(cone(4), PALETTE.white, { at: [0, 1.7, 0], size: [0.38, 0.42, 0.12], turn: [0, Math.PI / 4, 0] }),
  ]);
  const spots = Array.from({ length: 60 }, (_, i) => ({ position: new THREE.Vector3((i - 29.5) * 0.85, 0, FENCE_Z) }));
  const rails = merge([0.5, 1.15].map((y) => part(box(), 0xf1e3c6, { at: [0, y, FENCE_Z - 0.14], size: [52, 0.2, 0.12] })));
  group.add(instances(picket, material, spots), new THREE.Mesh(rails, material));
  return group;
}

/** Hills, trees and sunflowers behind the fence, so the lawn never ends in nothing. */
function createBackdrop(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const hills = merge([
    part(ball(3), 0x6fb845, { at: [-20, -7, -34], size: [26, 14, 16] }),
    part(ball(3), 0x7cc24e, { at: [12, -8, -36], size: [30, 15, 16] }),
    part(ball(3), 0x64ac3f, { at: [44, -8, -32], size: [24, 15, 14] }),
    part(new THREE.PlaneGeometry(120, 30), 0x78bd49, { at: [0, -0.05, -23], turn: [-Math.PI / 2, 0, 0] }),
  ]);
  const tree = merge([
    part(rod(7), PALETTE.wood, { at: [0, 1.1, 0], size: [0.32, 2.2, 0.32] }),
    part(ball(1), PALETTE.leaf, { at: [0, 3.2, 0], size: [1.7, 1.6, 1.6] }),
    part(ball(1), 0x5fae49, { at: [0.8, 3.9, 0.4], size: 1 }),
    part(ball(1), 0x438d37, { at: [-0.9, 3.7, 0.2], size: 1.1 }),
    ...[
      [-0.9, 3, 1.35],
      [0.3, 2.7, 1.5],
      [1, 3.4, 1.3],
      [0, 4.1, 1.25],
    ].map((at) => part(ball(1), PALETTE.tomato, { at: at as [number, number, number], size: 0.22 })),
  ]);
  const trees = [
    [-19, -14, 1.5],
    [-12.5, -12.5, 1.15],
    [-5.5, -15, 1.4],
    [4.6, -14, 1.2],
    [11, -12.5, 1.45],
    [18.5, -14.5, 1.3],
    [-9, -19, 0.9],
    [0.5, -18.5, 0.8],
    [8, -19, 0.95],
  ].map(([x, z, scale]) => ({ position: new THREE.Vector3(x, 0, z), scale, turn: x }));
  const sunflower = merge([
    part(rod(5), PALETTE.leaf, { at: [0, 1.1, 0], size: [0.07, 2.2, 0.07] }),
    ...ring(9, 0.42).map(([x, y]) => part(ball(0), PALETTE.mustard, { at: [x, 2.35 + y, 0.05], size: [0.2, 0.2, 0.08] })),
    part(ball(1), 0x6b4022, { at: [0, 2.35, 0.1], size: [0.32, 0.32, 0.14] }),
    part(ball(0), PALETTE.leaf, { at: [0.28, 1.2, 0], size: [0.3, 0.09, 0.14], turn: [0, 0, 0.5] }),
  ]);
  const sunflowers = [-14.6, -9.3, -8.2, -3, 2.4, 7.4, 8.6, 14.8].map((x, i) => ({
    position: new THREE.Vector3(x, 0, FENCE_Z - 0.8),
    scale: 0.95 + (i % 3) * 0.13,
    turn: ((i % 3) - 1) * 0.25,
  }));
  group.add(new THREE.Mesh(hills, material), instances(tree, material, trees), instances(sunflower, material, sunflowers));
  return group;
}

function createPlants(material: THREE.Material, rng: Rng): THREE.InstancedMesh[] {
  const taken = [gardenLayout(true), gardenLayout(false)].flatMap(({ burrows, sign }) => [
    ...burrows.map((at) => ({ at, radius: 1.55 })),
    { at: sign.at, radius: 2.4 },
  ]);
  taken.push({ at: PATCH, radius: 3 });
  const scatter = (count: number, spread: number): Spot[] => {
    const spots: Spot[] = [];
    while (spots.length < count) {
      const position = new THREE.Vector3((rng() * 2 - 1) * spread, 0, -7.8 + rng() * 19);
      if (taken.some(({ at, radius }) => at.distanceTo(position) < radius)) continue;
      spots.push({ position, scale: 0.8 + rng() * 0.5, turn: rng() * 0.8 - 0.4, color: pickPetal(rng) });
    }
    return spots;
  };
  const tuft = merge(
    [-0.4, 0, 0.45].map((lean, i) =>
      part(cone(4), i === 1 ? 0x6bb23f : 0x5aa036, { at: [lean * 0.35, 0.2, 0], size: [0.07, 0.42 + (i % 2) * 0.14, 0.07], turn: [0, 0, -lean] }),
    ),
  );
  const stem = merge([
    part(rod(5), PALETTE.leaf, { at: [0, 0.22, 0], size: [0.04, 0.44, 0.04] }),
    part(ball(0), PALETTE.leaf, { at: [0.12, 0.16, 0], size: [0.14, 0.04, 0.07], turn: [0, 0, 0.5] }),
    part(ball(1), 0xffd54f, { at: [0, 0.5, 0.08], size: [0.11, 0.11, 0.08] }),
  ]);
  const petals = merge(ring(6, 0.17).map(([x, y]) => part(ball(0), PALETTE.white, { at: [x, 0.5 + y, 0.02], size: [0.12, 0.12, 0.05] })));
  const mushroom = merge([
    part(rod(7), PALETTE.cream, { at: [0, 0.18, 0], size: [0.13, 0.36, 0.13] }),
    part(new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), PALETTE.tomato, { at: [0, 0.3, 0], size: [0.36, 0.3, 0.36] }),
    ...[
      [0.1, 0.55, 0.12],
      [-0.17, 0.48, 0.15],
      [0.02, 0.42, 0.3],
    ].map((at) => part(ball(0), PALETTE.white, { at: at as [number, number, number], size: 0.055 })),
  ]);
  const flowerSpots = scatter(70, 15);
  return [
    instances(tuft, material, uncolored(scatter(150, 17)), false),
    instances(stem, material, uncolored(flowerSpots), false),
    instances(petals, material, flowerSpots),
    instances(mushroom, material, uncolored(scatter(9, 12))),
  ];
}

function createWateringCan(material: THREE.Material): THREE.Mesh {
  const can = new THREE.Mesh(
    merge([
      part(rod(10), PALETTE.teal, { at: [0, 0.5, 0], size: [0.55, 1, 0.55] }),
      part(rod(10), 0x167f75, { at: [0, 1, 0], size: [0.6, 0.12, 0.6] }),
      part(rod(6), PALETTE.teal, { at: [0.85, 0.75, 0], size: [0.11, 1.1, 0.11], turn: [0, 0, -0.95] }),
      part(cone(8), 0x167f75, { at: [1.33, 1.1, 0], size: [0.26, 0.3, 0.26], turn: [0, 0, 2.2] }),
      part(new THREE.TorusGeometry(0.42, 0.08, 5, 10, Math.PI), PALETTE.teal, { at: [-0.5, 0.55, 0], turn: [0, 0, Math.PI / 2] }),
    ]),
    material,
  );
  can.position.set(6.1, 0, -5.6);
  can.rotation.y = -0.5;
  can.castShadow = true;
  return can;
}

function createVegetablePatch(material: THREE.Material): THREE.Mesh {
  const parts = [
    part(box(), 0x8a532b, { at: [0, 0.12, 0], size: [4.4, 0.24, 2.6] }),
    part(box(), PALETTE.wood, { at: [0, 0.17, 1.35], size: [4.7, 0.36, 0.16] }),
    part(box(), PALETTE.wood, { at: [0, 0.17, -1.35], size: [4.7, 0.36, 0.16] }),
    part(box(), PALETTE.wood, { at: [2.27, 0.17, 0], size: [0.16, 0.36, 2.7] }),
    part(box(), PALETTE.wood, { at: [-2.27, 0.17, 0], size: [0.16, 0.36, 2.7] }),
  ];
  for (const x of [-1.6, -0.55, 0.5, 1.6]) {
    parts.push(
      part(ball(1), 0x7ecb52, { at: [x, 0.48, -0.6], size: [0.42, 0.34, 0.42] }),
      part(ball(1), 0xb5e27a, { at: [x, 0.66, -0.55], size: 0.24 }),
      part(cone(7), 0xff8a1f, { at: [x, 0.36, 0.65], size: [0.19, 0.42, 0.19], turn: [Math.PI, 0, 0] }),
      ...[-0.5, 0, 0.5].map((lean) =>
        part(cone(4), PALETTE.leaf, { at: [x - lean * 0.3, 0.8, 0.65], size: [0.08, 0.6, 0.08], turn: [0, 0, lean] }),
      ),
    );
  }
  const patch = new THREE.Mesh(merge(parts), material);
  patch.position.copy(PATCH);
  patch.rotation.y = 0.12;
  patch.castShadow = patch.receiveShadow = true;
  return patch;
}

function createClouds() {
  const cloud = merge([
    part(ball(1), PALETTE.white, { size: [1.6, 0.9, 0.9] }),
    part(ball(1), PALETTE.white, { at: [1.3, -0.15, 0], size: [1.1, 0.65, 0.7] }),
    part(ball(1), PALETTE.white, { at: [-1.3, -0.2, 0.1], size: [1.2, 0.6, 0.7] }),
  ]);
  const shade = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const shadePaint = new THREE.MeshBasicMaterial({ color: 0x1d4a1a, transparent: true, opacity: 0.1, depthWrite: false });
  const material = new THREE.MeshLambertMaterial({ emissive: 0x8fa5b5, emissiveIntensity: 0.6, flatShading: true });
  const group = new THREE.Group();
  for (const [x, y, z, scale] of [
    [-13, 3.4, -11.4, 0.85],
    [1, 3.9, -12, 1],
    [13, 3.3, -11.2, 0.8],
    [25, 3.8, -11.8, 0.95],
    [-22, 13, -34, 1.7],
    [-5, 16, -38, 2.2],
    [9, 12, -33, 1.5],
  ]) {
    const mesh = new THREE.Mesh(cloud, material);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    group.add(mesh);
  }
  // Soft cloud shadows cross the lawn, so the sky feels alive even when it is out of view.
  for (const [x, z] of [
    [-9, 5],
    [7, -4],
    [26, 1.5],
  ]) {
    const shadow = new THREE.Mesh(shade, shadePaint);
    shadow.position.set(x, 0.015, z);
    shadow.scale.set(5, 1, 2.6);
    group.add(shadow);
  }
  return {
    group,
    update: (dt: number) =>
      group.children.forEach((mesh, i) => {
        mesh.position.x += dt * (0.35 + i * 0.08);
        if (mesh.position.x > CLOUD_EDGE) mesh.position.x = -CLOUD_EDGE;
      }),
  };
}

function createButterflies() {
  const group = new THREE.Group();
  const wing = merge([
    part(new THREE.CircleGeometry(0.2, 7), PALETTE.white, { at: [0.17, 0.08, 0] }),
    part(new THREE.CircleGeometry(0.14, 7), PALETTE.white, { at: [0.13, -0.14, 0] }),
  ]);
  const pairs = [PALETTE.bubblegum, PALETTE.mustard, 0x6fd3e8].map((color, i) => {
    const material = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.3 });
    const butterfly = new THREE.Group();
    const wings = [0, 1].map(() => new THREE.Mesh(wing, material));
    butterfly.add(...wings);
    group.add(butterfly);
    return { butterfly, wings, home: new THREE.Vector3([-4.4, 5.4, -7.4][i], 0, [-5, -4.6, 2.6][i]) };
  });
  return {
    group,
    update: (time: number) =>
      pairs.forEach(({ butterfly, wings, home }, i) => {
        const drift = time * 0.45 + i * 2.1;
        butterfly.position.set(home.x + Math.sin(drift) * 2.2, 1.8 + Math.sin(drift * 2.7) * 0.5, home.z + Math.cos(drift * 1.3) * 1.3);
        butterfly.rotation.set(-0.6, Math.cos(drift) * 0.8, 0);
        const flap = 0.25 + Math.abs(Math.sin(time * 9 + i)) * 1.1;
        wings[0].rotation.y = flap;
        wings[1].rotation.y = Math.PI - flap;
      }),
  };
}

function ring(count: number, radius: number): Array<[number, number]> {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

function uncolored(spots: Spot[]): Spot[] {
  return spots.map((spot) => ({ ...spot, color: undefined }));
}

function pickPetal(rng: Rng): number {
  return PETAL_COLORS[Math.floor(rng() * PETAL_COLORS.length)];
}
