export type TrickId = 'backflip' | 'superman' | 'barrel-left' | 'barrel-right' | 'star';

export interface Trick {
  name: string;
  seconds: number;
  points: number;
}

export const TRICKS: Record<TrickId, Trick> = {
  backflip: { name: 'Backflip', seconds: 0.62, points: 100 },
  superman: { name: 'Superman', seconds: 0.55, points: 80 },
  'barrel-left': { name: 'Barrel roll', seconds: 0.62, points: 120 },
  'barrel-right': { name: 'Barrel roll', seconds: 0.62, points: 120 },
  star: { name: 'Starfish', seconds: 0.5, points: 80 },
};

const HOLD_THRESHOLD = 0.5;

/** The held direction picks the trick, so pressing the button alone always does something good. */
export function pickTrick(x: number, y: number): TrickId {
  if (Math.abs(x) >= HOLD_THRESHOLD && Math.abs(x) >= Math.abs(y)) return x < 0 ? 'barrel-left' : 'barrel-right';
  if (y >= HOLD_THRESHOLD) return 'superman';
  if (y <= -HOLD_THRESHOLD) return 'star';
  return 'backflip';
}

/** Landing this far through a trick still counts as landing it. */
export const TRICK_FORGIVENESS = 0.8;

/** A second or third trick in one jump is worth two or three times as much. */
export function trickPoints(trick: TrickId, orderInJump: number): number {
  return TRICKS[trick].points * orderInJump;
}
