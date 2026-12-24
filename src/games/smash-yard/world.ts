import type { VehicleStats } from '../../vehicle-stats';
import { BOOM_RADIUS, BlockSim, type SimEvents } from './blocks';
import { Driver } from './driver';
import { bearingTo, chooseTarget, driveIntent, pickSpot, type Spot } from './rules';
import { STRUCTURE_NAMES, buildStructure, structureRadius, type Rng, type StructureName } from './structures';
import { BALL_RADIUS, RAMP, createBall, rampHeight, stepBall, type Ball } from './toys';

export const YARD_HALF = 33;
const START = { x: 0, z: -24, heading: 0 };
const TARGET_STRUCTURES = 5;
const REFILL_SECONDS = 1.7;
const MIN_DROP_DISTANCE = 18;
const LANDING_SHOCK_SPEED = 6;
const BOOM_HOP = 7;

const OPENING: Array<[StructureName, number, number]> = [
  ['pyramid', 0, -9],
  ['wall', -13, 16],
  ['castle', 1, 9],
  ['boomFort', 16, 0],
  ['dominoes', 18, 19],
  ['tower', -22, -13],
];

export interface WorldEvents extends SimEvents {
  onKick(power: number): void;
  onVehicleLanded(impact: number): void;
  onFenceBump(impact: number): void;
}

/** Everything that moves in the yard, with no rendering, so a whole round can run in a test. */
export class YardWorld {
  readonly sim: BlockSim;
  readonly driver: Driver;
  readonly ball: Ball = createBall();
  /** The best thing to smash next: a standing block, or the landing place of a structure on its way down. */
  target: { x: number; z: number } | null = null;
  private refillIn = 0;
  private lastLayout: StructureName | null = null;

  constructor(
    stats: VehicleStats,
    private readonly events: WorldEvents,
    private readonly rng: Rng = Math.random,
  ) {
    this.driver = new Driver(stats, YARD_HALF);
    this.sim = new BlockSim({
      halfSize: YARD_HALF,
      rng,
      groundHeight: rampHeight,
      events: { ...events, onBoom: (x, y, z) => this.boom(x, y, z) },
    });
  }

  reset(): void {
    this.sim.reset();
    this.driver.reset(START.x, START.z, START.heading);
    Object.assign(this.ball, createBall());
    this.refillIn = 0;
    this.lastLayout = null;
    for (const [name, x, z] of OPENING) this.sim.addStructure(buildStructure(name, this.rng), x, z);
    this.target = this.findTarget();
  }

  /** `playing` is false before and after a round: the yard keeps moving but nobody drives. */
  step(x: number, y: number, assisted: boolean, playing: boolean, dt: number): void {
    const { driver, sim } = this;
    this.target = this.findTarget();
    const bearing = this.target ? bearingTo(driver, this.target) : null;
    const distance = this.target ? Math.hypot(this.target.x - driver.x, this.target.z - driver.z) : 0;
    const intent = driveIntent(playing ? x : 0, playing ? y : 0, bearing, distance, assisted);

    driver.step(intent, dt);
    sim.hitWith(driver);
    const kick = stepBall(this.ball, driver, sim, YARD_HALF, dt);
    driver.resolveWorld(intent.throttle, dt);
    sim.step(dt);

    if (kick > 4) this.events.onKick(kick);
    const { landed, fenceBump } = driver.events;
    if (landed > 3) {
      if (landed > LANDING_SHOCK_SPEED) sim.blast(driver.x, driver.y, driver.z, 4.5, 7, false);
      this.events.onVehicleLanded(landed);
    }
    if (fenceBump > 0) this.events.onFenceBump(fenceBump);
    if (playing) this.refill(dt);
  }

  private findTarget(): { x: number; z: number } | null {
    const { x, z } = this.driver;
    const structure = chooseTarget(this.driver, this.sim.structures);
    return structure && (this.sim.nearestStanding(structure, x, z) ?? structure);
  }

  private refill(dt: number): void {
    if (this.sim.structures.length >= TARGET_STRUCTURES) return;
    this.refillIn -= dt;
    if (this.refillIn > 0) return;
    this.refillIn = REFILL_SECONDS;
    const name = this.nextLayout();
    const specs = buildStructure(name, this.rng);
    const radius = structureRadius(specs);
    const spot = pickSpot(this.rng, radius, YARD_HALF, this.driver, this.takenSpots(), MIN_DROP_DISTANCE);
    if (spot && this.sim.addStructure(specs, spot.x, spot.z, true)) this.lastLayout = name;
  }

  private nextLayout(): StructureName {
    const options = STRUCTURE_NAMES.filter((name) => name !== this.lastLayout);
    return options[Math.floor(this.rng() * options.length)];
  }

  private takenSpots(): Spot[] {
    return [
      ...this.sim.structures,
      { x: RAMP.x, z: RAMP.z, radius: RAMP.halfLength },
      { x: this.ball.x, z: this.ball.z, radius: BALL_RADIUS },
    ];
  }

  private boom(x: number, y: number, z: number): void {
    if (Math.hypot(this.driver.x - x, this.driver.z - z) < BOOM_RADIUS) this.driver.hop(BOOM_HOP);
    this.events.onBoom(x, y, z);
  }
}
