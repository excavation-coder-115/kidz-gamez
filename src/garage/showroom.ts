import * as THREE from 'three';
import type { VehicleGraphV1 } from '../contracts/arcade';
import { ParticlePool } from '../engine/effects';
import { PALETTE } from '../engine/palette';
import { disposeObject, type Stage } from '../engine/stage';
import { buildVehicleModel, type VehicleModel } from '../vehicle-mesh';
import { getSlot, partInSlot, PART_SLOTS, slotForSocket, type SlotId } from './rules';
import { buildWorkshop, TURNTABLE_HEIGHT } from './workshop';

export type Focus = SlotId | 'body';

/** Turntable angle that shows each mount off, in radians. */
const VIEW_ANGLES: Record<SlotId, number> = { wheels: -1.1, front: 0.5, back: Math.PI - 0.6, top: 0.8 };
const MARKER_OFFSETS: Partial<Record<SlotId, THREE.Vector3>> = {
  front: new THREE.Vector3(0, 0, 0.35),
  back: new THREE.Vector3(0, 0.35, 0),
  top: new THREE.Vector3(0, 0.4, 0),
};

const SPIN_SPEED = 0.35;
const KEY_TURN_SPEED = 2.4;
const DRAG_RADIANS_PER_PIXEL = 0.011;
const REST_SECONDS = 4;
const TAP_PIXELS = 9;
const MARKER_TAP_PIXELS = 38;
/** Mounts turned further away than this are behind the vehicle, where a badge would mislead. */
const MARKER_HIDE_Z = -0.8;
const BOUNCE_SECONDS = 0.55;
const HOP_SECONDS = 0.8;

/** World size the free part of the screen must always show: a turning vehicle wearing its tallest parts. */
const FRAME_WIDTH = 6.5;
const FRAME_HEIGHT = 4.3;
const FRAME_CENTER = new THREE.Vector3(0, 1.55, 0);
const CAMERA_DIRECTION = new THREE.Vector3(0, 0.3, 1).normalize();

/** The 3D half of the garage: the vehicle on its turntable, drag to spin, tap a part to pick it. */
export class Showroom {
  private readonly turntable: THREE.Group;
  private readonly particles = new ParticlePool(220);
  private readonly markers = new Map<SlotId, THREE.Group>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly scratch = new THREE.Vector3();
  private readonly bounces = new Map<THREE.Object3D, { age: number; from: number }>();
  private model: VehicleModel | null = null;
  private graph: VehicleGraphV1 | null = null;
  private yaw = 0.7;
  private targetYaw: number | null = null;
  private restFor = 0;
  private hopAge = HOP_SECONDS;
  private time = 0;
  private drag: { id: number; x: number; travelled: number } | null = null;

  constructor(
    private readonly stage: Stage,
    /** An empty element the layout leaves clear for the vehicle. */
    private readonly viewport: HTMLElement,
    private readonly onTap: (focus: Focus) => void,
  ) {
    this.turntable = buildWorkshop(stage.scene);
    stage.scene.add(this.particles.mesh);
    for (const slot of PART_SLOTS) {
      if (!slot.canBeEmpty) continue;
      const marker = createMarker();
      this.markers.set(slot.id, marker);
      this.turntable.add(marker);
    }
    this.listenForDrags(stage.renderer.domElement);
  }

  /** Swaps the vehicle on show. `changed` parts snap in with a bounce. */
  show(graph: VehicleGraphV1, changed: Focus | null): void {
    if (this.model) {
      this.turntable.remove(this.model.group);
      disposeObject(this.model.group);
      this.bounces.clear();
    }
    this.graph = graph;
    this.model = buildVehicleModel(graph);
    this.model.group.position.y = TURNTABLE_HEIGHT;
    this.turntable.add(this.model.group);

    for (const [slotId, marker] of this.markers) {
      marker.position
        .copy(this.model.mountPoint(getSlot(slotId).socketIds[0]))
        .add(MARKER_OFFSETS[slotId] ?? this.scratch.set(0, 0, 0));
      marker.position.y += TURNTABLE_HEIGHT;
    }
    if (changed) this.bounce(changed, changed === 'body' ? 0.8 : 0.35);
  }

  /** Turns the vehicle so a mount faces the camera. null goes back to slow spinning. */
  focus(slotId: SlotId | null): void {
    this.targetYaw = slotId ? VIEW_ANGLES[slotId] : null;
    this.restFor = slotId ? Infinity : 0;
    if (slotId) this.bounce(slotId, 0.85);
    for (const [id, marker] of this.markers) setMarkerActive(marker, id === slotId);
  }

  sparkle(focus: Focus): void {
    for (const point of this.effectPoints(focus)) {
      this.particles.burst(point, { count: 10, speed: 4, size: 0.14, life: 0.6 });
    }
  }

  celebrate(): void {
    this.hopAge = this.stage.reducedMotion ? HOP_SECONDS : 0;
    for (const x of [-1.6, 0, 1.6]) {
      this.particles.burst(this.scratch.set(x, 1.6, 0.6), { count: 40, speed: 10, size: 0.26, life: 1.5 });
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.particles.update(dt);
    this.turn(dt);
    this.hopAge = Math.min(HOP_SECONDS, this.hopAge + dt);
    if (this.model) {
      this.model.group.position.y = TURNTABLE_HEIGHT + Math.sin((this.hopAge / HOP_SECONDS) * Math.PI) * 0.9;
    }
    for (const [object, bounce] of this.bounces) {
      bounce.age = Math.min(BOUNCE_SECONDS, bounce.age + dt);
      object.scale.setScalar(springScale(bounce.age / BOUNCE_SECONDS, bounce.from));
      if (bounce.age >= BOUNCE_SECONDS) this.bounces.delete(object);
    }
  }

  render(): void {
    this.frameCamera();
    this.turntable.rotation.y = this.yaw;
    const pulse = this.stage.reducedMotion ? 1 : 1 + Math.sin(this.time * 4) * 0.08;
    for (const [slotId, marker] of this.markers) {
      const isEmpty = this.graph !== null && partInSlot(this.graph, slotId) === null;
      marker.visible = isEmpty && marker.getWorldPosition(this.scratch).z > MARKER_HIDE_Z;
      marker.scale.setScalar(pulse);
      marker.quaternion.copy(this.turntable.quaternion).invert().multiply(this.stage.camera.quaternion);
    }
  }

  private turn(dt: number): void {
    const keys = this.stage.input.x;
    if (keys !== 0) {
      this.yaw += keys * KEY_TURN_SPEED * dt;
      this.takeOver();
      return;
    }
    if (this.drag) return;
    if (this.targetYaw !== null) {
      const gap = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
      this.yaw += gap * (1 - Math.exp(-7 * dt));
      return;
    }
    this.restFor -= dt;
    if (this.restFor <= 0 && !this.stage.reducedMotion) this.yaw += SPIN_SPEED * dt;
  }

  /** The child is steering, so stop posing and wait a while before spinning again. */
  private takeOver(): void {
    this.targetYaw = null;
    this.restFor = REST_SECONDS;
  }

  private bounce(focus: Focus, from: number): void {
    if (!this.model || !this.graph) return;
    if (focus === 'body') {
      this.bounces.set(this.model.group, { age: 0, from });
      return;
    }
    for (const node of this.graph.nodes) {
      const part = this.model.parts.get(node.id);
      if (part && slotForSocket(node.socketId)?.id === focus) this.bounces.set(part, { age: 0, from });
    }
  }

  private effectPoints(focus: Focus): THREE.Vector3[] {
    if (!this.model) return [];
    this.turntable.rotation.y = this.yaw;
    this.turntable.updateMatrixWorld(true);
    if (focus === 'body') return [new THREE.Vector3(0, 1.8, 0)];
    const { group, mountPoint } = this.model;
    return getSlot(focus).socketIds.map((socketId) => group.localToWorld(mountPoint(socketId)));
  }

  /** Centres the vehicle in the free area, whatever shape the menus leave. */
  private frameCamera(): void {
    const { camera, renderer } = this.stage;
    const canvas = renderer.domElement.getBoundingClientRect();
    const view = this.viewport.getBoundingClientRect();
    if (canvas.height === 0 || view.width === 0 || view.height === 0) return;

    const unitsPerPixel = Math.max(FRAME_WIDTH / view.width, FRAME_HEIGHT / view.height);
    const distance = (unitsPerPixel * canvas.height) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.copy(FRAME_CENTER).addScaledVector(CAMERA_DIRECTION, distance);
    camera.lookAt(FRAME_CENTER);
    const offsetX = canvas.left + canvas.width / 2 - (view.left + view.width / 2);
    const offsetY = canvas.top + canvas.height / 2 - (view.top + view.height / 2);
    camera.setViewOffset(canvas.width, canvas.height, offsetX, offsetY, canvas.width, canvas.height);
  }

  private listenForDrags(canvas: HTMLCanvasElement): void {
    canvas.classList.add('garage-canvas');
    canvas.addEventListener('pointerdown', (event) => {
      if (this.drag) return;
      canvas.setPointerCapture(event.pointerId);
      this.drag = { id: event.pointerId, x: event.clientX, travelled: 0 };
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.drag?.id !== event.pointerId) return;
      const moved = event.clientX - this.drag.x;
      this.drag.x = event.clientX;
      this.drag.travelled += Math.abs(moved);
      if (this.drag.travelled < TAP_PIXELS) return;
      this.yaw += moved * DRAG_RADIANS_PER_PIXEL;
      this.takeOver();
    });
    canvas.addEventListener('pointerup', (event) => {
      if (this.drag?.id !== event.pointerId) return;
      const tapped = this.drag.travelled < TAP_PIXELS;
      this.drag = null;
      const hit = tapped ? this.pick(event.clientX, event.clientY) : null;
      if (hit) this.onTap(hit);
    });
    canvas.addEventListener('pointercancel', () => {
      this.drag = null;
    });
  }

  private pick(clientX: number, clientY: number): Focus | null {
    if (!this.model || !this.graph) return null;
    const { camera, renderer } = this.stage;
    const rect = renderer.domElement.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    // Markers draw on top of the vehicle, so they win. The generous radius suits small fingers.
    for (const [slotId, marker] of this.markers) {
      if (!marker.visible) continue;
      const at = marker.getWorldPosition(this.scratch).project(camera);
      const gap = Math.hypot(((at.x + 1) / 2) * rect.width - x, ((1 - at.y) / 2) * rect.height - y);
      if (gap < MARKER_TAP_PIXELS) return slotId;
    }

    this.pointer.set((x / rect.width) * 2 - 1, 1 - (y / rect.height) * 2);
    this.raycaster.setFromCamera(this.pointer, camera);
    const [hit] = this.raycaster.intersectObject(this.model.group, true);
    if (!hit) return null;
    for (const node of this.graph.nodes) {
      let object: THREE.Object3D | null = hit.object;
      const part = this.model.parts.get(node.id);
      while (object && object !== part) object = object.parent;
      if (object) return slotForSocket(node.socketId)?.id ?? 'body';
    }
    return null;
  }
}

/** Starts at `from`, overshoots and settles on 1. */
function springScale(progress: number, from: number): number {
  if (progress >= 1) return 1;
  return 1 - (1 - from) * Math.exp(-5 * progress) * Math.cos(progress * Math.PI * 3);
}

/** A round "+" badge showing where an empty mount is. */
function createMarker(): THREE.Group {
  const marker = new THREE.Group();
  const layer = (geometry: THREE.BufferGeometry, color: number, renderOrder: number) => {
    // Drawn over the vehicle, so wings and rockets never cover it.
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }));
    mesh.renderOrder = renderOrder;
    marker.add(mesh);
  };
  layer(new THREE.CircleGeometry(0.27, 24), PALETTE.teal, 10);
  layer(new THREE.CircleGeometry(0.21, 24), PALETTE.white, 11);
  layer(new THREE.PlaneGeometry(0.25, 0.075), PALETTE.teal, 12);
  layer(new THREE.PlaneGeometry(0.075, 0.25), PALETTE.teal, 12);
  return marker;
}

function setMarkerActive(marker: THREE.Group, active: boolean): void {
  const rim = marker.children[0];
  if (rim instanceof THREE.Mesh && rim.material instanceof THREE.MeshBasicMaterial) {
    rim.material.color.set(active ? PALETTE.mustard : PALETTE.teal);
  }
}
