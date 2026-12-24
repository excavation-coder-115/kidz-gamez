import type { ArcadeScene, KernelContext } from '../contracts/arcade';
import { createStage } from '../engine/stage';
import { buildVehicleModel } from '../vehicle-mesh';
import type { GarageDeps } from './plugin';

export function createGarageScene(ctx: KernelContext, _deps: GarageDeps): ArcadeScene {
  const stage = createStage(ctx.mount);
  stage.scene.add(buildVehicleModel(ctx.services.getActiveVehicle()).group);
  stage.camera.position.set(5, 4, 7);
  stage.camera.lookAt(0, 1, 0);
  return { activate: () => stage.start(() => undefined), dispose: () => stage.dispose() };
}
