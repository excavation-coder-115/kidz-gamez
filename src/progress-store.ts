import type { GameProgress, GameResult, RecordedResult } from './contracts/arcade';
import type { ProfileStore, StorageLike } from './profile-store';

interface ProfileProgress {
  coins: number;
  unlockedIds: string[];
  games: Record<string, GameProgress>;
}

export type PurchaseResult = { ok: true; coins: number } | { ok: false; error: string };

export const COINS_PER_STAR = 10;
const MAX_PICKUP_COINS = 50;
const EMPTY_GAME: GameProgress = { bestScore: 0, bestStars: 0, plays: 0 };

/** Coins, stars and unlocked garage items, kept per child profile on this device. */
export class ProgressStore {
  private readonly storageKey = 'kidz-gamez.progress.v1';
  private readonly profiles: Record<string, ProfileProgress>;

  constructor(
    private readonly storage: StorageLike,
    private readonly profileStore: Pick<ProfileStore, 'getActiveProfile'>,
  ) {
    this.profiles = this.load();
  }

  getCoins(): number {
    return this.read().coins;
  }

  getGameProgress(gameId: string): GameProgress {
    return { ...(this.read().games[gameId] ?? EMPTY_GAME) };
  }

  getTotalStars(): number {
    return Object.values(this.read().games).reduce((sum, game) => sum + game.bestStars, 0);
  }

  recordResult(gameId: string, result: GameResult): RecordedResult {
    const progress = this.read();
    const previous = progress.games[gameId] ?? EMPTY_GAME;
    const pickedUp = Math.max(0, Math.min(MAX_PICKUP_COINS, Math.floor(result.coins)));
    const coinsAwarded = pickedUp + result.stars * COINS_PER_STAR;

    progress.coins += coinsAwarded;
    progress.games[gameId] = {
      bestScore: Math.max(previous.bestScore, result.score),
      bestStars: Math.max(previous.bestStars, result.stars),
      plays: previous.plays + 1,
    };
    this.write(progress);

    return { coinsAwarded, totalCoins: progress.coins, isBestScore: result.score > previous.bestScore };
  }

  isUnlocked(itemId: string): boolean {
    return this.read().unlockedIds.includes(itemId);
  }

  purchase(itemId: string, cost: number): PurchaseResult {
    if (!this.profileStore.getActiveProfile()) {
      return { ok: false, error: 'Choose a child profile first.' };
    }

    const progress = this.read();
    if (progress.unlockedIds.includes(itemId)) {
      return { ok: true, coins: progress.coins };
    }
    if (progress.coins < cost) {
      return { ok: false, error: `You need ${cost - progress.coins} more coins.` };
    }

    progress.coins -= cost;
    progress.unlockedIds.push(itemId);
    this.write(progress);
    return { ok: true, coins: progress.coins };
  }

  private read(): ProfileProgress {
    const profileId = this.profileStore.getActiveProfile()?.id;
    return (profileId && this.profiles[profileId]) || { coins: 0, unlockedIds: [], games: {} };
  }

  private write(progress: ProfileProgress): void {
    const profileId = this.profileStore.getActiveProfile()?.id;
    if (!profileId) return;
    this.profiles[profileId] = progress;
    this.storage.setItem(this.storageKey, JSON.stringify({ profiles: this.profiles }));
  }

  private load(): Record<string, ProfileProgress> {
    const profiles: Record<string, ProfileProgress> = {};
    try {
      const parsed = JSON.parse(this.storage.getItem(this.storageKey) ?? '{}');
      for (const [id, value] of Object.entries<Partial<ProfileProgress>>(parsed?.profiles ?? {})) {
        profiles[id] = {
          coins: Number.isFinite(value?.coins) ? Number(value.coins) : 0,
          unlockedIds: Array.isArray(value?.unlockedIds) ? value.unlockedIds : [],
          games: value?.games && typeof value.games === 'object' ? value.games : {},
        };
      }
    } catch {
      // Unreadable progress starts fresh rather than blocking the arcade.
    }
    return profiles;
  }
}
