import type { VehicleGraphV1 } from './contracts/arcade';
import { BuilderSceneModel } from './builder-scene';
import { validateVehicleGraph } from './vehicle-validator';
import type { ProfileStore, StorageLike } from './profile-store';
import { buildTelemetryPayload } from './telemetry';

export interface VehicleClassDefinition {
  id: string;
  name: string;
  defaultGraph: VehicleGraphV1;
}

export interface GarageEntry {
  id: string;
  name: string;
  classId: string;
  graph: VehicleGraphV1;
}

interface ProfileGarageState {
  entries: GarageEntry[];
  activeVehicleId: string | null;
}

interface PersistedGarageState {
  profiles: Record<string, ProfileGarageState>;
}

export type GarageResult =
  | { ok: true; vehicle: GarageEntry }
  | { ok: false; error: string };

export const WHEEL_SOCKETS = ['wheel-left', 'wheel-right', 'wheel-rear-left', 'wheel-rear-right'];

function starterGraph(classId: string): VehicleGraphV1 {
  const builder = new BuilderSceneModel({ classId });
  const root = builder.addModule({ moduleId: 'chassis-core' });
  if (root.ok) {
    const parentId = root.node.id;
    for (const socketId of WHEEL_SOCKETS) {
      builder.addModule({ moduleId: 'wheel-standard', parentId, socketId });
    }
    builder.addModule({ moduleId: 'engine-v1', parentId, socketId: 'rear-mount' });
  }
  return builder.exportGraph();
}

export const VEHICLE_CLASS_REGISTRY: VehicleClassDefinition[] = [
  { id: 'speedster', name: 'Speedster', defaultGraph: starterGraph('speedster') },
  { id: 'hauler', name: 'Hauler', defaultGraph: starterGraph('hauler') },
  { id: 'glider', name: 'Glider', defaultGraph: starterGraph('glider') },
];

/** Saves from before V2 can be a bare chassis or miss wheels. Every vehicle in the store can be driven. */
function makeRoadReady(graph: VehicleGraphV1): VehicleGraphV1 {
  const root = graph.nodes.find((node) => !node.parentId);
  if (!root || graph.nodes.length === 1) {
    const starter = VEHICLE_CLASS_REGISTRY.find((entry) => entry.id === graph.classId) ?? VEHICLE_CLASS_REGISTRY[0];
    return structuredClone({ ...graph, nodes: starter.defaultGraph.nodes });
  }

  const opened = BuilderSceneModel.fromGraph(graph);
  if (!opened.ok) return graph;
  const moduleId = graph.nodes.find((node) => node.socketId && WHEEL_SOCKETS.includes(node.socketId))?.moduleId;
  for (const socketId of WHEEL_SOCKETS) {
    // addModule refuses occupied sockets, so existing wheels stay.
    opened.value.addModule({ moduleId: moduleId ?? 'wheel-standard', parentId: root.id, socketId });
  }
  return opened.value.exportGraph();
}

export class GarageStore {
  private readonly storageKey = 'kidz-gamez.garage.v1';
  private state: PersistedGarageState;

  constructor(
    private readonly storage: StorageLike,
    private readonly profileStore: Pick<ProfileStore, 'getActiveProfile'>,
    private readonly telemetry?: { emit: (eventType: string, payload?: unknown) => void },
    private readonly now: () => Date = () => new Date(),
  ) {
    this.state = this.load();
  }

  saveVehicle(input: { name: string; graph: VehicleGraphV1 }): GarageResult {
    const profileId = this.getActiveProfileId();
    if (!profileId) {
      return { ok: false, error: 'Choose a child profile before managing garage builds.' };
    }

    const name = input.name.trim();
    if (name.length < 2) {
      return { ok: false, error: 'Vehicle name must be at least 2 characters.' };
    }

    const validation = validateVehicleGraph(input.graph);
    if (!validation.valid) {
      return { ok: false, error: `Validation failed: ${validation.errors.join(' ')}`.trim() };
    }

    const classId = this.resolveClassId(validation.output.classId);
    const entry: GarageEntry = {
      id: this.generateVehicleId(),
      name,
      classId,
      graph: makeRoadReady({ ...validation.output, classId }),
    };

    const profileGarage = this.getOrCreateProfileGarage(profileId);
    profileGarage.entries.push(entry);
    profileGarage.activeVehicleId = entry.id;
    this.persist();
    this.emitSaved(entry.id);

    return { ok: true, vehicle: entry };
  }

  /** Changes a saved vehicle in place. Omitted fields stay as they are. */
  updateVehicle(vehicleId: string, changes: { name?: string; graph?: VehicleGraphV1 }): GarageResult {
    const profileId = this.getActiveProfileId();
    if (!profileId) {
      return { ok: false, error: 'Choose a child profile before managing garage builds.' };
    }

    const { entries } = this.getOrCreateProfileGarage(profileId);
    const index = entries.findIndex((entry) => entry.id === vehicleId);
    if (index === -1) {
      return { ok: false, error: 'Vehicle could not be found.' };
    }

    const updated = { ...entries[index] };
    if (changes.name !== undefined) {
      updated.name = changes.name.trim();
      if (updated.name.length < 2) {
        return { ok: false, error: 'Vehicle name must be at least 2 characters.' };
      }
    }
    if (changes.graph) {
      const validation = validateVehicleGraph(changes.graph);
      if (!validation.valid) {
        return { ok: false, error: `Validation failed: ${validation.errors.join(' ')}`.trim() };
      }
      updated.classId = this.resolveClassId(validation.output.classId);
      updated.graph = makeRoadReady({ ...validation.output, classId: updated.classId });
    }

    entries[index] = updated;
    this.persist();
    if (changes.graph) this.emitSaved(vehicleId);
    return { ok: true, vehicle: updated };
  }

  getGarageEntries(): GarageEntry[] {
    const profileId = this.getActiveProfileId();
    if (!profileId) {
      return [];
    }

    return [...this.getOrCreateProfileGarage(profileId).entries];
  }

  getActiveVehicle(): GarageEntry | null {
    const profileId = this.getActiveProfileId();
    if (!profileId) {
      return null;
    }

    const profileGarage = this.getOrCreateProfileGarage(profileId);
    const active = profileGarage.entries.find((entry) => entry.id === profileGarage.activeVehicleId);
    if (active) {
      return active;
    }

    if (profileGarage.entries.length > 0) {
      profileGarage.activeVehicleId = profileGarage.entries[0].id;
      this.persist();
      return profileGarage.entries[0];
    }

    const fallback = this.createDefaultEntry();
    profileGarage.entries = [fallback];
    profileGarage.activeVehicleId = fallback.id;
    this.persist();

    return fallback;
  }

  selectVehicle(vehicleId: string): GarageResult {
    const profileId = this.getActiveProfileId();
    if (!profileId) {
      return { ok: false, error: 'Choose a child profile before managing garage builds.' };
    }

    const profileGarage = this.getOrCreateProfileGarage(profileId);
    const vehicle = profileGarage.entries.find((entry) => entry.id === vehicleId);
    if (!vehicle) {
      return { ok: false, error: 'Selected vehicle could not be found.' };
    }

    profileGarage.activeVehicleId = vehicle.id;
    this.persist();

    return { ok: true, vehicle };
  }

  deleteVehicle(vehicleId: string): GarageResult {
    const profileId = this.getActiveProfileId();
    if (!profileId) {
      return { ok: false, error: 'Choose a child profile before managing garage builds.' };
    }

    const profileGarage = this.getOrCreateProfileGarage(profileId);
    const index = profileGarage.entries.findIndex((entry) => entry.id === vehicleId);
    if (index === -1) {
      return { ok: false, error: 'Vehicle could not be found.' };
    }

    const [removed] = profileGarage.entries.splice(index, 1);
    if (profileGarage.activeVehicleId === removed.id) {
      if (profileGarage.entries.length > 0) {
        profileGarage.activeVehicleId = profileGarage.entries[0].id;
      } else {
        const fallback = this.createDefaultEntry();
        profileGarage.entries = [fallback];
        profileGarage.activeVehicleId = fallback.id;
      }
    }

    const activeVehicle = this.getActiveVehicle();
    if (!activeVehicle) {
      return { ok: false, error: 'No active vehicle is available.' };
    }

    this.persist();
    return { ok: true, vehicle: activeVehicle };
  }

  private emitSaved(vehicleId: string): void {
    const profile = this.profileStore.getActiveProfile();
    this.telemetry?.emit('vehicle_saved', buildTelemetryPayload({ profile, vehicleId }, this.now));
  }

  private getActiveProfileId(): string | null {
    return this.profileStore.getActiveProfile()?.id ?? null;
  }

  private getOrCreateProfileGarage(profileId: string): ProfileGarageState {
    const existing = this.state.profiles[profileId];
    if (existing) {
      return existing;
    }

    const created: ProfileGarageState = {
      entries: [],
      activeVehicleId: null,
    };

    this.state.profiles[profileId] = created;
    return created;
  }

  private resolveClassId(classId: string): string {
    const matched = VEHICLE_CLASS_REGISTRY.find((entry) => entry.id === classId);
    return matched?.id ?? VEHICLE_CLASS_REGISTRY[0].id;
  }

  private createDefaultEntry(): GarageEntry {
    const fallbackClass = VEHICLE_CLASS_REGISTRY[0];

    return {
      id: this.generateVehicleId(),
      name: `${fallbackClass.name} Starter`,
      classId: fallbackClass.id,
      graph: structuredClone(fallbackClass.defaultGraph),
    };
  }

  private load(): PersistedGarageState {
    const raw = this.storage.getItem(this.storageKey);
    if (!raw) {
      return { profiles: {} };
    }

    try {
      const parsed = JSON.parse(raw) as PersistedGarageState;
      const profiles = typeof parsed.profiles === 'object' && parsed.profiles !== null ? parsed.profiles : {};

      const normalizedProfiles: Record<string, ProfileGarageState> = {};
      for (const [profileId, profileState] of Object.entries(profiles)) {
        const entries = Array.isArray(profileState?.entries)
          ? profileState.entries
              .filter((entry): entry is GarageEntry => typeof entry?.id === 'string')
              .map((entry) => this.restoreEntry(entry))
          : [];
        const activeVehicleId = typeof profileState?.activeVehicleId === 'string' ? profileState.activeVehicleId : null;
        normalizedProfiles[profileId] = { entries, activeVehicleId };
      }

      return { profiles: normalizedProfiles };
    } catch {
      return { profiles: {} };
    }
  }

  private restoreEntry(saved: GarageEntry): GarageEntry {
    // Even when a graph has errors, the output holds every part that could be kept.
    const { output } = validateVehicleGraph(saved.graph);
    const classId = this.resolveClassId(saved.graph?.classId ?? saved.classId);
    const name = typeof saved.name === 'string' && saved.name.trim().length >= 2 ? saved.name : 'My ride';
    return { id: saved.id, name, classId, graph: makeRoadReady({ ...output, classId }) };
  }

  private persist(): void {
    this.storage.setItem(this.storageKey, JSON.stringify(this.state));
  }

  private generateVehicleId(): string {
    return `vehicle_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
}
