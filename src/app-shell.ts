import { canLaunchForProfile } from './age-policy';
import type { ArcadeServices, KernelContext } from './contracts/arcade';
import { ArcadeAudio } from './engine/audio';
import { el } from './engine/game-session';
import { createCritterPopPlugin } from './games/critter-pop/plugin';
import { createMxMiniPlugin } from './games/mx-mini/plugin';
import { createSmashYardPlugin } from './games/smash-yard/plugin';
import { createGaragePlugin } from './garage/plugin';
import { GarageStore, VEHICLE_CLASS_REGISTRY } from './garage-store';
import { Kernel, PluginRegistry, type NavigationResult } from './kernel';
import { createLobbyPlugin } from './lobby/plugin';
import { ParentGateChallenge } from './parent-gate';
import { openProfileScreen } from './profile-screen';
import { InMemoryStorage, ProfileStore, type StorageLike } from './profile-store';
import { ProgressStore } from './progress-store';
import { buildTelemetryPayload, TelemetryBus } from './telemetry';

export const HUB_ROUTE = '/lobby';
const ERROR_TOAST_MS = 4500;

export async function startArcade(app: HTMLElement): Promise<void> {
  // Dev only: ?play=/games/mx-mini skips setup with a throwaway driver.
  const devRoute = import.meta.env.DEV ? new URLSearchParams(location.search).get('play') : null;
  const storage = devRoute ? new InMemoryStorage() : openStorage();

  const telemetry = new TelemetryBus();
  const parentGate = new ParentGateChallenge();
  const profiles = new ProfileStore(storage, parentGate, telemetry);
  const progress = new ProgressStore(storage, profiles);
  const garage = new GarageStore(storage, profiles, telemetry);
  const audio = new ArcadeAudio();
  unlockAudioOnFirstGesture(audio);

  const mount = el('main', 'arcade-mount');
  const curtain = el('div', 'curtain');
  curtain.append(el('span', '', 'Loading…'));
  app.append(mount, curtain);

  const showError = (message: string) => {
    const toast = el('p', 'error-toast', message);
    toast.setAttribute('role', 'alert');
    app.append(toast);
    window.setTimeout(() => toast.remove(), ERROR_TOAST_MS);
  };

  const navigate = async (route: string): Promise<NavigationResult> => {
    curtain.classList.add('curtain--closed');
    audio.stopMusic();
    const result = await kernel.navigateTo(route);
    curtain.classList.remove('curtain--closed');
    if (result.errorMessage) showError(result.errorMessage);
    return result;
  };

  const services: ArcadeServices = {
    audio,
    navigate,
    exitToHub: () => navigate(HUB_ROUTE),
    openProfiles: () => openProfileScreen({ app, profiles, parentGate, audio, onReady: enterArcade }),
    getActiveVehicle: () => garage.getActiveVehicle()?.graph ?? VEHICLE_CLASS_REGISTRY[0].defaultGraph,
    recordResult: (gameId, result) => {
      const recorded = progress.recordResult(gameId, result);
      const { score, stars } = result;
      telemetry.emit('game_completed', buildTelemetryPayload({ profile: context.profile, gameId, score, stars }));
      return recorded;
    },
    getGameProgress: (gameId) => progress.getGameProgress(gameId),
    getCoins: () => progress.getCoins(),
  };

  const context: KernelContext = {
    profile: profiles.getActiveProfile(),
    agePolicy: { canLaunch: canLaunchForProfile },
    telemetry,
    mount,
    services,
  };

  const registry = new PluginRegistry();
  registry.register(createLobbyPlugin({ progress }));
  registry.register(createGaragePlugin({ garage, progress }));
  registry.register(createMxMiniPlugin());
  registry.register(createSmashYardPlugin());
  registry.register(createCritterPopPlugin());

  const kernel = new Kernel(context, registry, {
    emit: (event) => console.error('[kernel]', event),
  });

  function enterArcade(): void {
    context.profile = profiles.getActiveProfile();
    void navigate(HUB_ROUTE);
  }

  if (devRoute) {
    const challenge = parentGate.createChallenge();
    parentGate.verifyAnswer(challenge, challenge.answer);
    profiles.createProfile({ name: 'Dev', ageBandId: 'age-6-8' });
    context.profile = profiles.getActiveProfile();
    for (let i = 0; i < 10; i += 1) progress.recordResult('dev', { score: 0, stars: 3, coins: 50 });
    await navigate(devRoute);
  } else if (context.profile) {
    enterArcade();
  } else {
    services.openProfiles();
  }
}

/** Private browsing can refuse localStorage; the arcade still works, it just forgets on refresh. */
function openStorage(): StorageLike {
  try {
    const probeKey = 'kidz-gamez.probe';
    localStorage.setItem(probeKey, '1');
    localStorage.removeItem(probeKey);
    return localStorage;
  } catch {
    return new InMemoryStorage();
  }
}

function unlockAudioOnFirstGesture(audio: ArcadeAudio): void {
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}
