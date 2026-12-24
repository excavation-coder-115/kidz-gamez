import * as THREE from 'three';
import type { ArcadeScene, KernelContext } from '../../contracts/arcade';
import { ParticlePool } from '../../engine/effects';
import { GameSession, el } from '../../engine/game-session';
import { PALETTE } from '../../engine/palette';
import { createStage } from '../../engine/stage';
import { vehicleStats } from '../../vehicle-stats';
import { BlockView } from './block-view';
import type { Block, Structure } from './blocks';
import { ChaseCamera } from './chase-camera';
import { CoinShower } from './coins';
import { Guide } from './guide';
import { FINAL_SECONDS, ROUND_SECONDS, ScoreKeeper, difficultyFor, starsFor } from './rules';
import './style.css';
import { VehicleView } from './vehicle-view';
import { BALL_RADIUS } from './toys';
import { YARD_HALF, YardWorld, type WorldEvents } from './world';
import { buildGiantBall, buildYard } from './yard';

const HUGE_SMASH_BLOCKS = 14;
const SMASH_WINDOW_SECONDS = 0.25;
const SLOW_MOTION_SECONDS = 0.5;
const SLOW_MOTION_GAP_SECONDS = 9;
const SMASH_SOUND_GAP_SECONDS = 0.09;
const LAST_ROUND_FACTOR = 2;

export function createSmashYardScene(ctx: KernelContext): ArcadeScene {
  const stage = createStage(ctx.mount, { fov: 58, fog: { near: 95, far: 230 }, shadowRange: 38 });
  const { scene, input } = stage;
  const { audio } = ctx.services;
  const graph = ctx.services.getActiveVehicle();
  const difficulty = difficultyFor(ctx.profile?.ageBand);
  const keeper = new ScoreKeeper(difficulty);

  const vehicle = new VehicleView(graph);
  const particles = new ParticlePool(500);
  const giantBall = buildGiantBall();
  const guide = new Guide();
  const camera = new ChaseCamera(stage.camera, YARD_HALF + 3, stage.reducedMotion);
  const coinTarget = new THREE.Vector3();
  const spot = new THREE.Vector3();
  let coins = 0;
  const coinShower = new CoinShower(() => {
    coins += 1;
    audio.play('coin');
  });

  let time = 0;
  let timeLeft = ROUND_SECONDS;
  let steer = 0;
  let smashSoundIn = 0;
  let recentBlocks = 0;
  let recentFor = 0;
  let slowFor = 0;
  let slowReadyIn = 0;

  const burst = (x: number, y: number, z: number, options: Parameters<ParticlePool['burst']>[1]) =>
    particles.burst(spot.set(x, y, z), options);
  const bonusFactor = () => (timeLeft <= FINAL_SECONDS ? LAST_ROUND_FACTOR : 1);

  const events: WorldEvents = {
    onKnock(block, power) {
      if (!session.isPlaying) return;
      const cheer = keeper.smash(block.kind, bonusFactor());
      if (cheer) {
        session.toast(cheer);
        audio.play('star');
      }
      recentBlocks += 1;
      recentFor = SMASH_WINDOW_SECONDS;
      if (smashSoundIn <= 0) {
        smashSoundIn = SMASH_SOUND_GAP_SECONDS;
        audio.play(power > 9 ? 'smash' : 'pop');
      }
      if (power > 6) {
        burst(block.x, block.y, block.z, { colors: [block.color, PALETTE.cream], count: 4, speed: 5, size: 0.24, life: 0.6 });
        vehicle.bump(0.1);
        camera.kick(0.12 + power * 0.008);
      }
      if (block.kind === 'gold') dropCoin(block);
    },
    onThud(block) {
      audio.play('land');
      vehicle.bump(0.3);
      camera.kick(0.35);
      burst(block.x, block.y, block.z, { colors: [0xb9c2d6, PALETTE.white], count: 10, speed: 6, size: 0.3 });
    },
    onBoom(x, y, z) {
      audio.play('smash');
      audio.play('boost');
      camera.kick(0.5);
      burst(x, y, z, { count: 60, speed: 15, size: 0.42, life: 1.4, gravity: 13 });
    },
    onFlattened(structure: Structure) {
      if (!session.isPlaying) return;
      keeper.flatten(bonusFactor());
      audio.play('good');
      burst(structure.x, 2, structure.z, { count: 24, speed: 11, size: 0.3, life: 1.2 });
    },
    onLanded(structure) {
      audio.play('land');
      dustRing(structure);
      if (Math.hypot(structure.x - world.driver.x, structure.z - world.driver.z) < 35) camera.kick(0.2);
    },
    onKick(power) {
      audio.play('pop');
      vehicle.bump(Math.min(0.25, power * 0.01));
    },
    onVehicleLanded(impact) {
      audio.play('land');
      vehicle.bump(0.35);
      camera.kick(0.25);
      const { x, y, z } = world.driver;
      burst(x, y + 0.2, z, { colors: [PALETTE.sand, PALETTE.cream], count: Math.round(impact * 1.5), speed: 6, size: 0.35, life: 0.6 });
    },
    onFenceBump() {
      audio.play('land');
      vehicle.bump(0.2);
      camera.kick(0.2);
    },
  };

  const world = new YardWorld(vehicleStats(graph), events);
  const blockView = new BlockView(world.sim.blocks);
  scene.add(buildYard(YARD_HALF), giantBall, vehicle.group, blockView.group, particles.mesh, coinShower.mesh, guide.group);

  const turbo = el('p', 'smash-yard-turbo');
  turbo.append(el('span', '', 'Turbo'));
  turbo.setAttribute('aria-hidden', 'true');
  stage.overlay.append(turbo);
  input.mountTouchControls({ stick: true, action: 'Turbo' });

  const session = new GameSession(ctx, stage, {
    gameId: 'smash-yard',
    title: 'Smash Yard',
    goal: 'Drive into the towers and knock everything over!',
    controls: [
      { keys: ['←', '↑', '→'], label: 'Drive' },
      { keys: ['Space'], label: 'Turbo smash' },
    ],
    onReset: reset,
  });

  function reset(): void {
    keeper.reset();
    coins = 0;
    timeLeft = ROUND_SECONDS;
    steer = smashSoundIn = recentBlocks = recentFor = slowFor = slowReadyIn = 0;
    coinShower.reset();
    world.reset();
    vehicle.reset();
    camera.snapTo(world.driver);
    giantBall.quaternion.identity();
    stage.overlay.classList.remove('smash-yard--hurry');
  }

  function dropCoin(block: Block): void {
    coinShower.drop(spot.set(block.x, block.y, block.z), coinTarget);
    burst(block.x, block.y, block.z, { colors: [PALETTE.mustard, PALETTE.cream], count: 14, speed: 8, size: 0.26 });
  }

  function dustRing({ x, z, radius }: Structure): void {
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      burst(x + Math.sin(angle) * radius, 0.3, z + Math.cos(angle) * radius, {
        colors: [PALETTE.sand, PALETTE.cream],
        count: 4,
        speed: 5,
        size: 0.5,
        life: 0.8,
      });
    }
  }

  function tickClock(dt: number): void {
    const before = Math.ceil(timeLeft);
    timeLeft = Math.max(0, timeLeft - dt);
    const now = Math.ceil(timeLeft);
    if (now === before) return;
    if (now === FINAL_SECONDS) {
      session.toast('Double points!');
      audio.play('go');
      stage.overlay.classList.add('smash-yard--hurry');
    } else if (now < FINAL_SECONDS && now > 0) {
      audio.play('countdown');
    }
    if (now === 0) finish();
  }

  function finish(): void {
    coinShower.collectAll();
    stage.overlay.classList.remove('smash-yard--hurry');
    const stars = starsFor(keeper.score, difficulty);
    session.finish({
      score: keeper.score,
      stars,
      coins,
      headline: stars === 3 ? 'Smash champion!' : stars === 2 ? 'Super smashing!' : 'Good smashing!',
      stats: [
        ['Blocks smashed', String(keeper.blocks)],
        ['Best combo', String(keeper.bestCombo)],
      ],
    });
  }

  /** Slows the world for a moment after a really big smash. The clock slows with it. */
  function timeScale(dt: number): number {
    recentFor -= dt;
    slowReadyIn -= dt;
    slowFor -= dt;
    if (recentFor <= 0) recentBlocks = 0;
    if (recentBlocks >= HUGE_SMASH_BLOCKS && slowReadyIn <= 0 && !stage.reducedMotion) {
      slowFor = SLOW_MOTION_SECONDS;
      slowReadyIn = SLOW_MOTION_GAP_SECONDS;
    }
    return slowFor > 0 ? 0.35 : 1;
  }

  function update(realDt: number): void {
    const dt = realDt * timeScale(realDt);
    const playing = session.isPlaying;
    time += dt;
    smashSoundIn -= realDt;
    const pressed = input.consumePress('action') || input.consumePress('alt');
    if (playing && pressed && world.driver.dash()) {
      audio.play('boost');
      vehicle.bump(0.15);
    }
    steer += ((playing ? input.x : 0) - steer) * Math.min(1, 14 * dt);
    const fromX = world.ball.x;
    const fromZ = world.ball.z;
    world.step(input.x, input.y, difficulty.assisted, playing, dt);
    rollBall(world.ball.x - fromX, world.ball.z - fromZ);
    if (playing) {
      keeper.tick(dt);
      tickClock(dt);
    }
    animateActors(dt);
  }

  const rollAxis = new THREE.Vector3();
  const roll = new THREE.Quaternion();
  function rollBall(dx: number, dz: number): void {
    const { ball } = world;
    giantBall.position.set(ball.x, ball.y, ball.z);
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-5) return;
    rollAxis.set(dz / distance, 0, -dx / distance);
    giantBall.quaternion.premultiply(roll.setFromAxisAngle(rollAxis, distance / BALL_RADIUS));
  }

  function animateActors(dt: number): void {
    const { driver } = world;
    vehicle.update(driver, steer, time, dt);
    if (driver.dashing && Math.random() < dt * 40) {
      burst(driver.x - Math.sin(driver.heading) * 2.4, 0.5, driver.z - Math.cos(driver.heading) * 2.4, {
        colors: [PALETTE.mustard, PALETTE.tomato, PALETTE.cream],
        count: 2,
        speed: 3,
        size: 0.35,
        life: 0.5,
        gravity: 2,
      });
    }
    particles.update(dt);
    coinTarget.set(driver.x, driver.y + 1.2, driver.z);
    coinShower.update(dt, coinTarget);
  }

  function render(dt: number): void {
    const { driver } = world;
    if (!stage.paused) {
      camera.update(driver, dt);
      guide.update(world.target, driver, camera, session.isPlaying, time, dt);
    }
    stage.sunTarget.set(driver.x, 0, driver.z);
    blockView.update(time, stage.camera.position);
    session.setHud('time', 'Time', Math.ceil(timeLeft));
    session.setHud('score', 'Score', keeper.score);
    session.setHud('combo', 'Combo', `×${keeper.multiplier}`);
    turbo.hidden = !session.isPlaying;
    turbo.style.setProperty('--charge', driver.dashCharge.toFixed(2));
    stage.overlay.classList.toggle('smash-yard--recharging', driver.dashCharge < 1);
  }

  return { activate: () => stage.start(update, render), dispose: () => stage.dispose() };
}
