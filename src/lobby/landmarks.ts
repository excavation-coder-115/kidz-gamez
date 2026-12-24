import * as THREE from 'three';
import { PALETTE } from '../engine/palette';
import { createGameModel, createGarageModel } from './landmark-models';
import type { Place } from './layout';
import { createSign, ModelKit, starGeometry, toyMaterial } from './model-kit';

export interface Landmark {
  place: Place;
  group: THREE.Group;
  animate(time: number, dt: number, active: boolean): void;
  /** Rattles the padlock on a locked landmark. */
  shakeLock(): void;
}

const SIGN_WIDTH = 13;
const SIGN_HEIGHT = 10;
const LOCKED_SIGN_COLOR = 0x7d86a3;
const PAD_FORWARD = 14;

export function createLandmark(place: Place, bestStars: number, reducedMotion: boolean): Landmark {
  const group = new THREE.Group();
  group.position.set(place.x, 0, place.z);
  group.rotation.y = place.rotation;

  const model = place.manifest ? createGameModel(place.manifest) : createGarageModel();
  const signColor = place.lockLine ? LOCKED_SIGN_COLOR : model.signColor;
  const sign = createSign(place.name, signColor, SIGN_WIDTH);
  sign.position.set(0, SIGN_HEIGHT, 7.2);
  group.add(...model.parts, createSignFrame(Boolean(place.manifest)), sign);
  if (place.manifest && !place.lockLine) group.add(createStars(bestStars));

  const lock = place.lockLine ? createLock() : null;
  if (lock) group.add(createBarrier(), lock);
  const pad = lock ? null : createPad(model.signColor);
  const arrow = lock ? null : createArrow(model.signColor);
  if (pad && arrow) group.add(pad, arrow);
  model.animate(1);

  let shake = 0;
  let glow = 0;
  return {
    place,
    group,
    animate(time, dt, active) {
      shake = Math.max(0, shake - dt * 1.6);
      if (lock) {
        // A closed attraction stands still.
        lock.rotation.z = Math.sin(time * 38) * shake * 0.3;
        return;
      }
      if (!reducedMotion) model.animate(time);
      glow += ((active ? 1 : 0) - glow) * Math.min(1, dt * 8);
      pad?.scale.setScalar(1 + glow * 0.12 + Math.sin(time * 4) * 0.03 * glow);
      if (arrow) {
        arrow.position.y = 4.6 + Math.sin(time * 3) * 0.35;
        arrow.rotation.y = time * 1.2;
        arrow.scale.setScalar(Math.max(0.001, 1 - glow));
      }
    },
    shakeLock() {
      shake = 1;
    },
  };
}

function createSignFrame(withPosts: boolean): THREE.Object3D {
  const kit = new ModelKit();
  kit.box(SIGN_WIDTH + 0.5, SIGN_WIDTH / 4 + 0.5, 0.5, PALETTE.ink, [0, SIGN_HEIGHT, 6.9]);
  if (withPosts) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i += 1) {
        kit.tube(0.42, 0.42, 1.5, i % 2 ? PALETTE.cream : PALETTE.tomato, [side * 6.9, 0.75 + i * 1.5, 6.6]);
      }
      kit.ball(0.7, PALETTE.mustard, [side * 6.9, 12.2, 6.6]);
    }
  }
  return kit.build();
}

function createStars(won: number): THREE.Object3D {
  const material = new THREE.MeshLambertMaterial({ flatShading: true });
  const stars = new THREE.InstancedMesh(starGeometry(1.25, 0.4), material, 3);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 3; i += 1) {
    matrix.makeRotationZ((1 - i) * 0.16).setPosition((i - 1) * 3, i === 1 ? 13.6 : 13.1, 6.7);
    stars.setMatrixAt(i, matrix);
    stars.setColorAt(i, new THREE.Color(i < won ? PALETTE.mustard : 0x8c94ae));
  }
  stars.castShadow = true;
  return stars;
}

function createPad(color: number): THREE.Object3D {
  const pad = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.2, 40),
    new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, 0.06, PAD_FORWARD);
  return pad;
}

function createArrow(color: number): THREE.Object3D {
  const kit = new ModelKit();
  kit.add(new THREE.ConeGeometry(1.1, 1.5, 4), color, [0, 0, 0], [Math.PI, 0, 0]);
  kit.box(0.8, 1.2, 0.8, PALETTE.cream, [0, 1.3, 0], [0, Math.PI / 4, 0]);
  const arrow = kit.build();
  arrow.position.z = PAD_FORWARD;
  return arrow;
}

function createBarrier(): THREE.Object3D {
  const kit = new ModelKit();
  for (const side of [-1, 1]) kit.box(1, 4.4, 1, PALETTE.ink, [side * 6.4, 2.2, 9]);
  for (const y of [1.3, 3.2]) {
    for (let i = 0; i < 12; i += 1) {
      kit.box(1.02, 0.8, 0.5, i % 2 ? PALETTE.white : PALETTE.tomato, [-5.6 + i * 1.02, y, 9]);
    }
  }
  return kit.build();
}

function createLock(): THREE.Object3D {
  const kit = new ModelKit();
  kit.add(new THREE.TorusGeometry(1.1, 0.32, 8, 16, Math.PI), 0xb9c1d4, [0, -0.7, 0]);
  for (const side of [-1, 1]) kit.tube(0.32, 0.32, 1, 0xb9c1d4, [side * 1.1, -1.1, 0]);
  kit.box(3.6, 2.8, 1.1, PALETTE.mustard, [0, -2.8, 0]);
  kit.tube(0.42, 0.42, 0.2, PALETTE.ink, [0, -2.5, 0.56], [Math.PI / 2, 0, 0]);
  kit.box(0.42, 1, 0.2, PALETTE.ink, [0, -3, 0.56]);
  const lock = new THREE.Mesh(kit.geometry(), toyMaterial());
  // Pivots at the shackle, so it swings like it is hanging there.
  lock.position.set(0, 5, 9.7);
  lock.castShadow = true;
  return lock;
}
