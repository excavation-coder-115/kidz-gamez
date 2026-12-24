import type { VehicleGraphV1 } from '../contracts/arcade';
import { el } from '../engine/game-session';
import { VEHICLE_CLASS_REGISTRY, type GarageEntry } from '../garage-store';
import { VEHICLE_PAINTS } from '../vehicle-paints';
import { vehicleStats } from '../vehicle-stats';
import { icon, type IconName } from './icons';
import type { PictureBooth } from './pictures';
import {
  applyChoice,
  currentPaint,
  isFitted,
  MAX_VEHICLES,
  ownsChoice,
  PART_SLOTS,
  partInSlot,
  partsForSlot,
  priceOf,
  statBars,
  type Choice,
  type SlotId,
} from './rules';

export type TabId = 'cars' | 'body' | 'paint' | SlotId;

export interface GarageView {
  tab: TabId;
  coins: number;
  vehicles: GarageEntry[];
  /** As saved: only owned parts. */
  vehicle: GarageEntry;
  /** On the turntable: the saved vehicle plus the preview, if any. */
  shown: VehicleGraphV1;
  preview: Choice | null;
  isUnlocked: (id: string) => boolean;
}

export interface PanelHandlers {
  selectTab(tab: TabId): void;
  choose(choice: Choice): void;
  buy(): void;
  selectVehicle(id: string): void;
  addVehicle(): void;
  askToDelete(): void;
  rerollName(): void;
  drive(): void;
}

interface CardOptions {
  key: string;
  label: string;
  picture: Element;
  selected: boolean;
  price?: number;
  onPick: () => void;
}

const TABS: Array<{ id: TabId; name: string }> = [
  { id: 'cars', name: 'My cars' },
  { id: 'body', name: 'Shape' },
  { id: 'paint', name: 'Paint' },
  ...PART_SLOTS.map(({ id, name }) => ({ id, name })),
];

/** All of the garage's buttons. Redraws itself from a `GarageView`; it holds no state of its own. */
export class GaragePanel {
  readonly root = el('div', 'garage');
  /** Left empty for the vehicle to show through. */
  readonly viewport = el('div', 'garage-view');
  private readonly coins = el('strong');
  private readonly name = el('h1', 'garage-name');
  private readonly stats = el('dl', 'garage-stats');
  private readonly tabs = el('div', 'garage-tabs');
  private readonly items = el('div', 'garage-items');
  private readonly checkout = el('div', 'garage-checkout');

  constructor(
    private readonly booth: PictureBooth,
    private readonly handlers: PanelHandlers,
    muteButton: HTMLElement,
  ) {
    const coinChip = el('div', 'garage-coins');
    coinChip.append(el('i', 'coin'), this.coins);
    const reroll = iconButton('dice', 'New name', () => handlers.rerollName());
    const plate = el('div', 'garage-plate');
    plate.append(this.name, reroll);
    const top = el('div', 'garage-top');
    top.append(coinChip, plate, muteButton);

    const drive = el('button', 'button garage-drive', 'Drive!');
    drive.type = 'button';
    drive.addEventListener('click', () => handlers.drive());
    const dock = el('div', 'garage-dock');
    dock.append(this.stats, drive);

    this.tabs.setAttribute('role', 'group');
    this.tabs.setAttribute('aria-label', 'What to change');
    this.checkout.setAttribute('aria-live', 'polite');
    const shelf = el('div', 'garage-shelf');
    shelf.append(this.items, this.checkout);
    const panel = el('section', 'garage-panel');
    panel.append(this.tabs, shelf);
    this.root.append(top, this.viewport, dock, panel);
    this.buildStats();
  }

  render(view: GarageView): void {
    const focusedKey = this.root.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.key
      : undefined;

    this.coins.textContent = String(view.coins);
    this.name.textContent = view.vehicle.name;
    this.renderTabs(view);
    if (this.items.dataset.tab !== view.tab) this.items.scrollTop = 0;
    this.items.dataset.tab = view.tab;
    this.items.replaceChildren(...this.createItems(view));
    this.renderCheckout(view);
    this.renderStats(view);

    if (focusedKey) this.root.querySelector<HTMLElement>(`[data-key="${focusedKey}"]`)?.focus({ preventScroll: true });
    this.items.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  private renderTabs(view: GarageView): void {
    this.tabs.replaceChildren(
      ...TABS.map(({ id, name }) => {
        const tab = el('button', 'garage-tab');
        tab.type = 'button';
        tab.dataset.key = `tab-${id}`;
        tab.setAttribute('aria-pressed', String(id === view.tab));
        tab.setAttribute('aria-label', name);
        tab.append(this.tabPicture(id, view), el('span', '', name));
        tab.addEventListener('click', () => this.handlers.selectTab(id));
        return tab;
      }),
    );
  }

  private tabPicture(id: TabId, view: GarageView): Element {
    const paintId = currentPaint(view.shown);
    if (id === 'cars') return this.booth.vehicle(view.shown);
    if (id === 'body') {
      const pile = el('span', 'garage-pile');
      for (const { id: classId } of VEHICLE_CLASS_REGISTRY.filter((entry) => entry.id !== view.shown.classId)) {
        pile.append(this.booth.vehicle(applyChoice(view.shown, { kind: 'class', classId })));
      }
      return pile;
    }
    if (id === 'paint') return swatch(paintId);

    const fitted = partInSlot(view.shown, id);
    const picture = this.booth.part(fitted ?? partsForSlot(id)[0].id, paintId);
    picture.classList.toggle('is-empty', fitted === null);
    return picture;
  }

  private createItems(view: GarageView): HTMLElement[] {
    if (view.tab === 'cars') return this.createVehicleCards(view);
    if (view.tab === 'body') {
      return VEHICLE_CLASS_REGISTRY.map(({ id, name }) =>
        this.createChoiceCard(view, { kind: 'class', classId: id }, name, (graph) => this.booth.vehicle(graph)),
      );
    }
    if (view.tab === 'paint') {
      return VEHICLE_PAINTS.map(({ id, name }) =>
        this.createChoiceCard(view, { kind: 'paint', paintId: id }, name, () => swatch(id)),
      );
    }

    const slotId = view.tab;
    const paintId = currentPaint(view.shown);
    const parts = partsForSlot(slotId).map(({ id, name }) =>
      this.createChoiceCard(view, { kind: 'part', slotId, moduleId: id }, name, () => this.booth.part(id, paintId)),
    );
    if (PART_SLOTS.some((slot) => slot.id === slotId && slot.canBeEmpty)) {
      parts.unshift(
        this.createChoiceCard(view, { kind: 'part', slotId, moduleId: null }, 'Nothing', () => iconPicture('none')),
      );
    }
    return parts;
  }

  private createChoiceCard(
    view: GarageView,
    choice: Choice,
    label: string,
    picture: (graph: VehicleGraphV1) => Element,
  ): HTMLElement {
    return createCard({
      key: JSON.stringify(choice).replace(/\W+/g, '-'),
      label,
      picture: picture(applyChoice(view.vehicle.graph, choice)),
      selected: isFitted(view.shown, choice),
      price: ownsChoice(choice, view.isUnlocked) ? undefined : priceOf(choice)?.cost,
      onPick: () => this.handlers.choose(choice),
    });
  }

  private createVehicleCards(view: GarageView): HTMLElement[] {
    const cards = view.vehicles.map((entry) =>
      createCard({
        key: entry.id,
        label: entry.name,
        picture: this.booth.vehicle(entry.graph),
        selected: entry.id === view.vehicle.id,
        onPick: () => this.handlers.selectVehicle(entry.id),
      }),
    );
    if (view.vehicles.length < MAX_VEHICLES) {
      cards.push(
        createCard({
          key: 'add-vehicle',
          label: 'New one',
          picture: iconPicture('plus'),
          selected: false,
          onPick: () => this.handlers.addVehicle(),
        }),
      );
    }
    return cards;
  }

  private renderCheckout(view: GarageView): void {
    const price = view.preview && priceOf(view.preview);
    this.checkout.replaceChildren();
    if (price) this.checkout.append(...this.createCheckout(price, view.coins));
    else if (view.tab === 'cars' && view.vehicles.length > 1) {
      const remove = el('button', 'garage-remove', `Give ${view.vehicle.name} away`);
      remove.type = 'button';
      remove.prepend(icon('bin'));
      remove.addEventListener('click', () => this.handlers.askToDelete());
      this.checkout.append(remove);
    }
    this.checkout.hidden = this.checkout.childElementCount === 0;
  }

  private createCheckout(price: { name: string; cost: number }, coins: number): HTMLElement[] {
    if (coins >= price.cost) {
      const buy = el('button', 'button garage-buy', 'Buy');
      buy.type = 'button';
      buy.dataset.key = 'buy';
      buy.setAttribute('aria-label', `Buy ${price.name} for ${price.cost} coins`);
      buy.append(el('i', 'coin'), el('span', '', String(price.cost)));
      buy.addEventListener('click', () => this.handlers.buy());
      return [buy];
    }
    const missing = price.cost - coins;
    const bar = el('div', 'garage-saving');
    const fill = el('i');
    fill.style.width = `${(coins / price.cost) * 100}%`;
    bar.append(fill);
    return [
      el('strong', '', `${missing} more ${missing === 1 ? 'coin' : 'coins'} to go!`),
      bar,
      el('p', '', 'Play a game to win some.'),
    ];
  }

  private buildStats(): void {
    const icons: IconName[] = ['speed', 'turning', 'smash'];
    for (const name of icons) {
      const row = el('div');
      const label = el('dt');
      label.append(icon(name));
      const bar = el('dd');
      bar.append(el('i', 'change'), el('i', 'fill'));
      row.append(label, bar);
      this.stats.append(row);
    }
  }

  /** The solid bar is what stays; the lighter or red end shows what the choice adds or takes away. */
  private renderStats(view: GarageView): void {
    const saved = statBars(vehicleStats(view.vehicle.graph));
    statBars(vehicleStats(view.shown)).forEach((stat, i) => {
      const row = this.stats.children[i];
      const before = saved[i].value;
      row.querySelector('dt')?.setAttribute('aria-label', stat.name);
      const bar = row.querySelector('dd');
      bar?.setAttribute('aria-label', `${Math.round(stat.value * 100)} out of 100`);
      const fill = row.querySelector<HTMLElement>('.fill');
      const change = row.querySelector<HTMLElement>('.change');
      if (fill) fill.style.width = `${Math.max(0.05, Math.min(stat.value, before)) * 100}%`;
      if (change) {
        change.style.width = `${Math.max(0.05, stat.value, before) * 100}%`;
        change.classList.toggle('is-loss', stat.value < before);
      }
    });
  }
}

function createCard({ key, label, picture, selected, price, onPick }: CardOptions): HTMLElement {
  const card = el('button', 'garage-card');
  card.type = 'button';
  card.dataset.key = key;
  card.setAttribute('aria-pressed', String(selected));
  card.setAttribute('aria-label', price === undefined ? label : `${label}, ${price} coins`);
  card.append(picture, el('span', 'garage-card-name', label));
  if (price !== undefined) {
    const tag = el('span', 'garage-price');
    tag.append(el('i', 'coin'), String(price));
    card.append(tag);
  } else if (selected) {
    const tick = el('span', 'garage-tick');
    tick.append(icon('tick'));
    card.append(tick);
  }
  card.addEventListener('click', onPick);
  return card;
}

export function iconButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', 'icon-button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  button.addEventListener('click', onClick);
  return button;
}

function iconPicture(name: IconName): HTMLElement {
  const picture = el('span', 'garage-picture');
  picture.append(icon(name));
  return picture;
}

function swatch(paintId: string): HTMLElement {
  const picture = el('span', 'garage-picture garage-swatch');
  const paint = VEHICLE_PAINTS.find((entry) => entry.id === paintId) ?? VEHICLE_PAINTS[0];
  picture.style.setProperty('--paint', `#${paint.color.toString(16).padStart(6, '0')}`);
  picture.append(el('i'));
  return picture;
}
