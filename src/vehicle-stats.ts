import type { VehicleGraphV1 } from './contracts/arcade';

export interface VehicleStats {
  /** Units per second. */
  topSpeed: number;
  acceleration: number;
  /** Radians per second at full lock. */
  turnRate: number;
  /** Multiplier on how hard the vehicle hits things. */
  smash: number;
}

const CLASS_STATS: Record<string, VehicleStats> = {
  speedster: { topSpeed: 19, acceleration: 17, turnRate: 2.5, smash: 1 },
  hauler: { topSpeed: 16, acceleration: 14, turnRate: 2.1, smash: 1.5 },
  glider: { topSpeed: 17, acceleration: 16, turnRate: 2.9, smash: 0.9 },
};

const PART_BONUS: Record<string, Partial<VehicleStats>> = {
  'engine-v1': { acceleration: 2 },
  'engine-rocket': { topSpeed: 4, acceleration: 6 },
  'wing-mini': { turnRate: 0.15 },
  'wing-mega': { turnRate: 0.35 },
  'bumper-plow': { smash: 0.5 },
  'bumper-horns': { smash: 0.7 },
  // Per wheel, so a full set counts four times.
  'wheel-monster': { smash: 0.1, topSpeed: -0.2 },
  'wheel-star': { topSpeed: 0.4 },
};

export function vehicleStats(graph: VehicleGraphV1): VehicleStats {
  const stats = { ...(CLASS_STATS[graph.classId] ?? CLASS_STATS.speedster) };
  for (const node of graph.nodes) {
    const bonus = PART_BONUS[node.moduleId] ?? {};
    for (const key of Object.keys(bonus) as Array<keyof VehicleStats>) {
      stats[key] += bonus[key] ?? 0;
    }
  }
  return stats;
}
