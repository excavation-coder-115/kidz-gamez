import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { ball, box, cylinder, mergeParts, part, toyMaterial, toyMesh } from './mesh-kit';
import { createPose, trickPose, type Pose } from './poses';
import type { Rider } from './rider';
import { createTrackPoint, groundHeight, sampleTrack } from './track';

export interface RiderColors {
  paint: number;
  suit: number;
}

const MODEL_SCALE = 1.2;
const WHEEL_RADIUS = 0.46;
const AXLES = [0.92, -0.86];
/** The bike spins around its middle, not its tyres. */
const PIVOT_HEIGHT = 0.95;
const LIMBS = 4;
const SEGMENTS_PER_RIDER = LIMBS * 2;

interface BikeRig {
  root: THREE.Group;
  pivot: THREE.Group;
  torso: THREE.Mesh;
  spin: number;
  pitch: number;
  roll: number;
  squash: number;
  /** Set while the bike stands on the podium. */
  cheering: boolean;
}

/** All six bikes. Bodies are separate meshes; wheels and limbs are shared instanced meshes. */
export class BikeSquad {
  readonly group = new THREE.Group();
  readonly rigs: BikeRig[];
  private readonly wheels: THREE.InstancedMesh;
  private readonly limbs: THREE.InstancedMesh;
  private readonly pose = createPose();
  private time = 0;

  constructor(colors: RiderColors[]) {
    this.rigs = colors.map((entry) => this.createRig(entry));
    this.wheels = new THREE.InstancedMesh(wheelGeometry(), toyMaterial(), colors.length * 2);
    this.limbs = new THREE.InstancedMesh(box(1, 1, 1), new THREE.MeshStandardMaterial(), colors.length * SEGMENTS_PER_RIDER);
    const color = new THREE.Color();
    colors.forEach(({ suit }, r) => {
      const segmentColors = [suit, PALETTE.cream, suit, PALETTE.cream, PALETTE.ink, PALETTE.white, PALETTE.ink, PALETTE.white];
      segmentColors.forEach((value, k) => this.limbs.setColorAt(r * SEGMENTS_PER_RIDER + k, color.set(value)));
    });
    for (const mesh of [this.wheels, this.limbs]) {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  /** Bikes follow the simulation unless they are standing on the podium. */
  update(riders: Rider[], dt: number): void {
    this.time += dt;
    this.rigs.forEach((rig, i) => {
      if (rig.cheering) this.poseCheering(rig, i);
      else this.poseOnTrack(rig, riders[i], dt);
      this.applyTorso(rig, this.pose);
      this.placeWheels(rig, i);
      this.placeLimbs(rig, i, this.pose);
    });
    this.wheels.instanceMatrix.needsUpdate = true;
    this.limbs.instanceMatrix.needsUpdate = true;
  }

  squash(index: number, amount: number): void {
    this.rigs[index].squash = Math.min(1, amount);
  }

  reset(): void {
    for (const rig of this.rigs) Object.assign(rig, { pitch: 0, roll: 0, squash: 0, cheering: false });
  }

  placeOnPodium(index: number, x: number, y: number, z: number, heading: number): void {
    const rig = this.rigs[index];
    rig.cheering = true;
    rig.root.position.set(x, y, z);
    rig.root.rotation.set(0, heading, 0);
    rig.root.scale.setScalar(MODEL_SCALE);
    rig.pivot.rotation.set(0, 0, 0);
  }

  private poseCheering(rig: BikeRig, index: number): void {
    trickPose(null, 0, this.pose);
    const bounce = Math.abs(Math.sin(this.time * 5 + index));
    this.pose.riderUp = 0.12 + bounce * 0.22;
    this.pose.riderTilt = -0.45;
    this.pose.handsFree = 1;
    rig.pivot.rotation.set(0, 0, 0);
  }

  private createRig(colors: RiderColors): BikeRig {
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    pivot.position.y = PIVOT_HEIGHT;
    const body = toyMesh(bikeParts(colors.paint));
    body.position.y = -PIVOT_HEIGHT;
    const torso = toyMesh(torsoParts(colors));
    pivot.add(body, torso);
    root.add(pivot);
    this.group.add(root);
    return { root, pivot, torso, spin: 0, pitch: 0, roll: 0, squash: 0, cheering: false };
  }

  private poseOnTrack(rig: BikeRig, rider: Rider, dt: number): void {
    const track = sampleTrack(rider.dist, trackPoint);
    const drift = Math.atan2(rider.lateral, Math.max(8, Math.abs(rider.speed)));
    const heading = Math.atan2(track.tx, track.tz) - drift * 0.9;
    rig.root.position.set(track.x - track.tz * rider.n, rider.y, track.z + track.tx * rider.n);

    const slope = rider.grounded
      ? (groundHeight(rider.dist + 0.9, rider.n) - groundHeight(rider.dist - 0.9, rider.n)) / 1.8
      : (rider.vy / Math.max(10, rider.speed)) * 0.7;
    const camber = rider.grounded
      ? (groundHeight(rider.dist, rider.n + 0.6) - groundHeight(rider.dist, rider.n - 0.6)) / 1.2
      : 0;
    const wheelie = rider.boostTime > 0 && rider.grounded ? 0.22 : 0;
    const corner = track.curvature * rider.speed * rider.speed * 0.012 + rider.lateral * 0.035;
    const shake = rider.wobble > 0 ? Math.sin(rider.wobble * 34) * rider.wobble * 0.7 : 0;
    const follow = 1 - Math.exp(-(rider.grounded ? 18 : 6) * dt);
    rig.pitch += (-Math.atan(slope) - wheelie - rig.pitch) * follow;
    rig.roll += (Math.max(-0.65, Math.min(0.65, corner)) - Math.atan(camber) * 0.6 - rig.roll) * follow;

    trickPose(rider.trick?.id ?? null, rider.trick?.time ?? 0, this.pose);
    rig.root.rotation.set(0, heading, 0);
    rig.pivot.rotation.set(rig.pitch + this.pose.pitch, this.pose.yaw + shake * 0.4, rig.roll + this.pose.roll + shake, 'YXZ');
    rig.squash = Math.max(0, rig.squash - dt * 4);
    const squash = Math.sin(rig.squash * Math.PI) * 0.28;
    rig.root.scale.set(MODEL_SCALE * (1 + squash * 0.5), MODEL_SCALE * (1 - squash), MODEL_SCALE * (1 + squash * 0.3));
    rig.spin += ((rider.speed + (rider.grounded ? 0 : 8)) * dt) / (WHEEL_RADIUS * MODEL_SCALE);
    this.pose.riderUp += rider.grounded ? Math.sin(this.time * 22 + rider.id) * 0.012 - squash * 0.5 : 0.1;
    // Tuck in for speed.
    this.pose.riderTilt += rider.boostTime > 0 ? 0.25 : 0;
  }

  private applyTorso(rig: BikeRig, pose: Pose): void {
    rig.torso.position.set(0, 1.18 - PIVOT_HEIGHT + pose.riderUp, -0.4 - pose.riderBack);
    rig.torso.rotation.x = 0.5 + pose.riderTilt;
  }

  private placeWheels(rig: BikeRig, index: number): void {
    rig.root.updateMatrixWorld(true);
    AXLES.forEach((z, k) => {
      wheelMatrix.makeRotationX(rig.spin).setPosition(0, WHEEL_RADIUS - PIVOT_HEIGHT, z);
      this.wheels.setMatrixAt(index * 2 + k, wheelMatrix.premultiply(rig.pivot.matrixWorld));
    });
  }

  private placeLimbs(rig: BikeRig, index: number, pose: Pose): void {
    for (let limb = 0; limb < LIMBS; limb += 1) {
      const side = limb % 2 === 0 ? 1 : -1;
      const isArm = limb < 2;
      const free = isArm ? pose.handsFree : pose.feetFree;
      if (isArm) root.set(side * 0.31, 0.56, 0.02);
      else root.set(side * 0.17, 0, 0);
      root.applyMatrix4(rig.torso.matrix);
      if (isArm) {
        end.set(side * 0.44, 1.46 - PIVOT_HEIGHT, 0.5);
        loose.set(side * 0.95, 1.25, -0.05);
      } else {
        end.set(side * 0.3, 0.48 - PIVOT_HEIGHT, -0.12);
        loose.set(side * (pose.handsFree > 0 ? 0.75 : 0.3), -0.72, -0.15);
      }
      end.lerp(loose.applyMatrix4(rig.torso.matrix), free);
      bend.set(side * (isArm ? 0.9 : 0.35), isArm ? 0.25 : 0.4, isArm ? -0.3 : 0.9).normalize();
      placeJoint(isArm ? 0.78 : 1);
      const slot = index * SEGMENTS_PER_RIDER + limb * 2;
      const width = isArm ? 0.17 : 0.21;
      this.placeSegment(slot, root, joint, width, rig);
      this.placeSegment(slot + 1, joint, end, width * 1.12, rig);
    }
  }

  private placeSegment(slot: number, from: THREE.Vector3, to: THREE.Vector3, width: number, rig: BikeRig): void {
    direction.subVectors(to, from);
    const length = direction.length() || 0.01;
    turn.setFromUnitVectors(UP, direction.divideScalar(length));
    middle.addVectors(from, to).multiplyScalar(0.5);
    segmentMatrix.compose(middle, turn, size.set(width, length + width * 0.4, width));
    this.limbs.setMatrixAt(slot, segmentMatrix.premultiply(rig.pivot.matrixWorld));
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const trackPoint = createTrackPoint();
const wheelMatrix = new THREE.Matrix4();
const segmentMatrix = new THREE.Matrix4();
const root = new THREE.Vector3();
const end = new THREE.Vector3();
const loose = new THREE.Vector3();
const bend = new THREE.Vector3();
const joint = new THREE.Vector3();
const direction = new THREE.Vector3();
const middle = new THREE.Vector3();
const size = new THREE.Vector3();
const turn = new THREE.Quaternion();

/** Puts the elbow or knee between `root` and `end`, pushed out along `bend`. */
function placeJoint(limbLength: number): void {
  const reach = Math.min(root.distanceTo(end), limbLength);
  const out = Math.sqrt(limbLength ** 2 - reach ** 2) / 2;
  joint.addVectors(root, end).multiplyScalar(0.5).addScaledVector(bend, out);
}

function wheelGeometry(): THREE.BufferGeometry {
  const sideways: [number, number, number] = [0, 0, Math.PI / 2];
  const parts = [
    part(cylinder(WHEEL_RADIUS, WHEEL_RADIUS, 0.2, 14), 0x2b2b33, [0, 0, 0], sideways),
    part(cylinder(0.27, 0.27, 0.22, 10), 0xd9dee8, [0, 0, 0], sideways),
    part(box(0.24, 0.5, 0.09), PALETTE.ink),
  ];
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2;
    parts.push(part(box(0.24, 0.07, 0.12), 0x3f3f4a, [0, Math.cos(angle) * WHEEL_RADIUS, Math.sin(angle) * WHEEL_RADIUS], [angle, 0, 0]));
  }
  return mergeParts(parts);
}

function bikeParts(paint: number): THREE.BufferGeometry[] {
  const steel = 0xb9c1d0;
  const parts = [
    part(box(0.36, 0.42, 0.52), PALETTE.ink, [0, 0.66, 0.05]),
    part(box(0.42, 0.12, 0.42), steel, [0, 0.8, 0.05]),
    part(box(0.4, 0.34, 0.72), paint, [0, 1.02, 0.22], [-0.18, 0, 0]),
    part(box(0.52, 0.36, 0.3), paint, [0, 0.92, 0.42], [-0.3, 0, 0]),
    part(box(0.3, 0.13, 0.95), 0x3a3f58, [0, 1.12, -0.42], [0.1, 0, 0]),
    part(box(0.32, 0.09, 0.62), paint, [0, 1.16, -1.05], [0.32, 0, 0]),
    part(box(0.3, 0.08, 0.72), paint, [0, 1.06, 1.05], [-0.16, 0, 0]),
    part(box(0.38, 0.4, 0.07), PALETTE.white, [0, 1.34, 0.74], [-0.35, 0, 0]),
    part(box(0.2, 0.2, 0.08), paint, [0, 1.34, 0.76], [-0.35, 0, 0]),
    part(box(0.95, 0.08, 0.08), PALETTE.ink, [0, 1.46, 0.5]),
    part(cylinder(0.09, 0.06, 0.8), steel, [-0.24, 0.82, -0.72], [Math.PI / 2 - 0.25, 0, 0]),
    part(box(0.66, 0.06, 0.14), steel, [0, 0.45, -0.12]),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      part(cylinder(0.05, 0.05, 1.12), PALETTE.mustard, [side * 0.17, 0.95, 0.72], [-0.4, 0, 0]),
      part(box(0.07, 0.1, 0.9), steel, [side * 0.16, 0.5, -0.48]),
      part(box(0.05, 0.34, 0.5), PALETTE.cream, [side * 0.2, 0.96, -0.72], [0.12, 0, 0]),
    );
  }
  return parts;
}

/** Origin at the hips. */
function torsoParts({ paint, suit }: RiderColors): THREE.BufferGeometry[] {
  return [
    part(box(0.42, 0.26, 0.34), PALETTE.ink, [0, 0.02, 0]),
    part(box(0.54, 0.56, 0.34), suit, [0, 0.38, 0]),
    part(box(0.56, 0.14, 0.36), PALETTE.cream, [0, 0.36, 0]),
    part(box(0.36, 0.4, 0.08), PALETTE.cream, [0, 0.4, -0.2]),
    part(ball(0.35, 2), paint, [0, 0.95, 0.04]),
    part(box(0.12, 0.08, 0.72), PALETTE.white, [0, 1.28, 0.02]),
    part(box(0.42, 0.2, 0.2), PALETTE.ink, [0, 0.93, 0.28], [-0.4, 0, 0]),
    part(box(0.46, 0.07, 0.34), PALETTE.white, [0, 1.18, 0.38], [-0.5, 0, 0]),
    part(box(0.3, 0.18, 0.24), paint, [0, 0.74, 0.3], [-0.3, 0, 0]),
  ];
}
