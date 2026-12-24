export interface VehiclePaint {
  id: string;
  name: string;
  color: number;
  /** Coins to unlock. 0 means every child starts with it. */
  cost: number;
}

export const VEHICLE_PAINTS: VehiclePaint[] = [
  { id: 'paint-tomato', name: 'Tomato', color: 0xf0523d, cost: 0 },
  { id: 'paint-teal', name: 'Teal', color: 0x1fa79a, cost: 0 },
  { id: 'paint-mustard', name: 'Mustard', color: 0xffb81f, cost: 0 },
  { id: 'paint-bubblegum', name: 'Bubblegum', color: 0xff8fb3, cost: 30 },
  { id: 'paint-plum', name: 'Plum', color: 0x7a4bb5, cost: 30 },
  { id: 'paint-midnight', name: 'Midnight', color: 0x26304f, cost: 50 },
];

export function paintColor(paintId: string | undefined): number {
  return (VEHICLE_PAINTS.find((paint) => paint.id === paintId) ?? VEHICLE_PAINTS[0]).color;
}
