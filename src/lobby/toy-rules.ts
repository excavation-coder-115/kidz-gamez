import { CAR_RADIUS, groundHeight, type CarState } from './car';
import { resolveCollisions, type Collider } from './collision';

const GRAVITY = 20;
const CONE_RESET_SECONDS = 7;
const BALLOON_REFILL_SECONDS = 14;
/** Toys only come back when the vehicle is this far away, so nothing appears underneath it. */
const CLEAR_DISTANCE = 7;
const CONE_REACH = CAR_RADIUS + 0.4;

export interface Cone {
  homeX: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Radians tipped over, and the direction it tips in. */
  tilt: number;
  tiltHeading: number;
  knocked: boolean;
  age: number;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
}

export interface Balloon {
  x: number;
  y: number;
  z: number;
  popped: boolean;
  /** Seconds since it last popped or refilled. */
  age: number;
}

function coneTriangle(x: number, z: number, rows: number): Array<[number, number]> {
  const spots: Array<[number, number]> = [];
  for (let row = 0; row < rows; row += 1) {
    for (let i = 0; i <= row; i += 1) spots.push([x + (i - row / 2) * 1.9, z - row * 1.7]);
  }
  return spots;
}

const CONE_SPOTS: Array<[number, number]> = [
  ...coneTriangle(0, -12, 4),
  ...[34, 29, 24].flatMap((z): Array<[number, number]> => [
    [-5.5, z],
    [5.5, z],
  ]),
];

const BALL_SPOTS: Array<[number, number, number]> = [
  [-9, 20, 1.5],
  [12, 20, 1.3],
  [0, -26, 1.6],
  [-31, 9, 1.3],
  [31, 6, 1.5],
];

const BALLOON_SPOTS: Array<[number, number, number]> = [
  [-9, 27, 2],
  [9, 27, 2],
  [-15.6, -15, 4.6],
  [15.6, -15, 4.6],
  [-10.4, -1, 4.6],
  [10.4, -1, 4.6],
  [0, 8, 5],
  [-20, -24, 2],
  [20, -24, 2],
  [0, -33, 2],
  [-36, 14, 2],
  [37, 14, 2],
];

export function createCones(): Cone[] {
  return CONE_SPOTS.map(([homeX, homeZ]) => {
    const cone = { homeX, homeZ, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tilt: 0, tiltHeading: 0, knocked: false, age: 0 };
    resetCone(cone);
    return cone;
  });
}

export function createBalls(): Ball[] {
  return BALL_SPOTS.map(([x, z, radius]) => ({ x, y: radius, z, vx: 0, vy: 0, vz: 0, radius }));
}

export function createBalloons(): Balloon[] {
  return BALLOON_SPOTS.map(([x, z, y]) => ({ x, y, z, popped: false, age: 1 }));
}

function resetCone(cone: Cone): void {
  Object.assign(cone, { x: cone.homeX, y: 0, z: cone.homeZ, vx: 0, vy: 0, vz: 0, tilt: 0, knocked: false, age: 0 });
}

function isNear(car: CarState, x: number, z: number, reach: number): boolean {
  return Math.hypot(car.x - x, car.z - z) < reach;
}

/** Returns true on the step the cone is hit. */
export function stepCone(cone: Cone, car: CarState, parkRadius: number, dt: number): boolean {
  cone.age += dt;
  const hit = !cone.knocked && car.y < 1 && Math.abs(car.speed) > 1 && isNear(car, cone.x, cone.z, CONE_REACH);
  if (hit) {
    const side = Math.sin(cone.homeX * 7 + cone.homeZ * 3) * 0.7;
    const heading = car.heading + (car.speed < 0 ? Math.PI : 0) + side;
    const speed = Math.abs(car.speed) * 0.9;
    Object.assign(cone, {
      knocked: true,
      age: 0,
      tiltHeading: heading,
      vx: Math.sin(heading) * speed,
      vy: 3 + speed * 0.25,
      vz: Math.cos(heading) * speed,
    });
  }
  if (!cone.knocked) return false;

  cone.vy -= GRAVITY * dt;
  cone.y += cone.vy * dt;
  cone.tilt = Math.min(Math.PI / 2, cone.tilt + 7 * dt);
  const ground = groundHeight(cone.x, cone.z);
  if (cone.y <= ground) {
    cone.y = ground;
    cone.vy = cone.vy < -3 ? cone.vy * -0.35 : 0;
    const friction = Math.exp(-5 * dt);
    cone.vx *= friction;
    cone.vz *= friction;
  }
  if (Math.hypot(cone.x + cone.vx * dt, cone.z + cone.vz * dt) < parkRadius - 1) {
    cone.x += cone.vx * dt;
    cone.z += cone.vz * dt;
  }
  if (cone.age > CONE_RESET_SECONDS && !isNear(car, cone.homeX, cone.homeZ, CLEAR_DISTANCE)) resetCone(cone);
  return hit;
}

/** Returns true when the vehicle gives the ball a proper whack. */
export function stepBall(ball: Ball, car: CarState, colliders: readonly Collider[], parkRadius: number, dt: number): boolean {
  let whacked = false;
  const dx = ball.x - car.x;
  const dz = ball.z - car.z;
  const distance = Math.hypot(dx, dz) || 1;
  const reach = ball.radius + CAR_RADIUS;
  if (distance < reach && Math.abs(ball.y - ball.radius - car.y) < 1.8) {
    const nx = dx / distance;
    const nz = dz / distance;
    ball.x = car.x + nx * reach;
    ball.z = car.z + nz * reach;
    const carVx = Math.sin(car.heading) * car.speed + car.knockX;
    const carVz = Math.cos(car.heading) * car.speed + car.knockZ;
    const closing = (carVx - ball.vx) * nx + (carVz - ball.vz) * nz;
    if (closing > 0) {
      ball.vx += nx * closing * 1.5;
      ball.vz += nz * closing * 1.5;
      ball.vy = Math.max(ball.vy, Math.min(9, closing * 0.5));
      whacked = closing > 3;
    }
  }

  ball.vy -= GRAVITY * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  const ground = groundHeight(ball.x, ball.z) + ball.radius;
  if (ball.y <= ground) {
    ball.y = ground;
    ball.vy = ball.vy < -2 ? ball.vy * -0.6 : 0;
    const friction = Math.exp(-0.7 * dt);
    ball.vx *= friction;
    ball.vz *= friction;
  }
  resolveCollisions(ball, ball.radius, colliders, parkRadius, (nx, nz) => {
    const into = ball.vx * nx + ball.vz * nz;
    if (into >= 0) return;
    ball.vx -= nx * into * 1.7;
    ball.vz -= nz * into * 1.7;
  });
  return whacked;
}

/** Returns true on the step it pops. */
export function stepBalloon(balloon: Balloon, car: CarState, dt: number): boolean {
  balloon.age += dt;
  if (balloon.popped) {
    if (balloon.age > BALLOON_REFILL_SECONDS && !isNear(car, balloon.x, balloon.z, CLEAR_DISTANCE)) {
      balloon.popped = false;
      balloon.age = 0;
    }
    return false;
  }
  if (!isNear(car, balloon.x, balloon.z, CAR_RADIUS + 0.9) || Math.abs(car.y + 1.2 - balloon.y) > 2) return false;
  balloon.popped = true;
  balloon.age = 0;
  return true;
}
