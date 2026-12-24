# Adding a game

1. Create `src/games/<game-id>/manifest.ts` exporting a `GameManifestV1`, and add it to `STATIC_MANIFEST_V1_SOURCE` in `src/manifest-loader.ts`. The lobby builds the cabinet and its age lock from this.
2. Create `plugin.ts` with the `ArcadePlugin`. Import `./scene` dynamically inside `createScene` so the game loads only when played.
3. Register the plugin in `src/app-shell.ts`.
4. Create `scene.ts`:
   - `createStage(ctx.mount)` for the renderer, loop, input and cleanup.
   - `new GameSession(ctx, stage, options)` for the how-to card, countdown, HUD, pause and results. Build the world first: the constructor calls `onReset()`.
   - `session.finish({ score, stars, coins, headline })` saves the result and pays out coins.
5. Keep rules in a module without Three.js or DOM, and test it in `tests/`.

Check before shipping:

- [ ] A child can start within 10 seconds without reading.
- [ ] Works with keyboard and touch, including a phone in landscape.
- [ ] The worst result is still one star.
- [ ] Replay fully resets the world.
- [ ] Shake and flashes respect `stage.reducedMotion`.
- [ ] Colour is never the only cue.
