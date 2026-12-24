import type { ArcadePlugin } from '../../contracts/arcade';
import { SMASH_YARD_MANIFEST } from './manifest';

export function createSmashYardPlugin(): ArcadePlugin {
  return {
    id: SMASH_YARD_MANIFEST.id,
    route: SMASH_YARD_MANIFEST.route,
    manifest: SMASH_YARD_MANIFEST,
    canLaunch: () => ({ allowed: true }),
    // Loaded on demand so the arcade does not download every game up front.
    createScene: async (ctx) => (await import('./scene')).createSmashYardScene(ctx),
    onEnter: (ctx) => ctx.services.audio.playMusic('smash'),
    onExit: () => undefined,
  };
}
