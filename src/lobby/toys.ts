import * as THREE from 'three';
import type { ArcadeAudio } from '../engine/audio';
import type { ParticlePool } from '../engine/effects';
import { PALETTE } from '../engine/palette';
import type { CarState } from './car';
import type { CircleCollider, Collider } from './collision';
import { MUSHROOMS, PARK_RADIUS } from './layout';
import { ModelKit } from './model-kit';
import { createBalloons, createBalls, createCones, stepBall, stepBalloon, stepCone } from './toy-rules';

const BALLOON_COLORS = [PALETTE.tomato, PALETTE.mustard, PALETTE.teal, PALETTE.bubblegum, PALETTE.plum];

export interface Toys {
  meshes: THREE.Object3D[];
  update(car: CarState, dt: number): void;
  render(time: number, dt: number): void;
  squash(mushroom: CircleCollider): void;
}

export function createToys(colliders: readonly Collider[], particles: ParticlePool, audio: ArcadeAudio): Toys {
  const cones = createCones();
  const balls = createBalls();
  const balloons = createBalloons();
  const squashes = MUSHROOMS.map(() => 0);
  const spins = balls.map(() => new THREE.Quaternion());

  const coneMesh = createConeKit().buildInstanced(cones.length);
  const ballMesh = createBallMesh(balls.length);
  const balloonMesh = createBalloonMesh(balloons.length);
  const mushroomMesh = createMushroomKit().buildInstanced(MUSHROOMS.length);

  const dummy = new THREE.Object3D();
  const axis = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const burstAt = new THREE.Vector3();
  const place = (mesh: THREE.InstancedMesh, index: number) => {
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  };

  const renderCones = () => {
    cones.forEach((cone, i) => {
      dummy.position.set(cone.x, cone.y + Math.sin(cone.tilt) * 0.5, cone.z);
      axis.set(Math.cos(cone.tiltHeading), 0, -Math.sin(cone.tiltHeading));
      dummy.quaternion.setFromAxisAngle(axis, cone.tilt);
      dummy.scale.setScalar(cone.knocked ? 1 : popIn(cone.age));
      place(coneMesh, i);
    });
  };
  const renderBalls = (dt: number) => {
    balls.forEach((ball, i) => {
      const speed = Math.hypot(ball.vx, ball.vz);
      if (speed > 0.01) {
        axis.set(ball.vz / speed, 0, -ball.vx / speed);
        spins[i].premultiply(turn.setFromAxisAngle(axis, (speed * dt) / ball.radius));
      }
      dummy.position.set(ball.x, ball.y, ball.z);
      dummy.quaternion.copy(spins[i]);
      dummy.scale.setScalar(ball.radius);
      place(ballMesh, i);
    });
  };
  const renderBalloons = (time: number) => {
    balloons.forEach((balloon, i) => {
      dummy.position.set(balloon.x, balloon.y + Math.sin(time * 1.5 + i) * 0.2, balloon.z);
      dummy.rotation.set(0, i, Math.sin(time + i) * 0.08);
      dummy.scale.setScalar(balloon.popped ? 0.0001 : popIn(balloon.age));
      place(balloonMesh, i);
    });
  };
  const renderMushrooms = (dt: number) => {
    MUSHROOMS.forEach((mushroom, i) => {
      squashes[i] = Math.max(0, squashes[i] - dt * 1.8);
      const wobble = Math.sin(squashes[i] * 18) * squashes[i] * 0.35;
      dummy.position.set(mushroom.x, 0, mushroom.z);
      dummy.rotation.set(0, i, 0);
      dummy.scale.set(1 + wobble, 1 - wobble, 1 + wobble);
      place(mushroomMesh, i);
    });
  };

  const meshes = [coneMesh, ballMesh, balloonMesh, mushroomMesh];
  return {
    meshes,
    update(car, dt) {
      for (const cone of cones) {
        if (!stepCone(cone, car, PARK_RADIUS, dt)) continue;
        audio.play('tap');
      }
      for (const ball of balls) {
        if (stepBall(ball, car, colliders, PARK_RADIUS, dt)) audio.play('jump');
      }
      balloons.forEach((balloon, i) => {
        if (!stepBalloon(balloon, car, dt)) return;
        audio.play('pop');
        particles.burst(burstAt.set(balloon.x, balloon.y, balloon.z), {
          colors: [BALLOON_COLORS[i % BALLOON_COLORS.length], PALETTE.white],
          count: 18,
        });
      });
    },
    render(time, dt) {
      renderCones();
      renderBalls(dt);
      renderBalloons(time);
      renderMushrooms(dt);
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    },
    squash(mushroom) {
      squashes[MUSHROOMS.indexOf(mushroom)] = 1;
    },
  };
}

/** Scale for something that has just appeared: overshoots, then settles. */
function popIn(age: number): number {
  const t = Math.min(1, age / 0.4);
  return Math.max(0.0001, t * (1 + Math.sin(t * Math.PI) * 0.35));
}

function createConeKit(): ModelKit {
  return new ModelKit()
    .box(1.2, 0.16, 1.2, PALETTE.ink, [0, 0.08, 0])
    .tube(0.34, 0.48, 0.55, PALETTE.tomato, [0, 0.42, 0])
    .tube(0.22, 0.34, 0.45, PALETTE.white, [0, 0.9, 0])
    .tube(0.07, 0.22, 0.5, PALETTE.tomato, [0, 1.35, 0]);
}

function createMushroomKit(): ModelKit {
  const kit = new ModelKit()
    .tube(0.75, 0.95, 1.4, PALETTE.cream, [0, 0.7, 0])
    .add(new THREE.SphereGeometry(1.9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), PALETTE.tomato, [0, 1.2, 0], [0, 0, 0], [1, 0.85, 1])
    .tube(1.88, 1.5, 0.3, PALETTE.cream, [0, 1.1, 0], [0, 0, 0], 16);
  kit.ball(0.45, PALETTE.white, [0, 2.75, 0], [1, 0.4, 1]);
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2;
    kit.ball(0.36, PALETTE.white, [Math.sin(angle) * 1.45, 2.2, Math.cos(angle) * 1.45]);
  }
  return kit;
}

function createBallMesh(count: number): THREE.InstancedMesh {
  const kit = new ModelKit();
  const panels = [PALETTE.tomato, PALETTE.white, PALETTE.mustard, PALETTE.white, PALETTE.teal, PALETTE.white];
  const width = (Math.PI * 2) / panels.length;
  panels.forEach((color, i) => kit.add(new THREE.SphereGeometry(1, 4, 12, i * width, width), color));
  return kit.buildInstanced(count);
}

function createBalloonMesh(count: number): THREE.InstancedMesh {
  const mesh = new ModelKit()
    .ball(0.9, PALETTE.white, [0, 0, 0], [1, 1.15, 1])
    .add(new THREE.ConeGeometry(0.2, 0.3, 6), PALETTE.white, [0, -1.1, 0])
    .tube(0.03, 0.03, 1.2, PALETTE.white, [0, -1.8, 0], [0, 0, 0], 4)
    .buildInstanced(count);
  const color = new THREE.Color();
  for (let i = 0; i < count; i += 1) mesh.setColorAt(i, color.set(BALLOON_COLORS[i % BALLOON_COLORS.length]));
  return mesh;
}
