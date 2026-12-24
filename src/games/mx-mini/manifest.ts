import type { GameManifestV1 } from '../../contracts/arcade';

export const MX_MINI_MANIFEST: GameManifestV1 = {
  id: 'mx-mini',
  name: 'MX Mini',
  route: '/games/mx-mini',
  description: 'Race three laps of dirt, hit the jumps and land tricks.',
  tags: ['racing', 'motocross'],
  ageBand: { min: 6, max: 12 },
  cabinetType: 'racing',
  vehicleSupport: 'none',
  launchMode: 'load-screen',
};
