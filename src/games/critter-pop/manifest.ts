import type { GameManifestV1 } from '../../contracts/arcade';

export const CRITTER_POP_MANIFEST: GameManifestV1 = {
  id: 'critter-pop',
  name: 'Critter Pop',
  route: '/games/critter-pop',
  description: 'Find the critter that matches and give it a pop.',
  tags: ['colors', 'counting', 'matching'],
  ageBand: { min: 3, max: 8 },
  cabinetType: 'puzzle',
  vehicleSupport: 'none',
  launchMode: 'load-screen',
};
