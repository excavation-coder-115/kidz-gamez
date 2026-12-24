/** The orientation half of a block: enough quaternion maths to tumble a box and lay it flat again. */
export interface Orientable {
  hx: number;
  hy: number;
  hz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  /** Spin in world space, radians per second. */
  wx: number;
  wy: number;
  wz: number;
  /** Half extents of the world-aligned box around the block as it is currently turned. */
  ex: number;
  ey: number;
  ez: number;
}

const SETTLE_GAIN = 9;
const FLAT_ERROR = 0.02;

export function resetOrientation(b: Orientable): void {
  b.qx = b.qy = b.qz = 0;
  b.qw = 1;
  b.wx = b.wy = b.wz = 0;
  b.ex = b.hx;
  b.ey = b.hy;
  b.ez = b.hz;
}

export function integrateSpin(b: Orientable, dt: number): void {
  const half = dt / 2;
  const { qx, qy, qz, qw, wx, wy, wz } = b;
  const x = qx + half * (wx * qw + wy * qz - wz * qy);
  const y = qy + half * (wy * qw + wz * qx - wx * qz);
  const z = qz + half * (wz * qw + wx * qy - wy * qx);
  const w = qw - half * (wx * qx + wy * qy + wz * qz);
  const scale = 1 / (Math.hypot(x, y, z, w) || 1);
  b.qx = x * scale;
  b.qy = y * scale;
  b.qz = z * scale;
  b.qw = w * scale;
  updateExtents(b);
}

function updateExtents(b: Orientable): void {
  const { qx: x, qy: y, qz: z, qw: w, hx, hy, hz } = b;
  b.ex = Math.abs(1 - 2 * (y * y + z * z)) * hx + Math.abs(2 * (x * y - w * z)) * hy + Math.abs(2 * (x * z + w * y)) * hz;
  b.ey = Math.abs(2 * (x * y + w * z)) * hx + Math.abs(1 - 2 * (x * x + z * z)) * hy + Math.abs(2 * (y * z - w * x)) * hz;
  b.ez = Math.abs(2 * (x * z - w * y)) * hx + Math.abs(2 * (y * z + w * x)) * hy + Math.abs(1 - 2 * (x * x + y * y)) * hz;
}

/**
 * Steers the spin so the block comes to rest on its nearest face, preferring broad faces so slabs
 * end up lying down. Returns true once it is flat.
 */
export function settleFlat(b: Orientable): boolean {
  const { qx: x, qy: y, qz: z, qw: w } = b;
  const upX = 2 * (x * y + w * z);
  const upY = 1 - 2 * (x * x + z * z);
  const upZ = 2 * (y * z - w * x);
  const scoreX = Math.abs(upX) / b.hx ** 2;
  const scoreY = Math.abs(upY) / b.hy ** 2;
  const scoreZ = Math.abs(upZ) / b.hz ** 2;

  let axisX: number;
  let axisZ: number;
  let sign: number;
  if (scoreY >= scoreX && scoreY >= scoreZ) {
    sign = Math.sign(upY) || 1;
    axisX = 2 * (x * y - w * z);
    axisZ = 2 * (y * z + w * x);
  } else if (scoreX >= scoreZ) {
    sign = Math.sign(upX) || 1;
    axisX = 1 - 2 * (y * y + z * z);
    axisZ = 2 * (x * z - w * y);
  } else {
    sign = Math.sign(upZ) || 1;
    axisX = 2 * (x * z + w * y);
    axisZ = 1 - 2 * (x * x + y * y);
  }

  // The turn from that face's normal to straight up is about (normal × up).
  b.wx = -axisZ * sign * SETTLE_GAIN;
  b.wz = axisX * sign * SETTLE_GAIN;
  b.wy *= 0.85;
  return Math.abs(axisX) + Math.abs(axisZ) < FLAT_ERROR;
}
