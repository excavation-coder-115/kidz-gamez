import './style.css';
import type { ArcadeScene, KernelContext, VehicleGraphV1 } from '../contracts/arcade';
import { createMuteButton, el } from '../engine/game-session';
import { createStage, type Stage } from '../engine/stage';
import { VEHICLE_CLASS_REGISTRY, type GarageEntry } from '../garage-store';
import { VEHICLE_PAINTS } from '../vehicle-paints';
import { GaragePanel, type TabId } from './panel';
import { PictureBooth } from './pictures';
import type { GarageDeps } from './plugin';
import {
  applyChoice,
  funName,
  isFitted,
  itemOf,
  keepOwned,
  MAX_VEHICLES,
  ownsChoice,
  PART_SLOTS,
  priceOf,
  type Choice,
  type SlotId,
} from './rules';
import { Showroom, type Focus } from './showroom';

const FREE_PAINTS = VEHICLE_PAINTS.filter((paint) => paint.cost === 0);

export function createGarageScene(ctx: KernelContext, deps: GarageDeps): ArcadeScene {
  const vehicle = deps.garage.getActiveVehicle();
  if (!vehicle) throw new Error('Pick a driver before opening the garage.');
  const stage = createStage(ctx.mount, { sky: 0x9fd9ec, fov: 34, shadowRange: 9 });
  const garage = new Garage(ctx, deps, stage, vehicle);
  return { activate: () => garage.open(), dispose: () => stage.dispose() };
}

/** Owns what is being edited: the saved vehicle, plus at most one choice the child is trying on. */
class Garage {
  private readonly panel: GaragePanel;
  private readonly showroom: Showroom;
  private tab: TabId = 'body';
  private preview: Choice | null = null;
  private dialog: HTMLElement | null = null;

  constructor(
    private readonly ctx: KernelContext,
    private readonly deps: GarageDeps,
    private readonly stage: Stage,
    private vehicle: GarageEntry,
  ) {
    this.panel = new GaragePanel(
      new PictureBooth(stage.renderer),
      {
        selectTab: (tab) => this.selectTab(tab),
        choose: (choice) => this.choose(choice),
        buy: () => this.buy(),
        selectVehicle: (id) => this.selectVehicle(id),
        addVehicle: () => this.addVehicle(),
        askToDelete: () => this.askToDelete(),
        rerollName: () => this.rerollName(),
        drive: () => this.drive(),
      },
      createMuteButton(ctx),
    );
    stage.overlay.append(this.panel.root);
    this.showroom = new Showroom(stage, this.panel.viewport, (focus) => this.tapVehicle(focus));
  }

  open(): void {
    this.redraw('body');
    this.stage.start(
      (dt) => this.showroom.update(dt),
      () => this.showroom.render(),
    );
  }

  private get shown(): VehicleGraphV1 {
    return this.preview ? applyChoice(this.vehicle.graph, this.preview) : this.vehicle.graph;
  }

  private readonly isUnlocked = (id: string): boolean => this.deps.progress.isUnlocked(id);

  private selectTab(tab: TabId): void {
    this.sound('tap');
    this.dropPreview();
    this.tab = tab;
    this.redrawPanel();
    this.showroom.focus(slotOf(tab));
  }

  private tapVehicle(focus: Focus): void {
    this.selectTab(focus === 'body' ? 'paint' : focus);
  }

  private choose(choice: Choice): void {
    this.ctx.services.audio.say(itemOf(choice)?.name ?? 'Nothing');
    const focus = focusOf(choice);
    if (!ownsChoice(choice, this.isUnlocked)) {
      this.preview = choice;
      this.sound('tap');
      this.redraw(focus);
      return;
    }

    const isNew = !isFitted(this.vehicle.graph, choice);
    this.preview = null;
    if (isNew) this.save(applyChoice(this.vehicle.graph, choice));
    this.redraw(focus);
    this.sound(isNew ? 'pop' : 'tap');
    if (isNew) this.showroom.sparkle(focus);
  }

  private buy(): void {
    const choice = this.preview;
    const price = choice && priceOf(choice);
    if (!choice || !price) return;
    const purchase = this.deps.progress.purchase(price.id, price.cost);
    if (!purchase.ok) {
      this.sound('oops');
      this.redrawPanel();
      return;
    }

    this.preview = null;
    this.save(applyChoice(this.vehicle.graph, choice));
    this.redraw(focusOf(choice));
    this.sound('buy');
    this.showroom.celebrate();
  }

  private save(graph: VehicleGraphV1): void {
    const owned = keepOwned(graph, this.vehicle.graph, this.isUnlocked);
    this.keep(this.deps.garage.updateVehicle(this.vehicle.id, { graph: owned }));
  }

  private rerollName(): void {
    this.sound('pop');
    const name = funName(Math.random, this.takenNames());
    this.keep(this.deps.garage.updateVehicle(this.vehicle.id, { name }));
    this.ctx.services.audio.say(name);
    this.redrawPanel();
  }

  private selectVehicle(id: string): void {
    this.keep(this.deps.garage.selectVehicle(id));
    this.ctx.services.audio.say(this.vehicle.name);
    this.sound('pop');
    this.redraw('body');
  }

  private addVehicle(): void {
    const { garage } = this.deps;
    const count = garage.getGarageEntries().length;
    if (count >= MAX_VEHICLES) return;
    const { defaultGraph } = VEHICLE_CLASS_REGISTRY[count % VEHICLE_CLASS_REGISTRY.length];
    const paint = FREE_PAINTS[count % FREE_PAINTS.length];
    const graph = applyChoice(defaultGraph, { kind: 'paint', paintId: paint.id });
    this.keep(garage.saveVehicle({ name: funName(Math.random, this.takenNames()), graph }));
    this.sound('good');
    this.tab = 'body';
    this.redraw('body');
    this.showroom.sparkle('body');
  }

  private askToDelete(): void {
    if (this.dialog || this.deps.garage.getGarageEntries().length < 2) return;
    this.sound('tap');
    const card = el('section', 'card garage-goodbye');
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', `Give ${this.vehicle.name} away?`);
    const keep = this.dialogButton('Keep it', 'button', () => undefined);
    const remove = this.dialogButton('Bye bye', 'button button--quiet', () => this.deleteVehicle());
    const actions = el('div', 'actions');
    actions.append(keep, remove);
    card.append(
      el('h1', '', `Give ${this.vehicle.name} away?`),
      el('p', 'goal', 'It will be gone. You keep all the parts you bought.'),
      actions,
    );
    card.addEventListener('keydown', (event) => {
      if (event.code === 'Escape') this.closeDialog();
    });
    this.dialog = card;
    this.panel.root.inert = true;
    this.stage.overlay.append(card);
    keep.focus();
  }

  private dialogButton(label: string, className: string, onClick: () => void): HTMLButtonElement {
    const button = el('button', className, label);
    button.type = 'button';
    button.addEventListener('click', () => {
      this.closeDialog();
      this.sound('tap');
      onClick();
    });
    return button;
  }

  private closeDialog(): void {
    this.dialog?.remove();
    this.dialog = null;
    this.panel.root.inert = false;
  }

  private deleteVehicle(): void {
    this.keep(this.deps.garage.deleteVehicle(this.vehicle.id));
    this.redraw('body');
  }

  private drive(): void {
    this.dropPreview();
    this.sound('boost');
    void this.ctx.services.exitToHub();
  }

  private dropPreview(): void {
    if (!this.preview) return;
    this.preview = null;
    this.redraw(null);
  }

  private keep(result: ReturnType<GarageDeps['garage']['updateVehicle']>): void {
    if (result.ok) this.vehicle = result.vehicle;
    else console.error('[garage]', result.error);
  }

  private takenNames(): string[] {
    return this.deps.garage.getGarageEntries().map((entry) => entry.name);
  }

  private redraw(changed: Focus | null): void {
    this.showroom.show(this.shown, changed);
    this.redrawPanel();
  }

  private redrawPanel(): void {
    this.panel.render({
      tab: this.tab,
      coins: this.deps.progress.getCoins(),
      vehicles: this.deps.garage.getGarageEntries(),
      vehicle: this.vehicle,
      shown: this.shown,
      preview: this.preview,
      isUnlocked: this.isUnlocked,
    });
  }

  private sound(name: Parameters<KernelContext['services']['audio']['play']>[0]): void {
    this.ctx.services.audio.play(name);
  }
}

function slotOf(tab: TabId): SlotId | null {
  return PART_SLOTS.find((slot) => slot.id === tab)?.id ?? null;
}

function focusOf(choice: Choice): Focus {
  return choice.kind === 'part' ? choice.slotId : 'body';
}
