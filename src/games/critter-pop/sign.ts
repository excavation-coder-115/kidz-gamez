import * as THREE from 'three';
import { PALETTE } from '../../engine/palette';
import { CRITTER_COLORS } from './critter-parts';
import { CritterModel, type CritterKit } from './critters';
import { BADGE, COLORS, type ColorName, type Prompt, type ShapeName } from './rounds';
import { badgeTile, ball, box, merge, part, rod } from './shapes';

const FACE = { width: 4.1, height: 3.3, centerY: 2.85, depth: 0.16 };
const PIXELS_PER_UNIT = 160;
const SLOT_Y = -0.86;
const TEXT_Y = -1.36;
const SLOT_RADIUS = 0.2;
const MAX_SLOTS = 6;
const FLIP_SECONDS = 0.5;

/** The picture prompt: who to pop, how many, and how many are done. */
export class PromptSign {
  readonly root = new THREE.Group();
  /** Screen-space anchor for the "hear it again" button. */
  readonly corner = new THREE.Object3D();
  private readonly board = new THREE.Group();
  private readonly picture = new THREE.Group();
  private readonly critter: CritterModel;
  private readonly splat = new THREE.Mesh();
  private readonly shape = new THREE.Mesh();
  private readonly ban: THREE.Mesh;
  private readonly beads: THREE.Mesh[];
  private readonly splats: Record<ColorName, THREE.BufferGeometry>;
  private readonly shapes: Record<ColorName, THREE.BufferGeometry>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private pending: Prompt | null = null;
  private flip = 1;
  private wiggle = 0;
  private filled = 0;

  constructor(kit: CritterKit) {
    const painted = kit.painted;
    this.canvas.width = Math.round(FACE.width * PIXELS_PER_UNIT);
    this.canvas.height = Math.round(FACE.height * PIXELS_PER_UNIT);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(FACE.width, FACE.height),
      new THREE.MeshBasicMaterial({ map: this.texture }),
    );
    face.position.z = FACE.depth;

    this.splats = fromColors((color) => createSplat(color));
    this.shapes = fromColors((color) => createShape(BADGE[color]));
    this.splat.material = this.shape.material = painted;
    this.splat.geometry = this.splats.red;
    this.shape.geometry = this.shapes.red;
    this.critter = new CritterModel(kit);
    this.ban = new THREE.Mesh(createBan(), painted);
    this.picture.add(this.critter.group, this.splat, this.shape);

    const beadGeometry = part(ball(), PALETTE.mustard, { size: [SLOT_RADIUS, SLOT_RADIUS, 0.12] });
    this.beads = Array.from({ length: MAX_SLOTS }, () => new THREE.Mesh(beadGeometry, painted));
    this.board.position.y = FACE.centerY;
    this.corner.position.set(FACE.width / 2 + 0.15, FACE.height / 2 + 0.1, 0.2);
    this.board.add(createFrame(painted), face, this.picture, this.ban, this.corner, ...this.beads);
    this.root.add(createPosts(painted), this.board);
    this.draw(null);
  }

  /** Turns the board over to a new prompt, or to its resting face. */
  show(prompt: Prompt | null): void {
    this.pending = prompt;
    this.flip = 0;
  }

  fill(count: number): void {
    this.filled = count;
  }

  slotPosition(index: number, target: THREE.Vector3): THREE.Vector3 {
    return this.beads[index].getWorldPosition(target);
  }

  wave(): void {
    this.wiggle = 1;
  }

  update(dt: number, time: number): void {
    const before = this.flip;
    this.flip = Math.min(1, this.flip + dt / FLIP_SECONDS);
    if (before < 0.5 && this.flip >= 0.5) this.draw(this.pending);
    this.board.scale.y = Math.max(0.03, Math.abs(Math.cos(this.flip * Math.PI)));
    this.wiggle = Math.max(0, this.wiggle - dt * 1.6);
    this.board.rotation.z = Math.sin(time * 22) * 0.06 * this.wiggle;
    this.picture.rotation.y = Math.sin(time * 1.3) * 0.28;
    this.picture.scale.setScalar(1 + this.wiggle * 0.12);
    this.beads.forEach((bead, i) => {
      const goal = i < this.filled ? 1 : 0;
      const size = bead.scale.x + (goal - bead.scale.x) * Math.min(1, dt * 12);
      bead.scale.setScalar(Math.max(0.001, size));
      bead.visible = size > 0.01;
    });
  }

  dispose(): void {
    [...Object.values(this.splats), ...Object.values(this.shapes)].forEach((geometry) => geometry.dispose());
  }

  private draw(prompt: Prompt | null): void {
    this.filled = 0;
    const context = this.canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#fff8e8';
    context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#26304f';
    this.arrangePicture(prompt);
    if (prompt) {
      this.drawNumber(context, prompt);
      this.drawSlots(context, prompt.groups);
    }
    write(context, prompt?.text ?? 'Critter Pop', 0, TEXT_Y, 0.44, FACE.width - 0.3);
    this.texture.needsUpdate = true;
  }

  private arrangePicture(prompt: Prompt | null): void {
    const { species, color } = prompt?.rule ?? {};
    const isShape = prompt?.kind === 'shape' || !prompt;
    this.critter.group.visible = species !== undefined;
    this.shape.visible = isShape;
    this.splat.visible = !isShape && species === undefined;
    this.ban.visible = prompt?.rule.negate === true;
    if (species) this.critter.dress(species, color ?? null);
    if (color) {
      this.splat.geometry = this.splats[color];
      this.shape.geometry = this.shapes[color];
    }
    this.critter.group.scale.setScalar(0.74);
    this.critter.group.position.y = -0.8;
    this.critter.poseArms(0.1, 0.1);
    const x = prompt && hasNumber(prompt) ? 1.05 : 0;
    this.picture.position.set(x, 0.56, 0.45);
    this.ban.position.set(x, 0.62, 0.95);
    this.ban.scale.setScalar(0.92);
    this.splat.scale.setScalar(0.76);
    this.shape.scale.setScalar(0.88);
  }

  private drawNumber(context: CanvasRenderingContext2D, prompt: Prompt): void {
    if (hasNumber(prompt)) write(context, prompt.groups.join('+'), -0.9, 0.42, prompt.groups.length > 1 ? 1.15 : 2, 1.9);
  }

  /** One hollow per pop. Sums keep their two groups apart so they can be counted. */
  private drawSlots(context: CanvasRenderingContext2D, groups: number[]): void {
    const step = SLOT_RADIUS * 2 + 0.12;
    const gap = 0.36;
    const total = groups.reduce((sum, value) => sum + value, 0);
    let x = -((total - 1) * step + (groups.length - 1) * gap) / 2;
    let index = 0;
    groups.forEach((size, group) => {
      if (group > 0) {
        write(context, '+', x - step / 2 + gap / 2, SLOT_Y, 0.44, 1);
        x += gap;
      }
      for (let i = 0; i < size; i += 1) {
        drawSlot(context, x);
        this.beads[index].position.set(x, SLOT_Y, FACE.depth + 0.06);
        index += 1;
        x += step;
      }
    });
  }
}

function hasNumber(prompt: Prompt): boolean {
  return prompt.kind === 'count' || prompt.kind === 'sum';
}

function write(context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, maxWidth: number): void {
  context.font = `${size * PIXELS_PER_UNIT}px 'Lilita One', sans-serif`;
  context.fillText(text, toPixelX(x), toPixelY(y), maxWidth * PIXELS_PER_UNIT);
}

function drawSlot(context: CanvasRenderingContext2D, x: number): void {
  context.save();
  context.beginPath();
  context.arc(toPixelX(x), toPixelY(SLOT_Y), SLOT_RADIUS * PIXELS_PER_UNIT, 0, Math.PI * 2);
  context.fillStyle = '#ecdcb6';
  context.strokeStyle = '#a98a52';
  context.lineWidth = 7;
  context.fill();
  context.stroke();
  context.restore();
}

function toPixelX(x: number): number {
  return (x + FACE.width / 2) * PIXELS_PER_UNIT;
}

function toPixelY(y: number): number {
  return (FACE.height / 2 - y) * PIXELS_PER_UNIT;
}

function createFrame(material: THREE.Material): THREE.Mesh {
  const { width, height } = FACE;
  const frame = new THREE.Mesh(
    merge([
      part(box(), PALETTE.wood, { size: [width + 0.1, height + 0.1, 0.24] }),
      ...[-1, 1].flatMap((side) => [
        part(box(), 0xa96d35, { at: [0, side * (height / 2 + 0.08), 0.05], size: [width + 0.46, 0.26, 0.42] }),
        part(box(), 0xb87a3e, { at: [side * (width / 2 + 0.08), 0, 0.05], size: [0.26, height, 0.42] }),
      ]),
    ]),
    material,
  );
  frame.castShadow = true;
  return frame;
}

function createPosts(material: THREE.Material): THREE.Mesh {
  const posts = new THREE.Mesh(
    merge([-1.3, 1.3].map((x) => part(rod(7), 0x9a622f, { at: [x, 1.4, -0.25], size: [0.17, 2.8, 0.17] }))),
    material,
  );
  posts.castShadow = true;
  return posts;
}

function createSplat(color: ColorName): THREE.BufferGeometry {
  const paint = CRITTER_COLORS[color];
  const drips = Array.from({ length: 7 }, (_, i) => {
    const angle = (i / 7) * Math.PI * 2 + 0.4;
    const reach = 0.82 + (i % 3) * 0.13;
    return part(ball(1), paint, {
      at: [Math.cos(angle) * reach, Math.sin(angle) * reach * 0.86, 0],
      size: [0.3 + (i % 2) * 0.1, 0.3 + (i % 2) * 0.1, 0.16],
    });
  });
  return merge([
    part(ball(), paint, { size: [0.95, 0.85, 0.24] }),
    ...drips,
    part(badgeTile(BADGE[color]), PALETTE.white, { at: [0, 0, 0.2], size: [0.42, 0.42, 0.3] }),
  ]);
}

function createShape(shape: ShapeName): THREE.BufferGeometry {
  return merge([
    part(badgeTile(shape), PALETTE.ink, { size: [1.02, 1.02, 0.7] }),
    part(badgeTile(shape), PALETTE.white, { at: [0, 0, 0.1], size: [0.78, 0.78, 0.7] }),
  ]);
}

function createBan(): THREE.BufferGeometry {
  return merge([
    part(new THREE.TorusGeometry(0.98, 0.1, 6, 24), 0xd92b1c),
    part(box(), 0xd92b1c, { size: [1.9, 0.17, 0.14], turn: [0, 0, -Math.PI / 4] }),
  ]);
}

function fromColors(create: (color: ColorName) => THREE.BufferGeometry): Record<ColorName, THREE.BufferGeometry> {
  return Object.fromEntries(COLORS.map((color) => [color, create(color)])) as Record<ColorName, THREE.BufferGeometry>;
}
