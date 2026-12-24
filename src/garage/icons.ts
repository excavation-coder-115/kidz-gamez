const PATHS = {
  speed: 'M13 2 4 14h6l-1 8 9-12h-6z',
  turning: 'M4 20v-7a7 7 0 0 1 7-7h4V2l7 6-7 6v-4h-4a3 3 0 0 0-3 3v7z',
  smash: 'm12 1 2.6 5.6L20 4l-2 5.6 5 2.4-5 2.4L20 20l-5.4-2.6L12 23l-2.6-5.6L4 20l2-5.6L1 12l5-2.4L4 4l5.4 2.6z',
  tick: 'm4 12.5 3-3 3.4 3.4L17.5 5.6l3 3L10.4 19z',
  bin: 'M9 2h6l1 2h5v3H3V4h5zM5 9h14l-1.2 13H6.2z',
  plus: 'M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z',
  none: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m0 3a7 7 0 0 1 4 1.3L6.3 16A7 7 0 0 1 12 5m0 14a7 7 0 0 1-4-1.3L17.7 8A7 7 0 0 1 12 19',
  dice: 'M6 2h12a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4m1.5 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4m9 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4m-4.5 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4m9 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
};

export type IconName = keyof typeof PATHS;

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('garage-icon');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', PATHS[name]);
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
}
