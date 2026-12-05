# MAZE: notes for Claude

A first-person Three.js horror survival game that runs in the browser. You collect 3 shards, then reach the exit, while zombies hunt you.

## Architecture rules

- Vanilla JavaScript ES modules, HTML and CSS. There is no build step and no package manager. Don't add libraries.
- Three.js 0.165 loads from the unpkg CDN through the import map in `index.html` (`three` and `three/addons/`).
- `src/game.js` is the only place that wires systems together. Each module exports a `create...System({ ...deps })` factory that receives its dependencies and callbacks; modules don't import each other's systems. The per-frame loop, reset, theme switching and input live in `src/core/game-coordinator.js`.
- Imports in `game.js` carry cache-busting tags (`./x.js?v=name`). Bump a tag when you change that module. The same module imported with two different tags runs as two separate instances, so keep tags identical everywhere a module is imported (for example `maze.js`, imported by `game.js`, `funhouse.js` and `catacombs.js`; and the tests import the world files to read their tuning objects).
- World code goes in `src/world/`, enemies in `src/entities/`, weapons in `src/weapons/`, shared constants in `src/core/constants.js`, and game state in `src/core/state.js`.

## Worlds

`state.theme` selects the world. Open one directly with `?theme=...`; add `&play=1` to auto-start. In the Catacombs, `?seed=N` replays one layout. `?debug=1` shows developer readouts (currently the Catacombs seed, faint, bottom-right); without it the interface is unchanged.

| World | Theme | Code |
|---|---|---|
| Mirror Maze | `mirror` (default) | `src/world/maze.js`, layout `MAZE` in `src/core/constants.js` |
| Haunted Forest | `forest` | `src/world/forest.js`, Blood Moon altars in `src/features/blood-moon.js`, crows and cows in `src/entities/` |
| Funhouse | `funhouse` | `src/world/funhouse.js` (carnival, navigation, mirror shifts, carousel), `funhouse-hall.js` (Hall of Mirrors), `funhouse-textures.js` (canvas textures) |
| Catacombs | `catacombs` | `src/world/catacombs.js` (seeded tunnel layout, candles, flashlight and battery, zombie senses, exit stair), `catacombs-ossuary.js` (bone-end wall shader, 3D skull variants, skull bands, loose bones), `catacombs-textures.js` (canvas textures) |

- All worlds share the start (5, 5) and the exit (55, 45) through `state.playerStart` and `state.exit`, so each world is laid out around those two points.
- `maze.js` exports `createGridMap()` (grid collision and BFS paths) and `createGridNavigator()` (cached zombie paths smoothed by line of sight). The Funhouse and the Catacombs both use them.
- Grid worlds hand the zombies a `navigation` object (`getStartPosition`, `chooseSpawn`, `getZombieGoal`, `getNextWaypoint`, optional `isHunting` and `onSpawn`). The world decides where each zombie heads; `model-zombies.js` just walks it there.
- The Catacombs flashlight is toggled with F. Zombies sense the player within `detectRangeLight` with it on, `detectRangeDark` with it off, and briefly further after a shot; otherwise they search the last place they sensed you, then wander. The third-person camera is kept under the low ceiling via `getCeilingHeight` in the player controller.
- The Catacombs layout is random per game: `buildLayout(seed)` regenerates the tunnels, chambers, walls, candles, skulls, piles and batteries (the floor, ceiling, exit and lights are built once). A new game gets a new seed unless `CATACOMBS_TUNING.layoutSeed` or `?seed=N` fixes it. On the first frame of each Catacombs game the console prints `Catacombs layout seed: N` (once per game, not per build). Layout containers (`grid`, `chambers`, `candles`...) are refilled in place, so keep references to them, not copies. Every build is validated; a broken or throwing seed falls back to derived seeds and then seed 7, so keep every generation loop bounded. Tests set `layoutSeed` for a fixed layout; `tests/suites/catacombs-seeds.js` checks many seeds within a time budget.
- All mirror reflections share one cube camera. Each world registers its mirror walls with `addMirrorSource()`. Captures run only while play is active.
- Zombies (`src/entities/model-zombies.js`) handle all four worlds.
- Shards and the exit live in `src/features/mirror-keys.js`.
- Don't toggle light visibility during play, because changing the light count recompiles shaders. Change light intensity instead. The Catacombs give only the few nearest candles real lights; the rest are glowing meshes.

## Audio

- `src/audio/audio.js` synthesizes all sound with the Web Audio API. There are no audio files.
- Only `game.js` imports it. Other systems report events through callbacks (`onWeaponFired`, `onZombieAlert`, `onExplosion` and so on), and `game.js` pans and attenuates each sound by its position relative to the camera.
- The public API is the `audio` object:
  - `init()`, which must be called from a user gesture
  - `startAmbient('maze' | 'forest' | 'funhouse' | 'catacombs')` and `stopAmbient()`
  - `weapon(name)`
  - `play(name, { pan, vol, ... })` for one-shot events
  - `explosion(opts, distance)`
  - `setBloodMoon(on)` and `setHealth(0..1)`
  - `setVolume(v)`, `setMuted(m)` and `toggleMute()`
  - `suspend()` and `resume()`
- Keep this API stable.

## Tuning values

- **Funhouse:** `FUNHOUSE_TUNING` at the top of `src/world/funhouse.js` sets the shift interval, warning and blackout length, walls moved per shift, carousel duration and cooldown, lure distance, and mirror-spawn chance and cooldown. `FUNHOUSE_LOOK` sets the sky, fog and lighting.
- **Catacombs:** `CATACOMBS_TUNING` at the top of `src/world/catacombs.js` sets battery life, pickups and candle recharge, two optional flashlight tweaks that are off by default (`flashlightSoftRange` close-range dimming, `flashlightAimAtCrosshair`), the detection ranges (light, dark, after a shot), how long zombies search and how fast they wander, candle count, real candle lights, snuff radius and relight time, and `layoutSeed` (null = random every game). `CATACOMBS_TUNING.ossuary` sets the look of the chamber walls (skull variants and variety, bone variety, colour variety, grime, floor darkening, relief, skull bands and spacing, loose bones and skulls). `CATACOMBS_LOOK` sets the fog and ambient light; light colours and strengths (`FLASHLIGHT`, `CANDLE_LIGHT`, `MUZZLE_LIGHT`) sit just below the tuning object.
- **Audio:** in `src/audio/audio.js`, the master `volume` (0.8) and `SCREECH_VOLUME` / `GROAN_VOLUME` (zombie voices). In `src/game.js`, the sound cooldowns (`HURT_SOUND_INTERVAL`, `GROAN_SOUND_INTERVAL`, `CAW_SOUND_INTERVAL`).
- **Weapons and player:** `WEAPON_CONFIG`, `PLAYER_SPEED` and related constants in `src/core/constants.js`.
- **Zombie caps and shard count:** `maxActiveZombies` (4) and `keysRequired` (3) in `src/core/state.js`. The Blood Moon's +2 zombies is added in `src/entities/zombies.js`.

## Run the game

```
python -m http.server 5173 --bind 127.0.0.1
```

Then open `http://127.0.0.1:5173/`, or a world directly, such as `http://127.0.0.1:5173/?theme=catacombs`. Hard-refresh with Ctrl+Shift+R after changes.

## Tests

Browser regression suites live in `tests/suites/*.js` and run in headless Chrome or Edge through `tests/run.py`. They need Python 3; set `CHROME_PATH` if the browser isn't found.

```
python tests/run.py                  # all suites, one at a time (~25 min: software rendering)
python tests/run.py funhouse audio   # named suites
python tests/run.py --timeout 900    # seconds each suite may run (default 1800)
python tests/run.py --jobs 2         # opt-in: run 2 suites in parallel
python tests/run.py --list
```

- How a run works: for each suite the runner starts a local server and a fresh headless browser (software rendering via SwiftShader), loads `index.html` with the game internals exposed as `window.__t`, and runs the suite's checks. Names listed in `EXPOSED` in `tests/run.py` are available to suites through `tests/lib/harness.js`.
- Suites run one at a time by default. `--jobs N` runs N in parallel; it is not much faster on one machine and makes timing-sensitive suites flakier, so re-run a failure on its own before trusting it.
- Each suite's result (PASS/FAIL, failed checks, errors) prints as soon as that suite finishes, so a hang shows which suite it is; the final line repeats the failed suites. The exit code is 0 only if all pass.
- The per-suite timeout is a wall-clock deadline (`time.time()`, checked every second), so it still fires after the PC sleeps; a timed-out suite reports `timed out after Ns` and its browser is killed. A page that fails to load is retried once.
- Screenshots go to `tests/output/<suite>/`.
