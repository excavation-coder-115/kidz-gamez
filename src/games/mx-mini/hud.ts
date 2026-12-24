import { el } from '../../engine/game-session';
import { MAX_BOLTS, type Rider } from './rider';
import { createTrackPoint, sampleTrack, TRACK_LENGTH } from './track';

const SVG = 'http://www.w3.org/2000/svg';
const BOLT_PATH = 'M13 1 3 14h7l-3 11L18 10h-7z';

function svg(tag: string, attributes: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Minimap, boost bolts and a one-line hint: the parts of the HUD only this game needs. */
export class RaceHud {
  private readonly dots: SVGElement[];
  private readonly fills: HTMLElement[] = [];
  private readonly map: SVGElement;
  private readonly meter = el('div', 'mx-boost');
  private readonly hint = el('p', 'mx-hint');
  private readonly point = createTrackPoint();

  constructor(overlay: HTMLElement, colors: number[]) {
    const map = (this.map = svg('svg', { viewBox: '-112 -74 212 188', class: 'mx-map', 'aria-hidden': 'true' }));
    const path = this.trackPath();
    map.append(svg('path', { d: path, class: 'mx-map-edge' }), svg('path', { d: path, class: 'mx-map-road' }));
    const start = sampleTrack(0, this.point);
    map.append(svg('line', { x1: `${start.x}`, x2: `${start.x}`, y1: `${start.z - 9}`, y2: `${start.z + 9}`, class: 'mx-map-line' }));
    this.dots = colors.map((color, i) =>
      svg('circle', { r: i === 0 ? '10' : '6.5', fill: css(color), class: i === 0 ? 'mx-map-you' : 'mx-map-dot' }),
    );
    // Drawn last to first so the player's dot sits on top.
    map.append(...[...this.dots].reverse());

    for (let i = 0; i < MAX_BOLTS; i += 1) {
      const cell = el('span', 'mx-bolt');
      const fill = el('i');
      const icon = svg('svg', { viewBox: '0 0 21 26', 'aria-hidden': 'true' });
      icon.append(svg('path', { d: BOLT_PATH }));
      cell.append(fill, icon);
      this.fills.push(fill);
      this.meter.append(cell);
    }
    this.meter.setAttribute('role', 'img');
    overlay.append(map, this.meter, this.hint);
  }

  /** Hidden behind the how-to and results cards, which need the space. */
  setVisible(visible: boolean): void {
    this.map.style.visibility = this.meter.style.visibility = visible ? '' : 'hidden';
  }

  update(riders: Rider[]): void {
    riders.forEach((rider, i) => {
      const { x, z } = sampleTrack(rider.dist, this.point);
      this.dots[i].setAttribute('transform', `translate(${x.toFixed(1)} ${z.toFixed(1)})`);
    });
    const { bolts, boostTime } = riders[0];
    this.fills.forEach((fill, i) => {
      const amount = Math.max(0, Math.min(1, bolts - i));
      fill.style.transform = `scaleY(${amount.toFixed(2)})`;
      fill.parentElement?.classList.toggle('mx-bolt--full', amount === 1);
    });
    this.meter.classList.toggle('mx-boost--on', boostTime > 0);
    const label = `Boosts ready: ${Math.floor(bolts)}`;
    if (this.meter.getAttribute('aria-label') !== label) this.meter.setAttribute('aria-label', label);
  }

  setHint(text: string): void {
    if (this.hint.textContent === text) return;
    this.hint.textContent = text;
  }

  private trackPath(): string {
    let path = '';
    for (let s = 0; s < TRACK_LENGTH; s += 8) {
      const { x, z } = sampleTrack(s, this.point);
      path += `${path ? 'L' : 'M'}${x.toFixed(1)} ${z.toFixed(1)}`;
    }
    return `${path}Z`;
  }
}
