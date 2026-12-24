import type { ArcadePlugin } from '../contracts/arcade';
import type { ProgressStore } from '../progress-store';

export interface LobbyDeps {
  progress: ProgressStore;
}

export function createLobbyPlugin(deps: LobbyDeps): ArcadePlugin {
  return {
    id: 'lobby',
    route: '/lobby',
    canLaunch: () => ({ allowed: true }),
    createScene: async (ctx) => (await import('./scene')).createLobbyScene(ctx, deps),
    onEnter: (ctx) => ctx.services.audio.playMusic('hub'),
    onExit: () => undefined,
  };
}
