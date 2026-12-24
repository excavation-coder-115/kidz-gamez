import * as THREE from 'three';
import type { ArcadeAudio, SoundName } from '../../engine/audio';
import type { BurstOptions, ParticlePool } from '../../engine/effects';
import { PALETTE } from '../../engine/palette';
import type { BikeSquad } from './bikes';
import { HAY_BALES } from './layout';
import type { TrackItems } from './items';
import type { RaceCamera } from './race-camera';
import { isOnSoftDirt, type Rider, type RiderEvent, type RiderEventType } from './rider';
import { PODIUM, trackToWorld } from './track';

const DUST = [0xe0b07a, 0xc9905a, 0xf0cfa0];
const STRAW = [0xf0c04f, 0xffdf8a, 0xd8a033];
const WATER = [0x8fe0f7, 0xffffff, 0x3fb8e0];
const FLAME = [PALETTE.mustard, PALETTE.tomato, 0xfff0a0];
const EARSHOT = 45;

const SOUNDS: Partial<Record<RiderEventType, SoundName>> = {
  hop: 'jump',
  trick: 'good',
  wobble: 'oops',
  boost: 'boost',
  pad: 'boost',
  coin: 'coin',
  bolt: 'star',
  mud: 'land',
  splash: 'smash',
  bale: 'smash',
  bump: 'land',
  lap: 'go',
  finish: 'fanfare',
};

const TRAIL: BurstOptions = { colors: DUST, count: 1, speed: 2.2, size: 0.32, life: 0.6, gravity: -1 };
const HEAVY_TRAIL: BurstOptions = { colors: [0x8a5530, 0xa56a3e], count: 2, speed: 4.5, size: 0.34, life: 0.6, gravity: 12 };
const FLAME_TRAIL: BurstOptions = { colors: FLAME, count: 2, speed: 2, size: 0.4, life: 0.35, gravity: -3 };

/** Turns simulation events into sound, particles and squash. */
export class RaceEffects {
  private readonly at = new THREE.Vector3();
  private trailClock = 0;

  constructor(
    private readonly audio: ArcadeAudio,
    private readonly particles: ParticlePool,
    private readonly bikes: BikeSquad,
    private readonly items: TrackItems,
    private readonly camera: RaceCamera,
  ) {}

  player(event: RiderEvent, rider: Rider): void {
    const sound = SOUNDS[event.type];
    if (sound) this.audio.play(sound);
    const value = event.value ?? 0;
    if (event.type === 'land' && value > 5) {
      this.audio.play('land');
      this.camera.kick(Math.min(1, value / 22));
    }
    if (event.type === 'coin' || event.type === 'bolt') {
      this.particles.burst(this.items.positionOf(value), { colors: FLAME, count: 9, speed: 5, size: 0.2, life: 0.5 });
    }
    if (event.type === 'trick') this.particles.burst(this.under(rider, 1), { count: 14, speed: 7, size: 0.22 });
    if (event.type === 'finish') this.particles.burst(this.under(rider, 4), { count: 90, speed: 13, size: 0.35, life: 2 });
    this.shared(event, rider);
  }

  rival(event: RiderEvent, rider: Rider, player: Rider): void {
    if (Math.abs(rider.dist - player.dist) < EARSHOT) this.shared(event, rider);
  }

  podium(isPlayerOnIt: boolean): void {
    if (isPlayerOnIt) this.audio.play('star');
    for (const x of [-7, 0, 7]) {
      this.at.set(PODIUM.x + x, PODIUM.y + 6, PODIUM.z + 1);
      this.particles.burst(this.at, { count: 60, speed: 9, size: 0.32, life: 3, gravity: 6 });
    }
  }

  trail(riders: Rider[], player: Rider, dt: number): void {
    this.trailClock += dt;
    if (this.trailClock < 0.045) return;
    this.trailClock = 0;
    for (const rider of riders) {
      if (Math.abs(rider.dist - player.dist) > EARSHOT || rider.speed < 6) continue;
      if (rider.boostTime > 0) this.particles.burst(this.under(rider, 0.8, -1.7), FLAME_TRAIL);
      else if (isOnSoftDirt(rider)) this.particles.burst(this.under(rider, 0.2, -1), HEAVY_TRAIL);
      else if (rider.grounded) this.particles.burst(this.under(rider, 0.2, -1.2), TRAIL);
    }
  }

  private shared(event: RiderEvent, rider: Rider): void {
    const value = event.value ?? 0;
    if (event.type === 'land') {
      this.bikes.squash(rider.id, value / 11);
      this.particles.burst(this.under(rider, 0.2), { colors: DUST, count: Math.min(18, 3 + Math.round(value)), speed: 5, size: 0.4, life: 0.6, gravity: 5 });
    } else if (event.type === 'splash') {
      this.particles.burst(this.under(rider, 0.5), { colors: WATER, count: 45, speed: 11, size: 0.35 });
    } else if (event.type === 'mud') {
      this.particles.burst(this.under(rider, 0.3), { colors: [0x5b3a22, 0x7a5232], count: 18, speed: 7, size: 0.3 });
    } else if (event.type === 'bale') {
      const { s, n } = HAY_BALES[value];
      this.particles.burst(trackToWorld(s, n, 0.7, this.at), { colors: STRAW, count: 34, speed: 9, size: 0.34 });
    }
  }

  private under(rider: Rider, lift: number, along = 0): THREE.Vector3 {
    trackToWorld(rider.dist + along, rider.n, 0, this.at);
    this.at.y = rider.y + lift;
    return this.at;
  }
}
