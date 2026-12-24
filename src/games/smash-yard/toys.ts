import type { BlockSim, Bumper } from './blocks';

/** A mound with sloped ends and sides, so the vehicle can take it from any direction and never gets stuck. */
export const RAMP = { x: -13, z: 1, halfLength: 6, halfWidth: 3.2, height: 1.9, run: 4.6, sideRun: 0.9 };

export function rampHeight(x: number, z: number): number {
  const along = (RAMP.halfLength - Math.abs(z - RAMP.z)) / RAMP.run;
  const across = (RAMP.halfWidth - Math.abs(x - RAMP.x)) / RAMP.sideRun;
  return RAMP.height * Math.max(0, Math.min(1, along, across));
}

export const BALL_RADIUS = 2.1;
export const BALL_START = { x: 14, z: -12 };
const BALL_DRAG = 0.35;
const BALL_MAX_SPEED = 34;
const GRAVITY = 24;

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export function createBall(): Ball {
  return { ...BALL_START, y: BALL_RADIUS, vx: 0, vy: 0, vz: 0 };
}

/** Rolls the giant ball. Returns the strength of the vehicle's kick, or 0 when they did not touch. */
export function stepBall(ball: Ball, bumper: Bumper, sim: BlockSim, halfSize: number, dt: number): number {
  const drag = Math.exp(-BALL_DRAG * dt);
  ball.vx *= drag;
  ball.vz *= drag;
  ball.vy -= GRAVITY * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  const ground = rampHeight(ball.x, ball.z);
  if (ball.y < ground + BALL_RADIUS) {
    ball.y = ground + BALL_RADIUS;
    ball.vy = ball.vy < -3 ? ball.vy * -0.5 : 0;
    if (ground > 0) {
      ball.vx -= (rampHeight(ball.x + 0.3, ball.z) - rampHeight(ball.x - 0.3, ball.z)) * 18 * dt;
      ball.vz -= (rampHeight(ball.x, ball.z + 0.3) - rampHeight(ball.x, ball.z - 0.3)) * 18 * dt;
    }
  }

  const kick = kickBall(ball, bumper);
  const hits = sim.hitWithBall(ball.x, ball.y, ball.z, BALL_RADIUS, ball.vx, ball.vz);
  if (hits > 0) {
    const slow = Math.max(0.6, 1 - hits * 0.04);
    ball.vx *= slow;
    ball.vz *= slow;
  }

  const limit = halfSize - BALL_RADIUS;
  if (Math.abs(ball.x) > limit) {
    ball.x = Math.sign(ball.x) * limit;
    ball.vx = -Math.sign(ball.x) * Math.abs(ball.vx) * 0.7;
  }
  if (Math.abs(ball.z) > limit) {
    ball.z = Math.sign(ball.z) * limit;
    ball.vz = -Math.sign(ball.z) * Math.abs(ball.vz) * 0.7;
  }
  return kick;
}

function kickBall(ball: Ball, bumper: Bumper): number {
  if (ball.y - BALL_RADIUS > bumper.y + bumper.height) return 0;
  const forwardX = Math.sin(bumper.heading);
  const forwardZ = Math.cos(bumper.heading);
  const dx = ball.x - bumper.x;
  const dz = ball.z - bumper.z;
  const ahead = dx * forwardX + dz * forwardZ;
  const side = dx * forwardZ - dz * forwardX;
  // Closest point on the vehicle's footprint to the ball.
  const gapAhead = ahead - Math.max(-bumper.halfLength, Math.min(bumper.halfLength, ahead));
  const gapSide = side - Math.max(-bumper.halfWidth, Math.min(bumper.halfWidth, side));
  const gap = Math.hypot(gapAhead, gapSide);
  if (gap >= BALL_RADIUS) return 0;

  const nAhead = gap > 0 ? gapAhead / gap : Math.sign(bumper.speed) || 1;
  const nSide = gap > 0 ? gapSide / gap : 0;
  const nx = forwardX * nAhead + forwardZ * nSide;
  const nz = forwardZ * nAhead - forwardX * nSide;
  ball.x += nx * (BALL_RADIUS - gap);
  ball.z += nz * (BALL_RADIUS - gap);
  const closing = bumper.speed * nAhead - (ball.vx * nx + ball.vz * nz);
  if (closing <= 0) return 0;
  const punch = closing * (1.1 + 0.25 * bumper.smash);
  ball.vx += nx * punch;
  ball.vz += nz * punch;
  ball.vy = Math.max(ball.vy, Math.min(7, punch * 0.28));
  const speed = Math.hypot(ball.vx, ball.vz);
  if (speed > BALL_MAX_SPEED) {
    ball.vx *= BALL_MAX_SPEED / speed;
    ball.vz *= BALL_MAX_SPEED / speed;
  }
  bumper.speed *= 0.94;
  return punch;
}
