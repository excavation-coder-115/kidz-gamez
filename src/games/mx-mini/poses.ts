import { TRICKS, type TrickId } from './tricks';

/** How far a trick moves the bike and the rider from their normal riding position. */
export interface Pose {
  /** Whole bike and rider, radians. Negative pitch lifts the nose. */
  pitch: number;
  roll: number;
  /** Turns the bike side-on, so stretched-out tricks read from behind. */
  yaw: number;
  /** Rider's body, relative to the bike. */
  riderBack: number;
  riderUp: number;
  riderTilt: number;
  /** 0 = hands on bars and feet on pegs, 1 = let go. */
  handsFree: number;
  feetFree: number;
}

export function createPose(): Pose {
  return { pitch: 0, roll: 0, yaw: 0, riderBack: 0, riderUp: 0, riderTilt: 0, handsFree: 0, feetFree: 0 };
}

export function trickPose(id: TrickId | null, time: number, out: Pose): Pose {
  Object.assign(out, { pitch: 0, roll: 0, yaw: 0, riderBack: 0, riderUp: 0, riderTilt: 0, handsFree: 0, feetFree: 0 });
  if (!id) return out;
  const t = Math.min(1, time / TRICKS[id].seconds);
  const turn = (1 - Math.cos(t * Math.PI)) / 2;
  const hold = Math.min(1, Math.sin(t * Math.PI) * 1.5);
  if (id === 'backflip') {
    out.pitch = -turn * Math.PI * 2;
    out.riderUp = -0.12 * hold;
  } else if (id === 'superman') {
    out.pitch = 0.15 * hold;
    out.yaw = 0.8 * hold;
    out.riderBack = 0.8 * hold;
    out.riderUp = 0.7 * hold;
    out.riderTilt = 0.85 * hold;
    out.feetFree = hold;
  } else if (id === 'star') {
    out.riderUp = 0.65 * hold;
    out.riderTilt = -0.35 * hold;
    out.handsFree = hold;
    out.feetFree = hold;
  } else {
    out.roll = turn * Math.PI * 2 * (id === 'barrel-right' ? 1 : -1);
  }
  return out;
}
