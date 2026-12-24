import type { ArcadePlugin } from '../contracts/arcade';
import type { GarageStore } from '../garage-store';
import type { ProgressStore } from '../progress-store';

export interface GarageDeps {
  garage: GarageStore;
  progress: ProgressStore;
}

export function createGaragePlugin(deps: GarageDeps): ArcadePlugin {
  return {
    id: 'garage',
    route: '/garage',
    canLaunch: () => ({ allowed: true }),
    createScene: async (ctx) => (await import('./scene')).createGarageScene(ctx, deps),
    onEnter: (ctx) => ctx.services.audio.playMusic('hub'),
    onExit: () => undefined,
  };
}
