import type { ArcadePlugin } from '../../contracts/arcade';
import { CRITTER_POP_MANIFEST } from './manifest';

export function createCritterPopPlugin(): ArcadePlugin {
  return {
    id: CRITTER_POP_MANIFEST.id,
    route: CRITTER_POP_MANIFEST.route,
    manifest: CRITTER_POP_MANIFEST,
    canLaunch: () => ({ allowed: true }),
    // Loaded on demand so the arcade does not download every game up front.
    createScene: async (ctx) => (await import('./scene')).createCritterPopScene(ctx),
    onEnter: (ctx) => ctx.services.audio.playMusic('calm'),
    onExit: () => undefined,
  };
}
