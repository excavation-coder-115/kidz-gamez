import type { ArcadeAudio } from '../engine/audio';
import type { NavigationResult } from '../kernel';

export type VehicleSupport = 'required' | 'optional' | 'none';
export type LaunchMode = 'seamless' | 'load-screen';

export interface AgeBand {
  min: number;
  max: number;
}

export interface GameManifestV1 {
  id: string;
  name: string;
  route: string;
  description: string;
  tags: string[];
  ageBand: AgeBand;
  cabinetType: 'racing' | 'puzzle' | 'builder' | 'arcade';
  vehicleSupport: VehicleSupport;
  launchMode: LaunchMode;
}

export interface VehicleGraphNodeV1 {
  id: string;
  moduleId: string;
  parentId?: string;
  socketId?: string;
  transform: {
    tx: number;
    ty: number;
    tz: number;
    rx: number;
    ry: number;
    rz: number;
    sx: number;
    sy: number;
    sz: number;
  };
}

export interface VehicleGraphV1 {
  schemaVersion: 1;
  classId: string;
  nodes: VehicleGraphNodeV1[];
  cosmetics?: {
    paintId?: string;
    decalIds?: string[];
  };
}

export interface VehicleValidationResult {
  valid: boolean;
  repaired: boolean;
  errors: string[];
  warnings: string[];
  output: VehicleGraphV1;
}

export interface ChildProfile {
  id: string;
  name: string;
  ageBand: AgeBand;
}

export interface LaunchCheck {
  allowed: boolean;
  reason?: string;
}

/** What a game hands back when a round ends. */
export interface GameResult {
  score: number;
  stars: 1 | 2 | 3;
  /** Coins picked up during play. The star bonus is added on top. */
  coins: number;
}

export interface RecordedResult {
  coinsAwarded: number;
  totalCoins: number;
  isBestScore: boolean;
}

export interface GameProgress {
  bestScore: number;
  bestStars: number;
  plays: number;
}

/** Everything a scene may ask of the arcade around it. */
export interface ArcadeServices {
  audio: ArcadeAudio;
  navigate(route: string): Promise<NavigationResult>;
  exitToHub(): Promise<NavigationResult>;
  /** Opens the driver picker, which sits behind the parent gate. */
  openProfiles(): void;
  getActiveVehicle(): VehicleGraphV1;
  recordResult(gameId: string, result: GameResult): RecordedResult;
  getGameProgress(gameId: string): GameProgress;
  getCoins(): number;
}

export interface KernelContext {
  profile: ChildProfile | null;
  agePolicy: {
    canLaunch: (manifest: GameManifestV1, profile: ChildProfile | null) => LaunchCheck;
  };
  telemetry: {
    emit: (eventType: string, payload?: unknown) => void;
  };
  mount: HTMLElement;
  services: ArcadeServices;
}

export interface ArcadeScene {
  activate(): Promise<void> | void;
  dispose(): Promise<void> | void;
}

export interface ArcadePlugin {
  id: string;
  route: string;
  /** Present on games only. Arcade spaces such as the lobby and garage have none. */
  manifest?: GameManifestV1;
  canLaunch(profile: ChildProfile | null): LaunchCheck;
  createScene(ctx: KernelContext): Promise<ArcadeScene> | ArcadeScene;
  onEnter(ctx: KernelContext): Promise<void> | void;
  onExit(ctx: KernelContext): Promise<void> | void;
}
