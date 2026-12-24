import type { ArcadePlugin } from '../../contracts/arcade';
import { MX_MINI_MANIFEST } from './manifest';

export function createMxMiniPlugin(): ArcadePlugin {
  return {
    id: MX_MINI_MANIFEST.id,
    route: MX_MINI_MANIFEST.route,
    manifest: MX_MINI_MANIFEST,
    canLaunch: () => ({ allowed: true }),
    // Loaded on demand so the arcade does not download every game up front.
    createScene: async (ctx) => (await import('./scene')).createMxMiniScene(ctx),
    onEnter: (ctx) => ctx.services.audio.playMusic('race'),
    onExit: () => undefined,
  };
}
