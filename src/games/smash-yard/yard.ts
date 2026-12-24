import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../../engine/palette';
import { BALL_RADIUS, RAMP } from './toys';

type Vec3 = [number, number, number];

/** Collects coloured primitives and bakes them into one mesh, so a busy backdrop costs one draw call. */
class ToyBuilder {
  private readonly pieces: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();
  private readonly dummy = new THREE.Object3D();

  add(geometry: THREE.BufferGeometry, color: number, at: Vec3, turn: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): this {
    this.dummy.position.set(...at);
    this.dummy.rotation.set(...turn);
    this.dummy.scale.set(...scale);
    this.dummy.updateMatrix();
    const piece = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geometry.dispose();
    piece.deleteAttribute('uv');
    piece.applyMatrix4(this.dummy.matrix);
    this.color.set(color);
    const count = piece.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) this.color.toArray(colors, i * 3);
    piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.pieces.push(piece);
    return this;
  }

  build(castShadow = true): THREE.Mesh {
    const geometry = mergeGeometries(this.pieces);
    this.pieces.forEach((piece) => piece.dispose());
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, flatShading: true }),
    );
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 14) => new THREE.CylinderGeometry(top, bottom, h, sides);
const ball = (radius: number) => new THREE.IcosahedronGeometry(radius, 2);

export function buildYard(half: number): THREE.Group {
  const yard = new THREE.Group();
  yard.add(buildGround(half), buildFence(half), buildRamp(), buildGiantToys(half), buildHorizon());
  return yard;
}

function buildGround(half: number): THREE.Object3D {
  const ground = new THREE.Group();
  const flat = (geometry: THREE.BufferGeometry, color: number, y: number) => {
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    mesh.position.y = y;
    mesh.receiveShadow = true;
    ground.add(mesh);
  };
  flat(new THREE.CircleGeometry(230, 48), PALETTE.grass, -0.12);
  flat(new THREE.PlaneGeometry(half * 2 + 1, half * 2 + 1), PALETTE.sand, 0);

  // Raked arcs and buried toys give the sand scale and make speed readable.
  const sand = new ToyBuilder();
  const rakes: Array<[number, number, number]> = [[-20, 24, 0.4], [22, -20, 2.2], [6, 22, 3.6], [-24, -4, 5.1], [25, 8, 1.2], [-6, -16, 4.2]];
  for (const [x, z, turn] of rakes) {
    for (let i = 0; i < 4; i += 1) {
      sand.add(new THREE.TorusGeometry(3 + i * 0.8, 0.1, 3, 18, 1.7), 0xe3bd7c, [x, 0, z], [Math.PI / 2, 0, turn]);
    }
  }
  const pebbles = [PALETTE.tomato, PALETTE.teal, PALETTE.bubblegum, PALETTE.cream];
  for (let i = 0; i < 60; i += 1) {
    // Golden-angle spread: even, unordered and the same every time.
    const reach = Math.sqrt((i + 0.5) / 60) * (half + 6);
    const x = Math.cos(i * 2.4) * reach;
    const z = Math.sin(i * 2.4) * reach;
    if (Math.max(Math.abs(x), Math.abs(z)) > half - 1) continue;
    sand.add(cylinder(0.28, 0.34, 0.08, 6), i % 3 ? 0xe3bd7c : pebbles[i % 4], [x, 0.03, z]);
  }
  ground.add(sand.build(false));
  return ground;
}

function buildFence(half: number): THREE.Object3D {
  const fence = new ToyBuilder();
  const spacing = 2.2;
  const count = Math.round((half * 2) / spacing);
  const caps = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.cream];
  const edge = half + 0.4;
  for (let i = 0; i <= count; i += 1) {
    const along = -half + (i / count) * half * 2;
    const height = i % 2 ? 1.7 : 1.95;
    const color = caps[i % caps.length];
    for (const side of [-edge, edge]) {
      fence.add(box(1.5, height, 0.4), color, [along, height / 2, side]);
      fence.add(cylinder(0.75, 0.75, 0.4, 10), color, [along, height, side], [Math.PI / 2, 0, 0]);
      fence.add(box(0.4, height, 1.5), color, [side, height / 2, along]);
      fence.add(cylinder(0.75, 0.75, 0.4, 10), color, [side, height, along], [Math.PI / 2, 0, Math.PI / 2]);
    }
  }
  for (const side of [-edge, edge]) {
    for (const y of [0.55, 1.35]) {
      fence.add(box(half * 2 + 1.4, 0.3, 0.75), PALETTE.wood, [0, y, side]);
      fence.add(box(0.75, 0.3, half * 2 + 1.4), PALETTE.wood, [side, y, 0]);
    }
  }
  return fence.build();
}

function buildRamp(): THREE.Object3D {
  const { x, z, halfLength, halfWidth, height, run, sideRun } = RAMP;
  const topL = halfLength - run;
  const topW = halfWidth - sideRun;
  const base: Vec3[] = [[-halfWidth, 0, -halfLength], [halfWidth, 0, -halfLength], [halfWidth, 0, halfLength], [-halfWidth, 0, halfLength]];
  const top: Vec3[] = [[-topW, height, -topL], [topW, height, -topL], [topW, height, topL], [-topW, height, topL]];
  const positions: number[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < 4; i += 1) {
    const next = (i + 1) % 4;
    quad(base[next], base[i], top[i], top[next]);
  }
  quad(top[3], top[2], top[1], top[0]);
  const wedge = new THREE.BufferGeometry();
  wedge.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  wedge.computeVertexNormals();
  wedge.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));

  const ramp = new ToyBuilder().add(wedge, 0x3c8dff, [x, 0.02, z]);
  // Chevrons on both slopes point at the jump.
  const tilt = Math.atan2(height, run);
  for (const end of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      const travelled = (i + 0.7) / 3.4;
      const along = end * (halfLength - run * travelled);
      for (const side of [-1, 1]) {
        ramp.add(box(1.7, 0.08, 0.5), PALETTE.mustard, [x + side * 0.62, height * travelled + 0.05, z + along], [end * tilt, side * end * 0.55, 0]);
      }
    }
  }
  return ramp.build();
}

function buildGiantToys(half: number): THREE.Object3D {
  const toys = new ToyBuilder();
  const near = half + 12;

  // Rubber duck
  const duck: Vec3 = [-near - 2, 0, 14];
  toys
    .add(ball(6), PALETTE.mustard, [duck[0], 5, duck[2]], [0, 0, 0], [1.25, 0.85, 1])
    .add(ball(3.6), PALETTE.mustard, [duck[0] + 4.2, 11.5, duck[2]])
    .add(new THREE.ConeGeometry(1.6, 3, 8), PALETTE.tomato, [duck[0] + 8.4, 11.2, duck[2]], [0, 0, -Math.PI / 2], [1, 1, 1.4])
    .add(new THREE.ConeGeometry(2.4, 4, 7), PALETTE.mustard, [duck[0] - 7, 8, duck[2]], [0, 0, 0.8]);
  for (const side of [-1, 1]) toys.add(ball(0.6), PALETTE.ink, [duck[0] + 6.8, 12.8, duck[2] + side * 1.9]);

  // Stacking rings
  const rings: Vec3 = [near + 1, 0, 20];
  const ringColors = [PALETTE.tomato, PALETTE.mustard, PALETTE.grass, PALETTE.teal, PALETTE.plum];
  toys.add(cylinder(0.9, 1.2, 15), PALETTE.cream, [rings[0], 7.5, rings[2]]);
  ringColors.forEach((color, i) => {
    toys.add(new THREE.TorusGeometry(4.6 - i * 0.65, 1.45, 8, 18), color, [rings[0], 1.5 + i * 2.6, rings[2]], [Math.PI / 2, 0, 0]);
  });
  toys.add(ball(1.8), PALETTE.tomato, [rings[0], 16, rings[2]]);

  // Bucket and spade
  const bucket: Vec3 = [near + 1, 0, -14];
  toys
    .add(cylinder(6, 4.4, 9, 16), PALETTE.teal, [bucket[0], 4.5, bucket[2]])
    .add(new THREE.TorusGeometry(6, 0.55, 6, 20), PALETTE.cream, [bucket[0], 9, bucket[2]], [Math.PI / 2, 0, 0])
    .add(new THREE.TorusGeometry(5.8, 0.35, 6, 18, Math.PI), PALETTE.mustard, [bucket[0], 9, bucket[2]], [0.5, Math.PI / 2, 0])
    .add(cylinder(5.6, 5.6, 0.5, 16), PALETTE.sand, [bucket[0], 8.4, bucket[2]])
    .add(cylinder(0.6, 0.6, 11, 8), PALETTE.tomato, [bucket[0] + 1, 7, bucket[2] + 11], [0.25, 0, 0])
    .add(box(4.4, 4, 0.7), PALETTE.tomato, [bucket[0] + 1, 1.2, bucket[2] + 9.6], [0.25, 0, 0]);

  // Crayons leaning in a row
  const crayons = [PALETTE.tomato, 0x3c8dff, PALETTE.mustard, PALETTE.plum, PALETTE.grass];
  crayons.forEach((color, i) => {
    const at: Vec3 = [-22 + i * 5.5, 0, near + 2];
    const height = 12 + (i % 3) * 2;
    toys
      .add(cylinder(1.7, 1.7, height, 10), color, [at[0], height / 2, at[2]])
      .add(cylinder(1.75, 1.75, height * 0.55, 10), PALETTE.cream, [at[0], height * 0.45, at[2]])
      .add(new THREE.ConeGeometry(1.4, 3, 10), color, [at[0], height + 1.5, at[2]]);
  });

  // Teddy
  const bear: Vec3 = [16, 0, near + 4];
  const fur = 0xb9753f;
  toys
    .add(ball(6), fur, [bear[0], 5.5, bear[2]], [0, 0, 0], [1, 1.05, 0.9])
    .add(ball(3.6), PALETTE.sand, [bear[0], 5.2, bear[2] - 3], [0, 0, 0], [1, 1.1, 0.8])
    .add(ball(4.6), fur, [bear[0], 14, bear[2] - 0.5])
    .add(ball(1.9), PALETTE.sand, [bear[0], 13, bear[2] - 4.2])
    .add(ball(0.75), PALETTE.ink, [bear[0], 13.8, bear[2] - 5.9]);
  for (const side of [-1, 1]) {
    toys
      .add(ball(1.7), fur, [bear[0] + side * 3.6, 17.8, bear[2]])
      .add(ball(0.6), PALETTE.ink, [bear[0] + side * 1.9, 15.2, bear[2] - 4.4])
      .add(ball(2.3), fur, [bear[0] + side * 6, 7.5, bear[2] - 2], [0, 0, side * 0.6], [0.9, 1.6, 0.9])
      .add(ball(2.6), fur, [bear[0] + side * 4.2, 1.9, bear[2] - 5], [0, 0, 0], [0.9, 0.9, 1.3]);
  }

  // Wooden train, behind the start
  const train = -near - 2;
  const wagons = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.bubblegum];
  wagons.forEach((color, i) => {
    const x = 15 - i * 10.5;
    toys.add(box(9, 4, 5.4), color, [x, 3.6, train]);
    for (const wheelX of [-2.6, 2.6]) {
      toys.add(cylinder(1.6, 1.6, 6.4, 12), PALETTE.wood, [x + wheelX, 1.6, train], [Math.PI / 2, 0, 0]);
    }
    if (i > 0) toys.add(i % 2 ? ball(2.5) : box(4.5, 4.5, 4.5), PALETTE.cream, [x, i % 2 ? 7 : 7.6, train]);
  });
  toys
    .add(box(3.8, 5, 5), PALETTE.plum, [13, 8, train])
    .add(box(5, 0.8, 6), PALETTE.mustard, [13, 10.8, train])
    .add(cylinder(1, 0.8, 3.6), PALETTE.ink, [17.6, 7.2, train])
    .add(cylinder(1.6, 1, 1.2), PALETTE.ink, [17.6, 9.4, train]);
  return toys.build();
}

/** Soft hills, trees and clouds, so the garden goes on past the toys. */
function buildHorizon(): THREE.Object3D {
  const scenery = new ToyBuilder();
  for (let i = 0; i < 26; i += 1) {
    const angle = (i / 26) * Math.PI * 2;
    const distance = 118 + (i % 3) * 14;
    const x = Math.sin(angle) * distance;
    const z = Math.cos(angle) * distance;
    scenery.add(ball(24), i % 2 ? 0x7dbb46 : 0x97d25c, [x, -6, z], [0, angle, 0], [1.4, 0.65 + (i % 4) * 0.12, 1]);
  }
  for (let i = 0; i < 22; i += 1) {
    const angle = (i / 22) * Math.PI * 2 + 0.13;
    const distance = 72 + ((i * 7) % 5) * 5;
    const x = Math.sin(angle) * distance;
    const z = Math.cos(angle) * distance;
    const size = 1 + (i % 3) * 0.25;
    scenery
      .add(cylinder(0.9, 1.3, 6 * size, 7), PALETTE.dirt, [x, 3 * size, z])
      .add(ball(4.4 * size), i % 2 ? PALETTE.leaf : 0x6bb34a, [x, 9 * size, z])
      .add(ball(3 * size), 0x7cc455, [x + 2.6 * size, 11 * size, z + 1]);
  }
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2 + 0.3;
    const x = Math.sin(angle) * 145;
    const z = Math.cos(angle) * 145;
    const y = 46 + (i % 3) * 9;
    for (const [shift, size] of [[-8, 6], [0, 9], [9, 6.5]] as const) {
      scenery.add(ball(size), PALETTE.white, [x + Math.cos(angle) * shift, y, z - Math.sin(angle) * shift], [0, 0, 0], [1.2, 0.7, 1]);
    }
  }
  return scenery.build(false);
}

export function buildGiantBall(): THREE.Object3D {
  const stripes = new THREE.SphereGeometry(BALL_RADIUS, 24, 14).toNonIndexed();
  const palette = [PALETTE.tomato, PALETTE.white, PALETTE.mustard, PALETTE.white, 0x3c8dff, PALETTE.white].map((c) => new THREE.Color(c));
  const position = stripes.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 3) {
    const x = position.getX(i) + position.getX(i + 1) + position.getX(i + 2);
    const z = position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2);
    const segment = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 6 - 1e-6);
    for (let j = 0; j < 3; j += 1) palette[Math.max(0, segment) % 6].toArray(colors, (i + j) * 3);
  }
  stripes.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(stripes, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }));
  mesh.castShadow = true;
  return mesh;
}
