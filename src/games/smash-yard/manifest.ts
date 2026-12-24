import type { GameManifestV1 } from '../../contracts/arcade';

export const SMASH_YARD_MANIFEST: GameManifestV1 = {
  id: 'smash-yard',
  name: 'Smash Yard',
  route: '/games/smash-yard',
  description: 'Drive your own vehicle and knock down every block tower.',
  tags: ['driving', 'smashing'],
  ageBand: { min: 3, max: 12 },
  cabinetType: 'arcade',
  vehicleSupport: 'required',
  launchMode: 'load-screen',
};
