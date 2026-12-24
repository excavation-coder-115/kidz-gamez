import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { createRandom } from './bots';
import { createDecals, createRibbon, createTerrain, createWater } from './course-mesh';
import { ball, box, cylinder, instances, mergeParts, part, toyMesh, type Placement } from './mesh-kit';
import { PODIUM, roadsideHeight, sampleTrack, createTrackPoint, STREAM, terrainAt, TRACK_LENGTH, trackToWorld } from './track';

const CANDY = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.bubblegum, PALETTE.plum, PALETTE.white];
const SKIN = [0xffd9b3, 0xe8b48a, 0xb97a4c, 0x7d4b2c];
const STANDS = [
  { s: -14, n: -24 },
  { s: 14, n: -24 },
];
const point = createTrackPoint();

export interface Scenery {
  group: THREE.Group;
  update(dt: number, excitement: number): void;
}

export function createScenery(): Scenery {
  const group = new THREE.Group();
  const random = createRandom(7);
  group.add(createTerrain(), createRibbon(), createDecals(), createWater());
  group.add(...createTrees(random), ...createCornerProps(), ...createFlags(), createEdgeMarkers(), createBunting());
  group.add(createHorizon(random), createClouds(random), createPodium(), ...createStands());
  group.add(createArch(0, 'MX MINI', PALETTE.tomato), createArch(488, 'BIG JUMP!', PALETTE.teal));
  const crowd = createCrowd(random);
  const balloons = [createBalloon(PALETTE.tomato, 30, 34, -8), createBalloon(PALETTE.plum, -62, 46, 40)];
  group.add(...crowd, ...balloons);

  let time = 0;
  return {
    group,
    update(dt, excitement) {
      time += dt;
      crowd.forEach((people, i) => {
        const phase = Math.floor(i / 2);
        people.position.y = Math.abs(Math.sin(time * (3 + excitement * 4) + phase * 2.1)) * (0.15 + excitement * 0.5);
      });
      balloons.forEach((balloon, i) => {
        balloon.position.y = balloon.userData.height + Math.sin(time * 0.4 + i * 2) * 2;
        balloon.rotation.y = time * 0.1;
      });
    },
  };
}

function beside(s: number, n: number, extra: Partial<Placement> = {}): Placement {
  const y = roadsideHeight(s, n);
  const spot = trackToWorld(s, n, 0, { x: 0, y: 0, z: 0 });
  sampleTrack(s, point);
  return { ...spot, y, heading: Math.atan2(point.tx, point.tz), ...extra };
}

function isClear(x: number, z: number, distance: number): boolean {
  if (distance < 21 || Math.hypot(x - PODIUM.x, z - PODIUM.z) < PODIUM.radius + 6) return false;
  if (Math.abs(x - STREAM.x) < STREAM.halfWidth + 6 && z > STREAM.fromZ) return false;
  // The camera on the podium looks at the start line through this gap.
  const nearStands = Math.abs(x + 24) < 42 && z < -56;
  return !nearStands;
}

function createTrees(random: () => number): THREE.InstancedMesh[] {
  const pines: Placement[] = [];
  const rounds: Placement[] = [];
  for (let i = 0; i < 520 && pines.length + rounds.length < 210; i += 1) {
    const x = (random() - 0.5) * 300;
    const z = 22 + (random() - 0.5) * 280;
    const { height, distance } = terrainAt(x, z);
    if (!isClear(x, z, distance)) continue;
    const color = new THREE.Color(0xffffff).multiplyScalar(0.8 + random() * 0.3).getHex();
    const tree = { x, y: height - 0.2, z, heading: random() * 6, scale: 0.8 + random() * 0.9, color };
    (random() < 0.55 ? pines : rounds).push(tree);
  }
  const trunk = () => part(cylinder(0.3, 0.42, 1.8, 6), 0x8f5c33, [0, 0.9, 0]);
  const pine = mergeParts([
    trunk(),
    part(new THREE.ConeGeometry(2, 2.6, 7), PALETTE.leaf, [0, 2.7, 0]),
    part(new THREE.ConeGeometry(1.6, 2.3, 7), 0x5cab48, [0, 4, 0]),
    part(new THREE.ConeGeometry(1.1, 2, 7), 0x6dbb52, [0, 5.3, 0]),
  ]);
  const round = mergeParts([
    trunk(),
    part(ball(1.7), 0x5fae3f, [0, 3.2, 0]),
    part(ball(1.1), 0x7cc653, [0.9, 4, 0.3]),
    part(ball(1), 0x6dba49, [-0.9, 3.7, -0.4]),
  ]);
  return [instances(pine, pines), instances(round, rounds)];
}

/** Tyre stacks and arrow boards wrap the outside of tight corners; hay bales fill in the rest. */
function createCornerProps(): THREE.InstancedMesh[] {
  const tyres: Placement[] = [];
  const bales: Placement[] = [];
  const arrows: Placement[] = [];
  for (let s = 0; s < TRACK_LENGTH; s += 3.2) {
    const { curvature } = sampleTrack(s, point);
    const outside = curvature > 0 ? -1 : 1;
    const tight = Math.abs(curvature) > 0.033;
    if (tight) tyres.push(beside(s, outside * 12, { color: tyres.length % 2 ? PALETTE.tomato : PALETTE.white }));
    else if (Math.abs(curvature) > 0.02) bales.push(beside(s, outside * 12.4));
    if (tight && Math.round(s / 3.2) % 4 === 0) {
      const board = beside(s, outside * 14.5);
      // Face the rider who is about to need the hint.
      board.heading = (board.heading ?? 0) + (outside > 0 ? 1 : -1) * 0.5;
      board.scale = 1;
      arrows.push({ ...board, color: outside > 0 ? PALETTE.teal : PALETTE.tomato });
    }
  }
  const ring = (y: number, color: number) => part(cylinder(0.75, 0.75, 0.42, 10), color, [0, y, 0]);
  const stack = mergeParts([ring(0.2, 0x4a4a55), ring(0.65, 0xffffff), ring(1.1, 0x4a4a55)]);
  const bale = mergeParts([
    part(box(1.2, 1, 2.6), 0xe9bd55, [0, 0.4, 0]),
    part(box(1.26, 1.06, 0.14), PALETTE.wood, [0, 0.4, 0.7]),
    part(box(1.26, 1.06, 0.14), PALETTE.wood, [0, 0.4, -0.7]),
  ]);
  const left = arrows.filter((arrow) => arrow.color === PALETTE.teal);
  const right = arrows.filter((arrow) => arrow.color === PALETTE.tomato);
  return [
    instances(stack, tyres),
    instances(bale, bales),
    instances(arrowBoard(PALETTE.tomato, 1), left.map((entry) => ({ ...entry, color: undefined }))),
    instances(arrowBoard(PALETTE.tomato, -1), right.map((entry) => ({ ...entry, color: undefined }))),
  ];
}

/** `side` is +1 for an arrow pointing to the rider's left (local +X). */
function arrowBoard(color: number, side: number): THREE.BufferGeometry {
  const parts = [
    part(box(3.4, 1.8, 0.15), PALETTE.white, [0, 2.4, 0]),
    part(box(0.16, 2, 0.16), PALETTE.ink, [1.2, 0.8, 0.1]),
    part(box(0.16, 2, 0.16), PALETTE.ink, [-1.2, 0.8, 0.1]),
  ];
  for (const x of [-0.7, 0.45]) {
    parts.push(
      part(box(1.05, 0.36, 0.1), color, [side * x, 2.7, -0.1], [0, 0, side * -0.85]),
      part(box(1.05, 0.36, 0.1), color, [side * x, 2.1, -0.1], [0, 0, side * 0.85]),
    );
  }
  return mergeParts(parts);
}

function createFlags(): THREE.InstancedMesh[] {
  const spots: Placement[] = [];
  const add = (from: number, to: number, step: number) => {
    for (let s = from; s < to; s += step) {
      for (const n of [-13, 13]) spots.push(beside(s, n, { color: CANDY[spots.length % 5] }));
    }
  };
  add(-40, 76, 12);
  add(196, 232, 12);
  add(326, 380, 13);
  add(470, 498, 9);
  add(536, 575, 12);
  add(646, 690, 11);
  const pole = part(cylinder(0.08, 0.1, 5, 6), PALETTE.white, [0, 2.5, 0]);
  const cloth = mergeParts([
    part(box(0.06, 2.2, 1), PALETTE.white, [0, 3.7, -0.55]),
    part(box(0.06, 1.7, 0.4), PALETTE.white, [0, 3.9, -1.2]),
  ]);
  return [
    instances(pole, spots.map((spot) => ({ ...spot, color: undefined })), { shadow: false }),
    instances(cloth, spots),
  ];
}

/** Bright pegs mark where fast dirt ends, so the track edge reads at speed. */
function createEdgeMarkers(): THREE.InstancedMesh {
  const pegs: Placement[] = [];
  for (let s = 0; s < TRACK_LENGTH; s += 6) {
    for (const n of [-10.7, 10.7]) pegs.push(beside(s, n, { color: Math.round(s / 6) % 2 ? PALETTE.tomato : PALETTE.white }));
  }
  return instances(part(new THREE.ConeGeometry(0.28, 0.9, 6), 0xffffff, [0, 0.4, 0]), pegs, { shadow: false });
}

function createBunting(): THREE.InstancedMesh {
  const flags: Placement[] = [];
  for (const s of [22, 330, 560, 772]) {
    const height = Math.max(roadsideHeight(s, -13), roadsideHeight(s, 13)) + 6.2;
    for (let i = 0; i <= 26; i += 1) {
      const n = i - 13;
      const place = beside(s, n, { color: CANDY[i % 5] });
      flags.push({ ...place, y: height - 1.8 * (1 - (n / 13) ** 2) });
    }
  }
  const flag = part(new THREE.ConeGeometry(0.45, 1, 3), 0xffffff, [0, 0, 0], [Math.PI, 0, 0]);
  flag.scale(1, 1, 0.15);
  return instances(flag, flags, { shadow: false });
}

function createArch(s: number, text: string, color: number): THREE.Group {
  const place = beside(s, 0);
  const base = Math.min(roadsideHeight(s, -11.6), roadsideHeight(s, 11.6)) - place.y;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) {
      parts.push(part(box(1.3, 1.6, 1.3), i % 2 ? PALETTE.white : color, [side * 11.6, base + 0.8 + i * 1.6, 0]));
    }
  }
  parts.push(part(box(25, 0.5, 1.5), PALETTE.ink, [0, base + 8.2, 0]));
  parts.push(part(box(25, 0.5, 1.5), PALETTE.ink, [0, base + 11, 0]));
  const arch = new THREE.Group();
  arch.add(toyMesh(parts));
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 2.5),
    new THREE.MeshStandardMaterial({ map: textTexture(text, color), roughness: 0.8 }),
  );
  // Text faces riders coming towards the arch.
  banner.position.set(0, base + 9.6, -0.6);
  banner.rotation.y = Math.PI;
  const back = banner.clone();
  back.position.z = 0.6;
  back.rotation.set(0, 0, 0);
  arch.add(banner, back);
  arch.position.set(place.x, place.y, place.z);
  arch.rotation.y = place.heading ?? 0;
  return arch;
}

function textTexture(text: string, color: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 108;
  const pen = canvas.getContext('2d');
  if (pen) {
    pen.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    pen.fillRect(0, 0, 1024, 108);
    for (let i = 0; i < 6; i += 1) {
      for (const x of [i * 36, 1024 - 36 - i * 36]) {
        pen.fillStyle = i % 2 ? '#26304f' : '#ffffff';
        pen.fillRect(x, 0, 36, 54);
        pen.fillStyle = i % 2 ? '#ffffff' : '#26304f';
        pen.fillRect(x, 54, 36, 54);
      }
    }
    pen.fillStyle = '#fff';
    pen.font = "86px 'Lilita One', sans-serif";
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(text, 512, 58);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createStands(): THREE.Mesh[] {
  return STANDS.map(({ s, n }) => {
    const place = beside(s, n);
    const parts = [0, 1, 2, 3].map((row) =>
      part(box(2, 1 + row, 22), row % 2 ? PALETTE.cream : PALETTE.sand, [row * 2, (1 + row) / 2 - 0.3, 0]),
    );
    parts.push(part(box(10, 0.3, 24), PALETTE.tomato, [3.4, 8.4, 0], [0, 0, -0.14]));
    for (const z of [-11, 0, 11]) parts.push(part(box(0.3, 9, 0.3), PALETTE.white, [7.4, 4.2, z]));
    const stand = toyMesh(parts);
    stand.position.set(place.x, place.y, place.z);
    stand.rotation.y = place.heading ?? 0;
    return stand;
  });
}

/** Three groups that bounce out of step; each is a body mesh and a head mesh. */
function createCrowd(random: () => number): THREE.InstancedMesh[] {
  const groups: Placement[][] = [[], [], []];
  const add = (place: Placement) => groups[Math.floor(random() * 3)].push(place);
  for (const stand of STANDS) {
    for (let row = 0; row < 4; row += 1) {
      for (let seat = 0; seat < 12; seat += 1) {
        if (random() < 0.15) continue;
        // Rows climb away from the track, matching the steps in createStands.
        const s = stand.s - 10 + seat * 1.8 + random() * 0.4;
        const place = beside(stand.s, stand.n);
        const facing = place.heading ?? 0;
        const across = row * 2;
        const along = s - stand.s;
        add({
          x: place.x + Math.cos(facing) * across + Math.sin(facing) * along,
          y: place.y + 0.7 + row,
          z: place.z - Math.sin(facing) * across + Math.cos(facing) * along,
          heading: facing - Math.PI / 2,
        });
      }
    }
  }
  const fans: Array<[from: number, to: number, n: number]> = [
    [208, 232, 16], [270, 306, 17], [408, 436, -17], [488, 504, -16], [540, 566, -16], [540, 560, 16], [664, 684, -16], [722, 742, -16],
  ];
  for (const [from, to, n] of fans) {
    for (let s = from; s < to; s += 1.7) {
      const place = beside(s, n + (random() - 0.5) * 2.4);
      add({ ...place, heading: (place.heading ?? 0) + (n > 0 ? Math.PI / 2 : -Math.PI / 2) });
    }
  }
  const body = mergeParts([
    part(cylinder(0.32, 0.45, 1, 7), 0xffffff, [0, 0.6, 0]),
    part(box(0.16, 0.8, 0.16), 0xffffff, [0.5, 1.3, 0], [0, 0, -0.35]),
    part(box(0.16, 0.8, 0.16), 0xffffff, [-0.5, 1.3, 0], [0, 0, 0.35]),
  ]);
  const head = part(ball(0.34), 0xffffff, [0, 1.42, 0]);
  return groups.flatMap((places) => [
    instances(body, places.map((place) => ({ ...place, color: CANDY[Math.floor(random() * CANDY.length)] }))),
    instances(head, places.map((place) => ({ ...place, color: SKIN[Math.floor(random() * SKIN.length)] })), { shadow: false }),
  ]);
}

function createHorizon(random: () => number): THREE.InstancedMesh {
  const hills: Placement[] = [];
  const greens = [0x7dbb5a, 0x69ab5d, 0x8fc46a, 0x7fb7a0];
  for (let i = 0; i < 34; i += 1) {
    const angle = (i / 34) * Math.PI * 2;
    const radius = 178 + random() * 45;
    hills.push({
      x: Math.cos(angle) * radius,
      y: -4,
      z: 22 + Math.sin(angle) * radius,
      heading: random() * 6,
      scale: 0.7 + random() * 0.8,
      color: greens[i % greens.length],
    });
  }
  const mountain = mergeParts([
    part(new THREE.ConeGeometry(34, 40, 7), 0xffffff, [0, 18, 0]),
    part(new THREE.ConeGeometry(26, 24, 6), 0xf0f0f0, [22, 10, 6]),
  ]);
  return instances(mountain, hills, { shadow: false });
}

function createClouds(random: () => number): THREE.InstancedMesh {
  const puffs = mergeParts([
    part(ball(5), PALETTE.white, [0, 0, 0]),
    part(ball(3.8), PALETTE.white, [5, -0.8, 0.5]),
    part(ball(3.4), PALETTE.white, [-5, -1, -0.5]),
  ]);
  const clouds = Array.from({ length: 14 }, (_, i) => ({
    x: Math.cos(i * 1.9) * (60 + random() * 120),
    y: 62 + random() * 22,
    z: 22 + Math.sin(i * 1.9) * (60 + random() * 120),
    heading: random() * 6,
    scale: 0.8 + random() * 0.9,
  }));
  const material = new THREE.MeshBasicMaterial({ color: PALETTE.white, fog: false });
  return instances(puffs, clouds, { shadow: false, material });
}

function createBalloon(color: number, x: number, height: number, z: number): THREE.Mesh {
  const balloon = toyMesh([
    part(ball(5, 2), color, [0, 6, 0]),
    part(cylinder(5.02, 5.02, 1.4, 16), PALETTE.cream, [0, 6, 0]),
    part(cylinder(2.6, 0.9, 3.4, 10), color, [0, 1.2, 0]),
    part(box(1.8, 1.4, 1.8), PALETTE.wood, [0, -2.4, 0]),
    part(box(0.08, 2, 0.08), PALETTE.ink, [0.7, -0.9, 0.7]),
    part(box(0.08, 2, 0.08), PALETTE.ink, [-0.7, -0.9, -0.7]),
  ]);
  balloon.userData.height = height;
  balloon.position.set(x, height, z);
  balloon.castShadow = false;
  return balloon;
}

/** Steps for 1st, 2nd and 3rd, left to right offset and top height in world units. */
export const PODIUM_STEPS = [
  { x: 0, height: 2.6 },
  { x: -4.2, height: 1.7 },
  { x: 4.2, height: 1 },
];

function createPodium(): THREE.Mesh {
  const colors = [PALETTE.mustard, 0xd5dbe8, 0xd98d52];
  const parts = PODIUM_STEPS.flatMap(({ x, height }, i) => [
    part(box(4, height, 4.6), PALETTE.cream, [x, height / 2, 0]),
    part(box(4.1, 0.3, 4.7), colors[i], [x, height - 0.1, 0]),
    // Pips instead of numerals: one for first, two for second, three for third.
    ...Array.from({ length: i + 1 }, (_, pip) =>
      part(ball(0.24), colors[i], [x + (pip - i / 2) * 0.7, height / 2, 2.32]),
    ),
  ]);
  parts.push(part(cylinder(8.6, 9, 0.5, 20), PALETTE.teal, [0, -0.1, 0]));
  const podium = toyMesh(parts);
  podium.position.set(PODIUM.x, PODIUM.y, PODIUM.z);
  return podium;
}
