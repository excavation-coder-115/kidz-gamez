# V2 plan: one connected arcade

## What the investigation found

**Built but not wired.** `main.ts` imported only the kernel, the guardrails and MX Mini. These modules had passing tests and no call site in the app:

| Module | State before V2 |
| --- | --- |
| `parent-gate`, `profile-store` | No UI. `context.profile` was always `null`. |
| `age-policy` | Replaced in `main.ts` by a stub that allowed everything. |
| `manifest-loader` | Source list was empty. |
| `lobby-launch` | There was no lobby scene, so nothing to launch from. |
| `garage-store`, `builder-scene`, `vehicle-validator` | No UI, no renderer for vehicle graphs, starter vehicles had zero parts. |
| `telemetry` (`TelemetryBus`) | Never instantiated. |

**The one game was not a game yet.** MX Mini had no start, finish, win state, sound, pause, exit or touch controls. The copy assumed a fluent reader at a keyboard. Ages 3-5 had nothing to play.

**Smaller problems.** A scene that failed during `activate` or `onEnter` was never disposed. Two quick launches could overlap. Duplicate routes silently overwrote each other. `scripts/measure-first-interactive.mjs` prints hardcoded numbers and measures nothing (still open).

## The loop

> Pick your driver → drive **your** vehicle around the hub → play a game → earn stars and coins → spend coins on parts and paint → drive the new vehicle, in the hub and in the games.

Every module above has a job in that loop.

## Shared pieces

- `src/app-shell.ts`: parent gate, profile creation, navigation curtain, error toast.
- `src/engine/`: stage (renderer, loop, disposal), input (keyboard, touch, gamepad), audio (synthesised, no asset files), effects, and the game session (how-to card, countdown, pause, results).
- `src/progress-store.ts`: stars, best scores, coins and unlocked parts, per profile, on this device only.
- `src/vehicle-mesh.ts`: turns a `VehicleGraphV1` into a Three.js model and into driving stats.

## Workstreams

Each owns its own folder, so they can be built in parallel.

| # | Workstream | Folder | Ages |
| --- | --- | --- | --- |
| A | Lobby: drivable hub, cabinets with visible locks, garage entrance | `src/lobby/` | all |
| B | Garage: snap-part builder, paint, part unlocks, vehicle switching | `src/garage/` | all |
| C | MX Mini: a real 3-lap race with boosts, coins, tricks and a podium | `src/games/mx-mini/` | 6-12 |
| D | Smash Yard: drive your vehicle through block towers against the clock | `src/games/smash-yard/` | 3-12 |
| E | Critter Pop: tap the critter that matches; spoken prompts, no reading | `src/games/critter-pop/` | 3-8 |

## Rules for every game

1. Playable within 10 seconds, understandable without reading.
2. Nobody finishes with nothing: the lowest result is one star.
3. No links out, ads, chat, real money, or data leaving the device.
4. Works with keyboard and touch. Pause and exit are always on screen.
5. Respects `prefers-reduced-motion` for shake and flashes.

## Done when

A browser run goes: parent gate → create profile → lobby → play each game → results → coins → buy a part in the garage → see it in the lobby → refresh → progress is still there.
