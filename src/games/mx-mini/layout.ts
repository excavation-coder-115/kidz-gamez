import { CREEK, CREEK_LIP, groundHeight, TABLETOPS } from './track';

/** Things on the track that riders meet. Every line offers a choice: coins, speed or a clear run. */

export type PickupKind = 'coin' | 'bolt';

export interface PickupSpot {
  kind: PickupKind;
  s: number;
  n: number;
  /** Height above the ground at that spot. */
  lift: number;
}

export interface TrackSpot {
  s: number;
  n: number;
}

export const SPEED_PADS: TrackSpot[] = [
  { s: 84, n: 3.6 },
  { s: 318, n: -3.6 },
  { s: 476, n: 3.6 },
  { s: 612, n: 4 },
  { s: 764, n: -3.4 },
];
export const PAD_HALF = { s: 2.6, n: 1.7 };

export const MUD_PATCHES: TrackSpot[] = [
  { s: 128, n: -2.5 },
  { s: 290, n: 2.5 },
  { s: 462, n: -2.5 },
  { s: 628, n: -2.5 },
];
export const MUD_HALF = { s: 5, n: 2.6 };

export const HAY_BALES: TrackSpot[] = [
  { s: 104, n: 0 },
  { s: 246, n: 2.8 },
  { s: 394, n: -1.5 },
  { s: 584, n: -0.5 },
  { s: 722, n: -1 },
];
export const BALE_HALF = { s: 1.2, n: 1.4 };
export const BALE_HEIGHT = 1.2;

export const PICKUPS: PickupSpot[] = [
  ...jumpArc(TABLETOPS[0].start + TABLETOPS[0].up, 4, 0),
  ...line('coin', 150, 3, 6, 4.5),
  ...line('coin', 338, 3, 12, 3),
  ...jumpArc(CREEK_LIP, 6, 0),
  { kind: 'bolt', s: 178, n: 5, lift: 0.9 },
  { kind: 'bolt', s: 420, n: 5, lift: 0.9 },
  { kind: 'bolt', s: 690, n: -4.5, lift: 0.9 },
];

export const COINS_PER_LAP = PICKUPS.filter((spot) => spot.kind === 'coin').length;

function line(kind: PickupKind, s: number, count: number, gap: number, n: number): PickupSpot[] {
  return Array.from({ length: count }, (_, i) => ({ kind, s: s + i * gap, n, lift: 0.9 }));
}

/** Coins hung along the path a bike flies at cruising speed, so the jump itself collects them. */
function jumpArc(lip: number, count: number, n: number): PickupSpot[] {
  const speed = 25;
  const gravity = 28;
  const lipY = groundHeight(lip, n);
  const rise = ((lipY - groundHeight(lip - 0.5, n)) / 0.5) * speed;
  const gap = lip === CREEK_LIP ? (CREEK.gapEnd - CREEK_LIP) / count : 4.5;
  return Array.from({ length: count }, (_, i) => {
    const s = lip + (i + 0.5) * gap;
    const time = (s - lip) / speed;
    const y = lipY + rise * time - (gravity * time * time) / 2 + 0.9;
    return { kind: 'coin' as const, s, n, lift: Math.max(0.9, y - groundHeight(s, n)) };
  });
}
