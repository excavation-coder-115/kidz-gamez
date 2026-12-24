import * as THREE from 'three';
import './style.css';
import { annotateCabinetLockStates } from '../age-policy';
import type { ArcadeScene, KernelContext } from '../contracts/arcade';
import { ParticlePool } from '../engine/effects';
import { PALETTE } from '../engine/palette';
import { createStage } from '../engine/stage';
import { LobbyLaunchController } from '../lobby-launch';
import { loadStaticManifestV1 } from '../manifest-loader';
import { buildVehicleModel } from '../vehicle-mesh';
import { vehicleStats } from '../vehicle-stats';
import { createCar, stepCar, type CarState } from './car';
import { ChaseCamera } from './chase-camera';
import { createHud } from './hud';
import { createLandmark } from './landmarks';
import { buildingColliders, buildPlaces, chooseSpawn, ENTRANCE_SPAWN, PARK_RADIUS, solidColliders, toInteractionTarget } from './layout';
import { createPark } from './park';
import type { LobbyDeps } from './plugin';
import { createToys } from './toys';

const HUB_ROUTE = '/lobby';
const BUMP_QUIET_SECONDS = 0.5;
const DUST_INTERVAL = 0.07;
const DUST = { colors: [PALETTE.sand, PALETTE.cream], count: 2, speed: 2, size: 0.38, life: 0.6, gravity: 2 };

/** Survives leaving the lobby, so coming back lands in front of the same landmark. */
let lastVisit: { profileId: string | undefined; placeId: string } | null = null;

export function createLobbyScene(ctx: KernelContext, deps: LobbyDeps): ArcadeScene {
  const { audio } = ctx.services;
  const stage = createStage(ctx.mount, { fov: 58, shadowRange: 42 });
  stage.input.mountTouchControls({ stick: true });

  const places = buildPlaces(annotateCabinetLockStates(loadStaticManifestV1(), ctx.profile), ctx.profile);
  const colliders = solidColliders(places);
  const lastPlaceId = lastVisit?.profileId === ctx.profile?.id ? (lastVisit?.placeId ?? null) : null;
  const car = createCar(chooseSpawn(places, lastPlaceId));

  const landmarks = places.map((place) =>
    createLandmark(place, ctx.services.getGameProgress(place.id).bestStars, stage.reducedMotion),
  );
  const park = createPark(places);
  const particles = new ParticlePool(200);
  const toys = createToys(colliders, particles, audio);
  const graph = ctx.services.getActiveVehicle();
  const stats = vehicleStats(graph);
  const vehicle = buildVehicleModel(graph);
  stage.scene.add(park.group, ...landmarks.map(({ group }) => group), ...toys.meshes, particles.mesh, vehicle.group);

  const controller = new LobbyLaunchController({
    kernel: { navigateTo: ctx.services.navigate },
    hubRoute: HUB_ROUTE,
    hubSpawn: { x: ENTRANCE_SPAWN.x, y: 0, z: ENTRANCE_SPAWN.z },
    telemetry: ctx.telemetry,
    getCurrentProfile: () => ctx.profile,
  });
  controller.setCabinets(places.map(toInteractionTarget));

  let launching = false;
  const launch = async () => {
    const target = controller.getActiveCabinet();
    // The driver picker covers the park, so nothing may start underneath it.
    if (!target || launching || document.querySelector('.profile-screen')) return;
    if (target.lockedReason) {
      audio.play('oops');
      landmarks.find(({ place }) => place.id === target.id)?.shakeLock();
      void controller.interact();
      return;
    }
    launching = true;
    lastVisit = { profileId: ctx.profile?.id, placeId: target.id };
    audio.play('go');
    await controller.interact();
    launching = false;
  };

  const hud = createHud(stage.overlay, ctx, deps.progress.getTotalStars(), () => void launch());
  const camera = new ChaseCamera(stage.camera, buildingColliders(places), car);
  const burstAt = new THREE.Vector3();
  let time = 0;
  let squash = 0;
  let trampolineDip = 0;
  let bumpQuiet = 0;
  let dustWait = 0;
  let steer = 0;
  let distance = 0;
  let hasDriven = false;
  let greetedId: string | null = null;

  const puff = (count: number) => particles.burst(burstAt.set(car.x, car.y + 0.3, car.z), { ...DUST, count, speed: 4 });
  const events = {
    bounce(from: Parameters<typeof toys.squash>[0]) {
      toys.squash(from);
      audio.play('jump');
      squash = 1;
    },
    bump() {
      if (bumpQuiet > 0) return;
      bumpQuiet = BUMP_QUIET_SECONDS;
      audio.play('land');
      squash = 0.7;
      puff(6);
    },
    trampoline() {
      audio.play('jump');
      squash = 1;
      trampolineDip = 1;
    },
    land() {
      audio.play('land');
      squash = 1;
      puff(12);
    },
  };

  const update = (dt: number) => {
    steer = stage.input.x;
    if (stage.input.consumePress('action')) void launch();
    if (launching) return;
    stepCar(car, stage.input.y, steer, stats, { colliders, parkRadius: PARK_RADIUS }, events, dt);
    toys.update(car, dt);
    distance += car.speed * dt;
    bumpQuiet -= dt;
    hasDriven ||= Math.abs(car.speed) > 3;
  };

  const greet = () => {
    const target = controller.getActiveCabinet();
    hud.showTarget(target);
    if (target && target.id !== greetedId) audio.say(target.lockedReason ?? target.name ?? '');
    greetedId = target?.id ?? null;
  };

  const kickUpDust = (dt: number) => {
    dustWait -= dt;
    if (dustWait > 0 || car.vy !== 0 || Math.abs(car.speed) < stats.topSpeed * 0.55) return;
    dustWait = DUST_INTERVAL;
    const back = -1.7 * Math.sign(car.speed);
    burstAt.set(car.x + Math.sin(car.heading) * back, car.y + 0.25, car.z + Math.cos(car.heading) * back);
    particles.burst(burstAt, DUST);
  };

  const render = (dt: number) => {
    time += dt;
    controller.updatePlayerPosition({ x: car.x, y: 0, z: car.z });
    greet();
    hud.update(dt, hasDriven);

    squash = Math.max(0, squash - dt * 3);
    trampolineDip = Math.max(0, trampolineDip - dt * 3);
    park.trampoline.scale.y = 1 + Math.sin(trampolineDip * 14) * trampolineDip * 0.6;
    poseVehicle(vehicle.group, car, steer, squash, dt);
    vehicle.animate(distance, steer);
    distance = 0;
    kickUpDust(dt);

    const activeId = controller.getActiveCabinet()?.id;
    for (const landmark of landmarks) landmark.animate(time, dt, landmark.place.id === activeId);
    park.animate(stage.reducedMotion ? 0 : time);
    toys.render(time, dt);
    particles.update(dt);
    camera.update(car, dt);
    stage.sunTarget.set(car.x, 0, car.z);
  };

  // Ready before the curtain lifts, so the first frame is not a jump cut.
  render(0);
  return { activate: () => stage.start(update, render), dispose: () => stage.dispose() };
}

function poseVehicle(group: THREE.Group, car: CarState, steer: number, squash: number, dt: number): void {
  const ease = 1 - Math.exp(-10 * dt);
  const speedShare = Math.min(1, Math.abs(car.speed) / 15);
  const climb = Math.abs(car.speed) > 1 ? Math.atan2(car.vy, Math.abs(car.speed)) * Math.sign(car.speed) : 0;
  const pitch = Math.max(-0.5, Math.min(0.5, -climb * 0.8));
  group.rotation.order = 'YXZ';
  group.position.set(car.x, car.y, car.z);
  group.rotation.y = car.heading;
  group.rotation.x += (pitch - group.rotation.x) * ease;
  group.rotation.z += (steer * speedShare * -0.07 - group.rotation.z) * ease;
  const wobble = Math.sin(squash * 9) * squash * 0.22;
  group.scale.set(1 + wobble * 0.6, 1 - wobble, 1 + wobble * 0.6);
}
