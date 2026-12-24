import * as THREE from 'three';
import type { GameManifestV1 } from '../contracts/arcade';
import { PALETTE } from '../engine/palette';
import { ModelKit } from './model-kit';

/** Local space: front is +Z, footprint 16 wide and 14 deep, origin on the ground in the middle. */
export interface LandmarkModel {
  parts: THREE.Object3D[];
  signColor: number;
  /** Called every frame with seconds since the lobby opened. */
  animate(time: number): void;
}

const LANDMARKS: Record<string, () => LandmarkModel> = {
  'mx-mini': createDirtJump,
  'smash-yard': createBlockTower,
  'critter-pop': createBurrow,
};

/** Games without their own model get a giant arcade machine. */
export function createGameModel(manifest: GameManifestV1): LandmarkModel {
  return (LANDMARKS[manifest.id] ?? (() => createArcadeMachine(manifest.id)))();
}

function extrude(points: Array<[number, number]>, depth: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), {
    depth,
    bevelEnabled: false,
  });
}

function createDirtJump(): LandmarkModel {
  const kit = new ModelKit();
  const takeOff: Array<[number, number]> = [[-8, 0], [-6.4, 0.7], [-4.6, 1.9], [-3, 3.6], [-2.2, 5], [-1.4, 5], [-0.9, 0]];
  const landing: Array<[number, number]> = [[1.2, 0], [1.9, 3.8], [2.8, 3.9], [5, 2.2], [8, 0]];
  kit.add(extrude(takeOff, 7), PALETTE.dirt, [0, 0, -6]);
  kit.add(extrude(landing, 7), PALETTE.dirt, [0, 0, -6]);
  kit.add(extrude(takeOff, 2.4), 0x96592b, [0, 0.05, -3.7], [0, 0, 0], [1, 1.02, 1]);
  kit.add(extrude(landing, 2.4), 0x96592b, [0, 0.05, -3.7], [0, 0, 0], [1, 1.02, 1]);

  for (let i = 0; i < 10; i += 1) {
    const color = i % 2 ? PALETTE.ink : PALETTE.white;
    for (const row of [0, 1]) {
      kit.box(1.3, 0.45, 0.4, row ? color : i % 2 ? PALETTE.white : PALETTE.ink, [-5.85 + i * 1.3, 7.1 + row * 0.45, 5.4]);
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      kit.add(new THREE.TorusGeometry(0.75, 0.36, 6, 12), i % 2 ? PALETTE.white : PALETTE.tomato, [side * 5.4, 0.4 + i * 0.7, 6], [Math.PI / 2, 0, 0]);
    }
    kit.box(2.4, 1.3, 1.3, PALETTE.mustard, [side * 3, 0.65, 5.6], [0, side * 0.2, 0]);
    kit.box(0.2, 1.36, 1.36, PALETTE.tomato, [side * 3, 0.66, 5.6], [0, side * 0.2, 0]);
  }

  const bike = createBike();
  return {
    parts: [kit.build(), bike],
    signColor: PALETTE.tomato,
    animate(time) {
      const cycle = (time % 2.8) / 2.8;
      const flight = Math.min(1, cycle / 0.75);
      // Rides up the ramp, sails over the gap and rolls away down the landing.
      const x = -7 + flight * 14;
      const ground = x < -1.8 ? rampHeight((x + 8) / 6) * 5 : x < 2 ? 0 : 3.9 * Math.max(0, 1 - (x - 2) / 6);
      const arc = x > -1.8 && x < 3 ? 5 + 2.2 * Math.sin(((x + 1.8) / 4.8) * Math.PI) - ((x + 1.8) / 4.8) * 1.4 : 0;
      bike.position.set(x, Math.max(ground, arc) + 0.55, -2.5);
      bike.rotation.z = x < -1.8 ? 0.35 + flight * 0.7 : x < 3 ? 0.7 - (x + 1.8) * 0.24 : -0.55;
      bike.scale.setScalar(cycle < 0.75 ? Math.min(1, cycle * 14) : Math.max(0.001, 1 - (cycle - 0.75) * 12));
    },
  };
}

function rampHeight(progress: number): number {
  return Math.max(0, progress) ** 1.7;
}

function createBike(): THREE.Object3D {
  const kit = new ModelKit();
  for (const x of [-0.95, 0.95]) {
    kit.add(new THREE.TorusGeometry(0.5, 0.18, 6, 14), 0x2b2b33, [x, 0, 0]);
    kit.tube(0.14, 0.14, 0.4, PALETTE.cream, [x, 0, 0], [Math.PI / 2, 0, 0], 8);
  }
  kit.box(1.5, 0.4, 0.4, PALETTE.teal, [0, 0.55, 0], [0, 0, 0.1]);
  kit.box(0.9, 0.16, 0.44, PALETTE.ink, [-0.55, 0.85, 0], [0, 0, -0.12]);
  kit.box(0.14, 1.2, 0.14, 0x9aa3b5, [0.85, 0.5, 0], [0, 0, 0.35]);
  kit.box(0.14, 0.14, 1.1, PALETTE.ink, [0.6, 1.12, 0]);
  kit.box(0.5, 0.9, 0.55, PALETTE.mustard, [-0.3, 1.35, 0], [0, 0, -0.35]);
  kit.ball(0.42, PALETTE.white, [0.05, 2, 0]);
  kit.box(0.2, 0.25, 0.6, PALETTE.ink, [0.4, 2, 0]);
  return kit.build();
}

function createBlockTower(): LandmarkModel {
  const colors = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.bubblegum, PALETTE.plum];
  const kit = new ModelKit();
  const block = (color: number, x: number, y: number, z: number, tilt = 0) => {
    kit.box(2.7, 2.7, 2.7, colors[color], [x, y, z], [0, tilt * 0.6, tilt]);
    kit.box(1.5, 1.5, 0.1, PALETTE.cream, [x, y, z + 1.36], [0, tilt * 0.6, tilt]);
  };
  [[0, -0.2], [1, 2.6], [2, 5.4]].forEach(([color, x]) => block(color, x, 1.35, -1.5));
  [[3, 1.1], [4, 3.9]].forEach(([color, x]) => block(color, x, 4.05, -1.5));
  block(1, 6.2, 1.4, 3.6, 0.35);
  block(4, 0.4, 1.5, 4.4, -0.5);

  // Wrecking crane.
  kit.box(3.4, 1.4, 4, PALETTE.ink, [-5.6, 0.7, -3]);
  kit.box(2.6, 2.4, 2.8, PALETTE.mustard, [-5.6, 2.4, -3]);
  kit.box(1.4, 1.2, 0.1, 0xbfeaf5, [-5.6, 2.9, -1.55]);
  kit.box(0.8, 12.5, 0.8, PALETTE.mustard, [-4.4, 8, -3.2], [0, 0, -0.32]);

  const teeter = new ModelKit();
  teeter.box(2.7, 2.7, 2.7, PALETTE.tomato, [0, 1.35, 0]);
  teeter.box(1.5, 1.5, 0.1, PALETTE.cream, [0, 1.35, 1.36]);
  teeter.box(2.7, 2.7, 2.7, PALETTE.teal, [0.4, 4.05, 0], [0, 0.3, 0]);
  teeter.box(2.7, 2.7, 2.7, PALETTE.bubblegum, [-0.1, 6.75, 0], [0, -0.2, 0]);
  const top = teeter.build();
  top.position.set(3.9, 5.4, -1.5);

  const wrecker = new ModelKit();
  wrecker.tube(0.1, 0.1, 8, PALETTE.ink, [0, -4, 0], [0, 0, 0], 6);
  wrecker.ball(1.5, 0x3a4468, [0, -8.6, 0]);
  const ball = wrecker.build();
  ball.position.set(-2.5, 13.8, -1.2);

  return {
    parts: [kit.build(), top, ball],
    signColor: PALETTE.plum,
    animate(time) {
      const swing = Math.sin(time * 1.7);
      ball.rotation.z = swing * 0.34;
      // The stack rocks away just after the ball reaches it, then settles back.
      top.rotation.z = -0.3 * Math.max(0, Math.sin(time * 1.7 - 0.7)) ** 2;
    },
  };
}

function createBurrow(): LandmarkModel {
  const kit = new ModelKit();
  kit.ball(1, PALETTE.leaf, [0, 0, -1.5], [7.6, 7, 5.4]);
  kit.ball(1, PALETTE.grass, [-1.6, 4.4, -2.2], [4, 3.4, 3.4]);
  kit.add(new THREE.CircleGeometry(2.7, 20), 0x3a2417, [0, 2.9, 4.05]);
  kit.add(new THREE.TorusGeometry(2.8, 0.55, 7, 16), PALETTE.dirt, [0, 2.9, 3.9]);
  for (const side of [-1, 1]) {
    kit.add(new THREE.ConeGeometry(2, 1.5, 12), PALETTE.dirt, [side * 5.6, 0.7, 4.4]);
    kit.tube(0.3, 0.35, 1.4, PALETTE.cream, [side * 3.6, 0.7, 5.6], [0, 0, 0], 8);
    kit.ball(1, side > 0 ? PALETTE.tomato : PALETTE.bubblegum, [side * 3.6, 1.4, 5.6], [1, 0.65, 1]);
  }

  const star = createCritter(PALETTE.bubblegum, 1.75);
  const small = [createCritter(PALETTE.mustard, 0.85), createCritter(PALETTE.teal, 0.85)];
  small[0].position.set(-5.6, 0, 4.4);
  small[1].position.set(5.6, 0, 4.4);
  return {
    parts: [kit.build(), star, ...small],
    signColor: PALETTE.teal,
    animate(time) {
      const peek = Math.min(1, Math.max(0, Math.sin(time * 0.9) * 1.6 + 0.9));
      star.position.set(Math.sin(time * 1.8) * 0.25, 2.3, 2 + peek * 2.9);
      star.rotation.z = Math.sin(time * 2.4) * 0.12;
      small.forEach((critter, i) => {
        critter.position.y = 0.4 + Math.min(1, Math.max(0, Math.sin(time * 1.3 + i * 2.4) * 2)) * 1.6;
        critter.rotation.y = Math.sin(time + i) * 0.4;
      });
    },
  };
}

function createCritter(color: number, size: number): THREE.Object3D {
  const kit = new ModelKit();
  const scaled = (x: number, y: number, z: number): [number, number, number] => [x * size, y * size, z * size];
  kit.ball(size, color, [0, 0, 0], [1, 1.05, 0.95]);
  for (const side of [-1, 1]) {
    kit.ball(size * 0.36, color, scaled(side * 0.62, 0.95, 0));
    kit.ball(size * 0.2, PALETTE.cream, scaled(side * 0.62, 0.95, 0.25));
    kit.ball(size * 0.25, PALETTE.white, scaled(side * 0.36, 0.28, 0.82));
    kit.ball(size * 0.14, PALETTE.ink, scaled(side * 0.36, 0.28, 1.02));
  }
  kit.ball(size * 0.36, PALETTE.cream, scaled(0, -0.18, 0.86), [1.2, 0.8, 0.7]);
  kit.ball(size * 0.13, PALETTE.ink, scaled(0, -0.05, 1.12));
  kit.box(size * 0.24, size * 0.2, size * 0.08, PALETTE.white, scaled(0, -0.44, 1.02));
  return kit.build();
}

export function createGarageModel(): LandmarkModel {
  const kit = new ModelKit();
  const wall = PALETTE.cream;
  kit.box(16, 7.6, 0.8, wall, [0, 3.8, -6.6]);
  for (const side of [-1, 1]) {
    kit.box(0.8, 7.6, 13.4, wall, [side * 7.6, 3.8, 0]);
    kit.box(3.4, 7.6, 0.8, wall, [side * 6.2, 3.8, 6.6]);
    kit.box(0.5, 6, 0.3, PALETTE.tomato, [side * 4.5, 3, 7.1]);
    kit.box(1.6, 1.6, 0.2, 0xbfeaf5, [side * 6.4, 3.6, 7]);
  }
  kit.box(9.2, 1.8, 0.8, wall, [0, 6.7, 6.6]);
  // Rolled-up door.
  kit.tube(0.45, 0.45, 9, 0x9aa3b5, [0, 6.1, 6], [0, 0, Math.PI / 2]);
  kit.box(17.4, 0.8, 14.8, PALETTE.teal, [0, 7.9, 0]);
  kit.box(13, 1.4, 10, PALETTE.teal, [0, 8.8, -1]);
  for (let i = 0; i < 9; i += 1) {
    kit.box(1.9, 0.25, 2, i % 2 ? PALETTE.white : PALETTE.tomato, [-7.6 + i * 1.9, 7, 7.9], [0.45, 0, 0]);
  }
  kit.box(14.6, 0.05, 13.4, 0x9aa3b5, [0, 0.02, 0]);
  for (let i = 0; i < 24; i += 1) {
    const x = (i % 4) - 1.5;
    const z = Math.floor(i / 4);
    kit.box(2.2, 0.06, 2.2, (i + z) % 2 ? PALETTE.white : 0xbfc7da, [x * 2.2, 0.05, -4.6 + z * 2.2]);
  }
  // Workbench, tool board and tyres.
  kit.box(7, 1.6, 1.4, PALETTE.wood, [0, 0.8, -5.4]);
  kit.box(6, 2.2, 0.2, PALETTE.mustard, [0, 3.6, -6.1]);
  [PALETTE.tomato, PALETTE.ink, PALETTE.teal, PALETTE.plum].forEach((color, i) => {
    kit.box(0.35, 1.4, 0.2, color, [-2 + i * 1.35, 3.6, -5.95], [0, 0, i % 2 ? 0.3 : -0.2]);
  });
  for (let i = 0; i < 3; i += 1) {
    kit.add(new THREE.TorusGeometry(0.7, 0.34, 6, 12), 0x2b2b33, [6.6, 0.4 + i * 0.66, 8.2], [Math.PI / 2, 0, 0]);
  }

  const cog = new ModelKit();
  cog.add(new THREE.TorusGeometry(1.7, 0.55, 6, 16), PALETTE.mustard);
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    cog.box(0.9, 0.9, 1, PALETTE.mustard, [Math.sin(angle) * 2.4, Math.cos(angle) * 2.4, 0], [0, 0, -angle]);
  }
  const spinner = cog.build();
  spinner.position.set(0, 12, -1);

  return {
    parts: [kit.build(), spinner],
    signColor: PALETTE.tomato,
    animate(time) {
      spinner.rotation.z = time * 0.5;
    },
  };
}

function createArcadeMachine(id: string): LandmarkModel {
  const colors = [PALETTE.plum, PALETTE.teal, PALETTE.tomato, PALETTE.bubblegum, PALETTE.mustard];
  const hash = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const main = colors[hash % colors.length];
  const accent = colors[(hash + 2) % colors.length];

  const profile: Array<[number, number]> = [[-5, 0], [5, 0], [5.6, 3], [3, 3.8], [1.6, 7.6], [3, 8.4], [-5, 8.4]];
  const kit = new ModelKit();
  kit.add(extrude(profile, 11), main, [5.5, 0, 0], [0, -Math.PI / 2, 0]);
  kit.add(extrude(profile, 0.6), accent, [6.1, 0, 0], [0, -Math.PI / 2, 0], [1.02, 1.02, 1]);
  kit.add(extrude(profile, 0.6), accent, [-5.5, 0, 0], [0, -Math.PI / 2, 0], [1.02, 1.02, 1]);
  kit.box(9, 3.6, 0.2, PALETTE.ink, [0, 5.7, 2.4], [-0.35, 0, 0]);
  kit.tube(0.18, 0.18, 1.6, PALETTE.ink, [-3, 4.2, 4.4], [0.2, 0, 0], 8);
  kit.ball(0.65, PALETTE.tomato, [-3, 5, 4.6]);
  [PALETTE.mustard, PALETTE.white, accent].forEach((color, i) => {
    kit.tube(0.55, 0.55, 0.5, color, [0.8 + i * 1.6, 3.6, 4.4], [0.28, 0, 0]);
  });

  const face = new ModelKit().box(1.1, 1.1, 0.2, PALETTE.mustard).build();
  return {
    parts: [kit.build(), face],
    signColor: main,
    animate(time) {
      face.position.set(Math.sin(time * 1.4) * 3.4, 5.7 + Math.abs(Math.sin(time * 4)) * 0.8 - 0.3, 2.75);
      face.rotation.set(-0.35, 0, time);
    },
  };
}
