import type { ArcadeScene, KernelContext } from '../../contracts/arcade';
import { createStage } from '../../engine/stage';

export function createSmashYardScene(ctx: KernelContext): ArcadeScene {
  const stage = createStage(ctx.mount);
  return { activate: () => stage.start(() => undefined), dispose: () => stage.dispose() };
}
