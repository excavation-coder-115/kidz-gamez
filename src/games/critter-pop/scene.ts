import * as THREE from 'three';
import type { ArcadeScene, KernelContext } from '../../contracts/arcade';
import type { SoundName } from '../../engine/audio';
import { ParticlePool } from '../../engine/effects';
import { GameSession } from '../../engine/game-session';
import { createStage, type Stage } from '../../engine/stage';
import { Board } from './board';
import { BurrowCursor, createAgainButton, TapFinder } from './controls';
import { CRITTER_COLORS } from './critter-parts';
import { CritterKit, CritterView, HINT_COLOR } from './critters';
import { createGarden, type Garden } from './garden';
import { frameGarden, gardenLayout, type GardenLayout } from './layout';
import { PromptSign } from './sign';
import {
  adaptSkill,
  bandFor,
  BURROW_COUNT,
  coinsFor,
  createPrompt,
  createRng,
  describeMiss,
  numberWord,
  pick,
  ROUND_COUNT,
  scoreFor,
  starsFor,
  tuningFor,
  type Band,
  type Critter,
  type Prompt,
  type Tally,
} from './rounds';
import './style.css';

type Beat = 'waiting' | 'reveal' | 'round' | 'cheer';

const REVEAL_SECONDS = 1;
const CHEER_SECONDS = 2;
const PRAISE = ['Hooray!', 'You did it!', 'Great job!', 'Yippee!'];
const HEADLINES = { 1: 'Hooray!', 2: 'Happy garden!', 3: 'Garden party!' } as const;
const WELCOME: Array<[burrow: number, critter: Critter]> = [
  [0, { species: 'hedgehog', color: 'purple' }],
  [2, { species: 'chick', color: 'yellow' }],
  [4, { species: 'bunny', color: 'red' }],
  [6, { species: 'frog', color: 'blue' }],
  [8, { species: 'mole', color: 'yellow' }],
];

export function createCritterPopScene(ctx: KernelContext): ArcadeScene {
  const stage = createStage(ctx.mount, { shadowRange: 15, far: 200 });
  const game = new CritterPop(ctx, stage);
  return {
    activate: () => stage.start(game.update, game.render),
    dispose: () => stage.dispose(),
  };
}

class CritterPop {
  private readonly band: Band;
  private readonly rng = createRng(Math.floor(Math.random() * 2 ** 32));
  private readonly garden: Garden = createGarden();
  private readonly kit = new CritterKit();
  private readonly sign = new PromptSign(this.kit);
  private readonly views: CritterView[];
  private readonly glows: THREE.Mesh[];
  private readonly particles = new ParticlePool(260);
  private readonly cursor = new BurrowCursor();
  private readonly taps: TapFinder;
  private readonly board: Board;
  private readonly session: GameSession;
  private readonly again: HTMLButtonElement;
  private readonly chimes: Array<{ in: number; sound: SoundName }> = [];
  private readonly spot = new THREE.Vector3();
  private layout: GardenLayout = gardenLayout(false);
  private framedFor = '';
  private beat: Beat = 'waiting';
  private beatLeft = 0;
  private round = 0;
  private skill = 0;
  private tally: Tally = { pops: 0, misses: 0, cleanRounds: 0 };
  private prompt: Prompt | null = null;
  private hintSpoken = false;
  private time = 0;

  constructor(
    private readonly ctx: KernelContext,
    private readonly stage: Stage,
  ) {
    this.band = bandFor(ctx.profile);
    this.views = Array.from({ length: BURROW_COUNT }, () => new CritterView(this.kit, stage.reducedMotion));
    const glowShape = new THREE.TorusGeometry(1.3, 0.13, 6, 28).rotateX(Math.PI / 2);
    const glowPaint = new THREE.MeshBasicMaterial({ color: HINT_COLOR });
    this.glows = this.views.map(() => new THREE.Mesh(glowShape, glowPaint));
    this.taps = new TapFinder(stage.renderer.domElement, stage.camera);
    this.board = new Board(this.rng, {
      appear: (burrow, critter) => {
        this.views[burrow].appear(critter);
        this.puff(burrow);
      },
      leave: (burrow) => this.views[burrow].leave(),
    });
    stage.scene.add(this.garden.root, this.sign.root, this.particles.mesh, this.cursor.root);
    stage.scene.add(...this.views.map((view) => view.root), ...this.glows);
    this.again = createAgainButton(this.sayAgain);
    stage.overlay.append(this.again);
    this.fitScreen();
    stage.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    stage.onDispose(() => {
      this.sign.dispose();
      this.kit.dispose();
    });
    this.session = new GameSession(ctx, stage, {
      gameId: 'critter-pop',
      title: 'Critter Pop',
      goal: 'Look at the sign. Pop the critters that match!',
      controls: [
        { keys: ['Tap'], label: 'Pop a critter' },
        { keys: ['←', '→', '↑', '↓'], label: 'Pick a burrow' },
        { keys: ['Space'], label: 'Pop it' },
      ],
      onReset: () => this.reset(),
      onStart: () => this.startRound(),
    });
    this.showProgress();
  }

  readonly update = (dt: number): void => {
    if (!this.session.isPlaying) return;
    if (this.cursor.update(dt, this.stage.input)) this.ctx.services.audio.play('tap');
    if (this.stage.input.consumePress('action')) this.useCursor();
    if (this.stage.input.consumePress('alt')) this.sayAgain();
    this.board.update(dt);
    this.beatLeft -= dt;
    if (this.beat === 'reveal' && this.beatLeft <= 0) this.openRound();
    else if (this.beat === 'cheer' && this.beatLeft <= 0) this.nextRound();
    if (this.board.hinting && !this.hintSpoken) {
      this.hintSpoken = true;
      this.sayAgain();
    }
  };

  readonly render = (frame: number): void => {
    this.fitScreen();
    const dt = this.stage.paused ? 0 : frame;
    this.time += dt;
    this.garden.update(dt, this.time);
    this.sign.update(dt, this.time);
    this.particles.update(dt);
    this.playChimes(dt);
    const hinting = this.board.hinting;
    this.views.forEach((view, i) => {
      const waving = hinting && this.board.isMatch(i);
      view.update(dt, this.time, waving);
      this.glows[i].visible = waving;
      this.glows[i].scale.setScalar(1 + Math.sin(this.time * 5) * 0.06);
    });
    this.cursor.root.position.copy(this.layout.burrows[this.cursor.index]);
    this.again.hidden = !this.session.isPlaying;
  };

  private reset(): void {
    this.board.clear();
    this.views.forEach((view) => view.hide());
    WELCOME.forEach(([burrow, critter]) => this.views[burrow].appear(critter));
    this.sign.show(null);
    this.chimes.length = 0;
    this.beat = 'waiting';
    this.round = 0;
    this.skill = 0;
    this.prompt = null;
    this.tally = { pops: 0, misses: 0, cleanRounds: 0 };
    this.cursor.root.visible = false;
    this.cursor.index = 4;
    this.showProgress();
  }

  private startRound(): void {
    this.views.forEach((view) => view.leave());
    this.prompt = createPrompt(this.band, this.round, this.skill, this.rng, this.prompt ?? undefined);
    this.sign.show(this.prompt);
    this.hintSpoken = false;
    this.beat = 'reveal';
    this.beatLeft = REVEAL_SECONDS;
    this.showProgress();
    this.ctx.services.audio.say(this.prompt.speech);
  }

  private openRound(): void {
    if (!this.prompt) return;
    this.beat = 'round';
    this.board.begin(this.prompt, tuningFor(this.band, this.skill));
  }

  private winRound(): void {
    this.beat = 'cheer';
    this.beatLeft = CHEER_SECONDS;
    if (this.board.misses === 0) this.tally.cleanRounds += 1;
    this.skill = adaptSkill(this.skill, this.board);
    this.board.clear();
    this.views.forEach((view) => view.cheer());
    this.sign.wave();
    this.particles.burst(this.sign.corner.getWorldPosition(this.spot), { count: 14, speed: 6 });
    this.chime('star', 0.45);
    this.session.toast(pick(PRAISE, this.rng));
    this.showProgress();
  }

  private nextRound(): void {
    this.round += 1;
    if (this.round < ROUND_COUNT) {
      this.startRound();
      return;
    }
    this.beat = 'waiting';
    const stars = starsFor(this.tally, this.band);
    this.session.finish({
      score: scoreFor(this.tally),
      stars,
      coins: coinsFor(this.tally),
      headline: HEADLINES[stars],
      stats: [['Happy critters', String(this.tally.pops)]],
    });
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.session.isPlaying || this.stage.paused || event.button !== 0) return;
    this.cursor.root.visible = false;
    const burrow = this.taps.find(event, this.layout.burrows, (i) => this.board.critterAt(i) !== null);
    if (burrow >= 0) {
      this.cursor.index = burrow;
      this.tap(burrow);
    } else if (this.taps.hits(this.sign.root)) {
      this.sayAgain();
    }
  };

  private useCursor(): void {
    if (this.cursor.root.visible) this.tap(this.cursor.index);
    else this.cursor.root.visible = true;
  }

  private tap(burrow: number): void {
    const critter = this.board.critterAt(burrow);
    const result = this.board.tap(burrow);
    if (!critter || result === 'none') {
      this.puff(burrow);
      return;
    }
    if (result === 'pop') this.celebrate(burrow, critter);
    else this.giggleNo(burrow, critter);
  }

  private celebrate(burrow: number, critter: Critter): void {
    if (!this.prompt) return;
    const done = this.prompt.need - this.board.remaining;
    this.tally.pops += 1;
    this.views[burrow].happy();
    this.sign.fill(done);
    this.particles.burst(this.spot.copy(this.layout.burrows[burrow]).setY(1.8), { count: 18, speed: 6, size: 0.2 });
    this.particles.burst(this.sign.slotPosition(done - 1, this.spot), { count: 5, speed: 2.5, size: 0.14, colors: [CRITTER_COLORS[critter.color]] });
    // Three quick chirps are the nearest the synthesiser gets to a giggle.
    this.ctx.services.audio.play('pop');
    this.chime('pop', 0.16);
    this.chime('jump', 0.3);
    this.chime('pop', 0.46);
    this.showProgress();
    if (this.board.remaining === 0) {
      this.ctx.services.audio.say(`${numberWord(done)}! ${pick(PRAISE, this.rng)}`);
      this.winRound();
    } else {
      this.ctx.services.audio.say(`${numberWord(done)}!`);
    }
  }

  private giggleNo(burrow: number, critter: Critter): void {
    if (!this.prompt) return;
    this.tally.misses += 1;
    this.views[burrow].nope();
    this.sign.wave();
    this.ctx.services.audio.play('oops');
    this.ctx.services.audio.say(describeMiss(this.prompt, critter));
  }

  private readonly sayAgain = (): void => {
    if (!this.prompt || !this.session.isPlaying || this.stage.paused) return;
    this.sign.wave();
    this.ctx.services.audio.say(this.prompt.speech);
  };

  private showProgress(): void {
    // The session resets the world while it is still being constructed.
    const session = this.session as GameSession | undefined;
    session?.setHud('round', 'Round', `${Math.min(this.round + 1, ROUND_COUNT)}/${ROUND_COUNT}`);
    session?.setHud('score', 'Score', scoreFor(this.tally));
  }

  private puff(burrow: number): void {
    const at = this.spot.copy(this.layout.burrows[burrow]).setY(0.3);
    this.particles.burst(at, { colors: [0xb9753f, 0xd79b62], count: 7, speed: 3.2, size: 0.15, life: 0.5 });
  }

  private chime(sound: SoundName, delay: number): void {
    this.chimes.push({ in: delay, sound });
  }

  private playChimes(dt: number): void {
    for (let i = this.chimes.length - 1; i >= 0; i -= 1) {
      this.chimes[i].in -= dt;
      if (this.chimes[i].in <= 0) this.ctx.services.audio.play(this.chimes.splice(i, 1)[0].sound);
    }
  }

  /** Lays the garden out again whenever the screen changes shape. */
  private fitScreen(): void {
    const { clientWidth: width, clientHeight: height } = this.stage.renderer.domElement;
    const key = `${width}x${height}`;
    if (key === this.framedFor || width === 0 || height === 0) return;
    this.framedFor = key;
    this.layout = gardenLayout(width < height * 1.15);
    this.garden.placeBurrows(this.layout.burrows);
    this.views.forEach((view, i) => view.root.position.copy(this.layout.burrows[i]));
    this.glows.forEach((glow, i) => glow.position.copy(this.layout.burrows[i]).setY(0.22));
    const { at, scale, turn } = this.layout.sign;
    this.sign.root.position.copy(at);
    this.sign.root.scale.setScalar(scale);
    this.sign.root.rotation.set(-0.2, turn, 0);
    const { camera } = this.stage;
    frameGarden(camera, this.layout, width, height);
    this.sign.root.updateMatrixWorld(true);
    this.sign.corner.getWorldPosition(this.spot).project(camera);
    this.again.style.left = `${Math.max(44, ((this.spot.x + 1) / 2) * width)}px`;
    this.again.style.top = `${Math.min(height - 48, ((1 - this.spot.y) / 2) * height)}px`;
  }
}
