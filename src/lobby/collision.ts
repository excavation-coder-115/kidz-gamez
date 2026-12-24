interface Point {
  x: number;
  z: number;
}

export interface CircleCollider extends Point {
  kind: 'circle';
  radius: number;
  /** Bouncy things push back this hard, in units per second. */
  bounce?: number;
}

export interface BoxCollider extends Point {
  kind: 'box';
  halfWidth: number;
  halfDepth: number;
  /** Same sense as a Three.js Y rotation. */
  rotation: number;
}

export type Collider = CircleCollider | BoxCollider;

/** Called with the unit normal pointing away from whatever was touched. `collider` is null for the park edge. */
export type HitHandler = (nx: number, nz: number, collider: Collider | null) => void;

// Pushing out of one collider can push into its neighbour, so go round again.
const PASSES = 3;

/** Moves a circular body out of everything it overlaps and keeps it inside the round park. */
export function resolveCollisions(
  body: Point,
  radius: number,
  colliders: readonly Collider[],
  parkRadius: number,
  onHit: HitHandler,
): void {
  for (let pass = 0; pass < PASSES; pass += 1) {
    let moved = false;
    for (const collider of colliders) {
      const hit =
        collider.kind === 'circle' ? pushFromCircle(body, radius, collider, onHit) : pushFromBox(body, radius, collider, onHit);
      moved = hit || moved;
    }
    moved = keepInside(body, parkRadius - radius, onHit) || moved;
    if (!moved) return;
  }
}

function pushFromCircle(body: Point, radius: number, collider: CircleCollider, onHit: HitHandler): boolean {
  const dx = body.x - collider.x;
  const dz = body.z - collider.z;
  const reach = radius + collider.radius;
  const distance = Math.hypot(dx, dz);
  if (distance >= reach) return false;
  const nx = distance > 0 ? dx / distance : 1;
  const nz = distance > 0 ? dz / distance : 0;
  body.x = collider.x + nx * reach;
  body.z = collider.z + nz * reach;
  onHit(nx, nz, collider);
  return true;
}

function pushFromBox(body: Point, radius: number, box: BoxCollider, onHit: HitHandler): boolean {
  const sin = Math.sin(box.rotation);
  const cos = Math.cos(box.rotation);
  const dx = body.x - box.x;
  const dz = body.z - box.z;
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  const nearX = Math.max(-box.halfWidth, Math.min(box.halfWidth, localX));
  const nearZ = Math.max(-box.halfDepth, Math.min(box.halfDepth, localZ));
  const gap = Math.hypot(localX - nearX, localZ - nearZ);
  if (gap >= radius) return false;

  let normalX = 0;
  let normalZ = 0;
  let push = radius - gap;
  if (gap > 0) {
    normalX = (localX - nearX) / gap;
    normalZ = (localZ - nearZ) / gap;
  } else {
    // The centre is inside the box: leave through the closest face.
    const depthX = box.halfWidth - Math.abs(localX);
    const depthZ = box.halfDepth - Math.abs(localZ);
    if (depthX < depthZ) normalX = Math.sign(localX) || 1;
    else normalZ = Math.sign(localZ) || 1;
    push = radius + Math.min(depthX, depthZ);
  }

  const nx = normalX * cos + normalZ * sin;
  const nz = normalZ * cos - normalX * sin;
  body.x += nx * push;
  body.z += nz * push;
  onHit(nx, nz, box);
  return true;
}

function keepInside(body: Point, limit: number, onHit: HitHandler): boolean {
  const distance = Math.hypot(body.x, body.z);
  if (distance <= limit) return false;
  const nx = -body.x / distance;
  const nz = -body.z / distance;
  body.x = -nx * limit;
  body.z = -nz * limit;
  onHit(nx, nz, null);
  return true;
}

/** How far along the line from `from` to `to` (0 to 1) you can go before entering a box grown by `margin`. */
export function clearFraction(from: Point, to: Point, boxes: readonly BoxCollider[], margin: number): number {
  let clear = 1;
  for (const box of boxes) {
    const sin = Math.sin(box.rotation);
    const cos = Math.cos(box.rotation);
    const fromX = (from.x - box.x) * cos - (from.z - box.z) * sin;
    const fromZ = (from.x - box.x) * sin + (from.z - box.z) * cos;
    const stepX = (to.x - from.x) * cos - (to.z - from.z) * sin;
    const stepZ = (to.x - from.x) * sin + (to.z - from.z) * cos;
    const halfX = box.halfWidth + margin;
    const halfZ = box.halfDepth + margin;
    const enter = Math.max(slabEntry(fromX, stepX, halfX), slabEntry(fromZ, stepZ, halfZ));
    const leave = Math.min(slabExit(fromX, stepX, halfX), slabExit(fromZ, stepZ, halfZ));
    if (enter < leave && leave > 0) clear = Math.min(clear, Math.max(0, enter));
  }
  return clear;
}

function slabEntry(start: number, step: number, half: number): number {
  if (step === 0) return Math.abs(start) < half ? -Infinity : Infinity;
  return (-Math.sign(step) * half - start) / step;
}

function slabExit(start: number, step: number, half: number): number {
  if (step === 0) return Math.abs(start) < half ? Infinity : -Infinity;
  return (Math.sign(step) * half - start) / step;
}
