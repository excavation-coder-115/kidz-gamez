# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Package manager is **Bun** (`bun@1.2.13`). npm works as a fallback but prefer Bun.

- `bun install` — install dependencies
- `bun run dev` — Vite dev server
- `bun run build` — typecheck (`tsc --noEmit`), Vite build, then asset budget check
- `bun run check` — typecheck only
- `bun test` — run full Bun test suite (tests use `bun:test`)
- `bun test tests/t04-manifest-loader.test.ts` — run a single test file
- `bun test --test-name-pattern "kernel"` — filter by test name
- `bun run build:asset-budget` — verify `dist/` total ≤ 15 MB
- `bun run perf:first-interactive` — measure first-interactive against the desktop-mid profile (2500 ms budget)

## Architecture

Browser-based 3D arcade lobby (Vite + TypeScript + Three.js). The product target is a parent-gated, profile-scoped lobby where kids drive a custom vehicle and launch per-game "cabinets". `docs/v2-experience-plan.md` describes the current experience; V1 (`docs/v1-execution-plan.md`) is broken into tasks T01–T10 under `docs/tasks/`.

### Boot flow (`src/main.ts` → `src/app-shell.ts`)

1. Probe WebGL + device via `runtime-guardrails.decideBootPath`; may short-circuit to an "unsupported device" card.
2. `startArcade` builds the stores, `KernelContext` and plugins. With an active profile it opens `/lobby`; otherwise `profile-screen.ts` runs the parent gate and profile creation.
3. All navigation goes through `ctx.services.navigate`, which draws the loading curtain and shows errors.

In dev, `/?play=<route>` skips setup with a throwaway in-memory driver.

### Engine (`src/engine/`)

Every scene uses `createStage` (renderer, loop, input, disposal). Games also use `GameSession` (how-to card, countdown, HUD, pause, results). Don't create a second renderer, animation loop or window key listener in a scene. `update(dt)` is sub-stepped, so read one-shot actions with `input.consumePress`. Vehicles face +Z at heading 0. See `docs/game-template.md` for adding a game.

### Kernel + plugin model (`src/kernel.ts`, `src/contracts/arcade.ts`)

`ArcadePlugin` is the unit of game integration. Each plugin declares an `id`, `route`, optional `manifest`, and lifecycle: `canLaunch(profile)`, `createScene(ctx)`, `onEnter`, `onExit`. `PluginRegistry` enforces unique ids/routes; `Kernel` drives navigation and emits typed `KernelLogEvent`s with codes `DUPLICATE_PLUGIN_ID | ROUTE_NOT_FOUND | CAN_LAUNCH_DENIED | LIFECYCLE_FAILURE`. On lifecycle failure the kernel falls back to the lobby/hub (see `lobby-launch.ts` and the recent fix `f3aea4c`).

`KernelContext` injects the active `ChildProfile`, an `agePolicy.canLaunch` resolver, a `telemetry.emit` sink, and `services` (audio, navigation, active vehicle, results and coins) — plugins must go through this context rather than reaching for globals.

### Domain modules (under `src/`)

- `parent-gate.ts`, `profile-store.ts` — parent challenge gate and child profile CRUD.
- `age-policy.ts` — derives launch permission and cabinet lock state from `manifest.ageBand` vs profile.
- `manifest-loader.ts` + `schemas/game-manifest.v1.schema.json` — typed loader for `GameManifestV1`.
- `garage-store.ts`, `vehicle-validator.ts`, `builder-scene.ts` + `schemas/vehicle-graph.v1.schema.json` — vehicle class system, snap-module builder, and shared validator/auto-fix used by both shop and lobby runtime. Part cap is 60.
- `progress-store.ts` — stars, best scores, coins and unlocked garage items per profile.
- `vehicle-mesh.ts`, `vehicle-stats.ts`, `vehicle-paints.ts` — turn a `VehicleGraphV1` into a model and driving stats.
- `lobby-launch.ts` — interaction/launch handoff from lobby cabinet to plugin scene; on non-lifecycle launch failures it returns to lobby instead of unsupported-hub.
- `telemetry.ts` — funnel events; canonical event list lives in `docs/telemetry-events.md`.
- `device-capability.ts` + `runtime-guardrails.ts` — capability probing and boot-path decision; pairs with the asset/perf budget scripts.

### Schema versioning

`GameManifestV1` and `VehicleGraphV1` are explicitly versioned (`schemaVersion: 1`). When evolving these, add a new versioned type rather than mutating V1, and keep JSON schemas in `src/schemas/` aligned with the TS contracts in `src/contracts/arcade.ts`.

### Tests

Tests are colocated under `tests/` and named `tNN-*.test.ts`, T01–T10 mapping 1:1 to the task docs in `docs/tasks/TNN-*.md` and T11 onwards covering V2. Use `bun:test` (`describe`, `test`, `expect`) — not Jest/Vitest. When adding behavior to a task module, extend the matching `tNN` file.

### Scripts

`scripts/check-asset-budget.mjs` and `scripts/measure-first-interactive.mjs` are CI-style guardrails wired into `package.json`. The asset budget runs as part of `bun run build`; the perf script is run on demand, but it currently prints hardcoded numbers rather than measuring.
