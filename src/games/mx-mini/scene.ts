import type { ArcadeScene, KernelContext } from '../../contracts/arcade';
import { ParticlePool } from '../../engine/effects';
import { GameSession } from '../../engine/game-session';
import { PALETTE } from '../../engine/palette';
import { createStage, type Stage } from '../../engine/stage';
import { paintColor } from '../../vehicle-paints';
import { BikeSquad, type RiderColors } from './bikes';
import { racingLine, steerTo } from './bots';
import { RaceEffects } from './effects';
import { RaceHud } from './hud';
import { TrackItems } from './items';
import { formatTime, lapOf, LAPS, ordinal, PLAYER, Race, raceScore, starsForPlace } from './race';
import { RaceCamera } from './race-camera';
import { SKIM_SECONDS, timeToGround, type RiderControl, type RiderEvent } from './rider';
import { createScenery, PODIUM_STEPS, type Scenery } from './scenery';
import './style.css';
import { PODIUM } from './track';

const RIVAL_COLORS: RiderColors[] = [
  { paint: 0x3c8dff, suit: 0xffffff },
  { paint: PALETTE.plum, suit: PALETTE.mustard },
  { paint: 0x5cc23c, suit: PALETTE.ink },
  { paint: PALETTE.bubblegum, suit: PALETTE.teal },
  { paint: 0xff8a1f, suit: 0x3c8dff },
];
const FINISH_SHOT_SECONDS = 2;
const PODIUM_SHOT_SECONDS = 2.6;
/** How long to wait before reminding a rider who has never boosted. */
const BOOST_HINT_AFTER = 7;

/** Where the player parks when the podium steps are taken. */
const FLOOR_SPOT = { x: -2.2, z: 5.4 };

type Shot = 'race' | 'finish' | 'podium';

export function createMxMiniScene(ctx: KernelContext): ArcadeScene {
  const stage = createStage(ctx.mount, { fog: { near: 110, far: 330 }, shadowRange: 34, far: 500 });
  const game = new MxMini(ctx, stage);
  return {
    activate: () => stage.start(game.update, game.render),
    dispose: () => stage.dispose(),
  };
}

class MxMini {
  private race = new Race(1);
  private shot: Shot = 'race';
  private shotTime = 0;
  private place = 1;
  private hasBoosted = false;
  private podiumSpot = FLOOR_SPOT;
  private readonly touch = window.matchMedia('(pointer: coarse)').matches;
  private readonly control: RiderControl = { steer: 0, lean: 0, action: false, boost: false };
  private readonly bikes: BikeSquad;
  private readonly items = new TrackItems();
  private readonly scenery: Scenery = createScenery();
  private readonly particles = new ParticlePool(420);
  private readonly effects: RaceEffects;
  private readonly camera: RaceCamera;
  private readonly hud: RaceHud;
  private readonly session: GameSession;

  constructor(
    ctx: KernelContext,
    private readonly stage: Stage,
  ) {
    const colors = [this.playerColors(ctx), ...RIVAL_COLORS];
    this.bikes = new BikeSquad(colors);
    this.camera = new RaceCamera(stage);
    this.hud = new RaceHud(stage.overlay, colors.map(({ paint }) => paint));
    this.effects = new RaceEffects(ctx.services.audio, this.particles, this.bikes, this.items, this.camera);
    stage.scene.add(this.scenery.group, this.bikes.group, this.items.group, this.particles.mesh);
    stage.input.mountTouchControls({ stick: true, action: 'Jump', alt: 'Boost' });
    this.session = new GameSession(ctx, stage, {
      gameId: 'mx-mini',
      title: 'MX Mini',
      goal: 'Race three laps. Do tricks in the air to win boosts!',
      controls: [
        { keys: ['←', '→'], label: 'Steer' },
        { keys: ['Space'], label: 'Jump, then again for a trick' },
        { keys: ['Shift'], label: 'Boost' },
      ],
      onReset: this.reset,
    });
  }

  readonly update = (dt: number): void => {
    if (!this.session.isPlaying && this.shot !== 'podium') return;
    this.race.step(dt, this.readControl());
    for (const event of this.race.events) this.handle(event);
    this.race.events.length = 0;
    if (this.shot === 'race') return;
    this.shotTime += dt;
    if (this.shot === 'finish' && this.shotTime > FINISH_SHOT_SECONDS) this.showPodium();
    else if (this.shot === 'podium' && this.shotTime > PODIUM_SHOT_SECONDS) this.finish();
  };

  readonly render = (frame: number): void => {
    const dt = this.stage.paused ? 0 : frame;
    const { player, riders } = this.race;
    this.bikes.update(riders, dt);
    this.items.update(this.race, dt);
    this.scenery.update(dt, this.shot === 'race' ? 0.2 : 1);
    this.effects.trail(riders, player, dt);
    this.particles.update(dt);
    this.moveCamera(dt);
    this.updateHud();
  };

  private playerColors(ctx: KernelContext): RiderColors {
    const paint = paintColor(ctx.services.getActiveVehicle().cosmetics?.paintId);
    return { paint, suit: paint === PALETTE.tomato ? PALETTE.mustard : PALETTE.tomato };
  }

  private readonly reset = (): void => {
    this.race = new Race(Math.floor(Math.random() * 1e9));
    this.shot = 'race';
    this.shotTime = 0;
    this.hasBoosted = false;
    this.bikes.reset();
    this.camera.snap(this.race.player);
  };

  private readControl(): RiderControl {
    const { control, stage, race } = this;
    if (this.shot !== 'race') {
      // The player's bike rolls on by itself after the flag.
      Object.assign(control, { steer: steerTo(race.player, racingLine(race.player.dist)), lean: 0, action: false, boost: false });
      return control;
    }
    control.steer = stage.input.x;
    control.lean = stage.input.y;
    control.action = stage.input.consumePress('action');
    control.boost = stage.input.consumePress('alt');
    return control;
  }

  private handle(event: RiderEvent): void {
    const { riders, player } = this.race;
    const rider = riders[event.rider];
    if (rider !== player) {
      this.effects.rival(event, rider, player);
      return;
    }
    if (this.shot !== 'race') return;
    this.effects.player(event, rider);
    if (event.type === 'boost') this.hasBoosted = true;
    if (event.type === 'trick') this.session.toast(rider.tricksThisJump > 1 ? `${event.text} ×${rider.tricksThisJump}!` : `${event.text}!`);
    if (event.type === 'splash') this.session.toast('Splash!');
    if (event.type === 'lap') this.session.toast(event.value === LAPS ? 'Last lap!' : `Lap ${event.value}`);
    if (event.type === 'finish') {
      this.place = event.value ?? riders.length;
      this.shot = 'finish';
      this.shotTime = 0;
      this.session.toast(this.place === 1 ? 'You win!' : `${ordinal(this.place)} place!`);
    }
  }

  private showPodium(): void {
    this.shot = 'podium';
    this.shotTime = 0;
    const step = PODIUM_STEPS[this.place - 1];
    this.podiumSpot = step ? { x: step.x, z: 0 } : FLOOR_SPOT;
    this.race.standings().slice(0, PODIUM_STEPS.length).forEach((rider, i) => {
      const step = PODIUM_STEPS[i];
      this.bikes.placeOnPodium(rider.id, PODIUM.x + step.x, PODIUM.y + step.height + 0.05, PODIUM.z, i === 0 ? 0.5 : i === 1 ? 0.7 : -0.6);
    });
    if (this.place > PODIUM_STEPS.length) {
      this.bikes.placeOnPodium(PLAYER, PODIUM.x + FLOOR_SPOT.x, PODIUM.y + 0.2, PODIUM.z + FLOOR_SPOT.z, 0.8);
    }
    this.effects.podium(this.place <= PODIUM_STEPS.length);
  }

  private finish(): void {
    const { player } = this.race;
    this.session.finish({
      headline: this.place === 1 ? 'You win!' : this.place <= 3 ? 'On the podium!' : 'Great ride!',
      score: raceScore(this.place, player),
      stars: starsForPlace(this.place),
      coins: player.coins,
      stats: [
        ['Place', ordinal(this.place)],
        ['Time', formatTime(player.finishTime ?? this.race.time)],
        ['Tricks', String(player.tricksLanded)],
      ],
    });
  }

  private moveCamera(dt: number): void {
    const { player } = this.race;
    if (this.shot === 'podium') this.camera.podium(this.podiumSpot, this.session.phase === 'finished', dt);
    else if (this.shot === 'finish') this.camera.finish(player, this.shotTime / FINISH_SHOT_SECONDS, dt);
    else if (this.session.phase === 'intro') this.camera.grid(player, dt);
    else this.camera.chase(player, dt);
  }

  private updateHud(): void {
    const { race, session } = this;
    const { player } = race;
    session.setHud('place', 'Place', ordinal(this.shot === 'race' ? race.placeOf(player) : this.place));
    session.setHud('lap', 'Lap', `${lapOf(player)}/${LAPS}`);
    session.setHud('coins', 'Coins', player.coins);
    this.hud.setVisible(session.phase === 'playing' || session.phase === 'countdown');
    this.hud.update(race.riders);
    this.hud.setHint(this.hint());
  }

  /** Teaches the two buttons at the moment they are useful, then gets out of the way. */
  private hint(): string {
    const { player, time } = this.race;
    if (!this.session.isPlaying || this.shot !== 'race') return '';
    const flying = player.airTime > SKIM_SECONDS && !player.trick;
    if (player.tricksLanded < 2 && flying && timeToGround(player) > 0.45) {
      return this.touch ? 'Tap Jump for a trick!' : 'Press Space for a trick!';
    }
    if (!this.hasBoosted && time > BOOST_HINT_AFTER && player.bolts >= 1 && player.grounded) {
      return this.touch ? 'Tap Boost!' : 'Press Shift to boost!';
    }
    return '';
  }
}
