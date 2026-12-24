# Kidz Gamez

A browser 3D arcade for ages 3 to 12. Kids build a vehicle, drive it around a toy park, play games, and spend the coins they win on new parts.

## Run it

Needs [Bun](https://bun.sh).

```bash
bun install
bun run dev      # dev server
bun test         # unit tests
bun run build    # typecheck, build, asset budget
```

In dev, `/?play=/games/mx-mini` (or any route) skips setup with a throwaway driver who has coins to spend.

## What's inside

| Place | Route | Ages |
| --- | --- | --- |
| Lobby park | `/lobby` | all |
| Garage | `/garage` | all |
| MX Mini | `/games/mx-mini` | 6-12 |
| Smash Yard | `/games/smash-yard` | 3-12 |
| Critter Pop | `/games/critter-pop` | 3-8 |

Controls everywhere: arrow keys or WASD to move, Space for the main action, Shift for the second one, Escape to pause. Touch and gamepad work too.

Setup and switching drivers sit behind a grown-up check. Profiles, progress and vehicles stay in the browser's local storage, and nothing is sent anywhere.

## Learn more

- [V2 plan and what changed](docs/v2-experience-plan.md)
- [Adding a game](docs/game-template.md)
- [Telemetry events](docs/telemetry-events.md)
