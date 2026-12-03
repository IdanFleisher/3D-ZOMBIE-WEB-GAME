# MAZE: notes for Claude

A first-person Three.js horror survival game that runs in the browser. You collect 3 shards, then reach the exit, while zombies hunt you.

## Architecture rules

- Vanilla JavaScript ES modules, HTML and CSS. There is no build step and no package manager. Don't add libraries.
- Three.js 0.165 loads from the unpkg CDN through the import map in `index.html` (`three` and `three/addons/`).
- `src/game.js` is the only place that wires systems together. Each module exports a `create...System({ ...deps })` factory that receives its dependencies and callbacks; modules don't import each other's systems. The per-frame loop, reset, theme switching and input live in `src/core/game-coordinator.js`.
- Imports in `game.js` carry cache-busting tags (`./x.js?v=name`). Bump a tag when you change that module. The same module imported with two different tags runs as two separate instances, so keep tags identical everywhere a module is imported (for example `maze.js`, imported by both `game.js` and `funhouse.js`).
- World code goes in `src/world/`, enemies in `src/entities/`, weapons in `src/weapons/`, shared constants in `src/core/constants.js`, and game state in `src/core/state.js`.

## Worlds

`state.theme` selects the world. Open one directly with `?theme=...`; add `&play=1` to auto-start.

| World | Theme | Code |
|---|---|---|
| Mirror Maze | `mirror` (default) | `src/world/maze.js`, layout `MAZE` in `src/core/constants.js` |
| Haunted Forest | `forest` | `src/world/forest.js`, Blood Moon altars in `src/features/blood-moon.js`, crows and cows in `src/entities/` |
| Funhouse | `funhouse` | `src/world/funhouse.js` (carnival, navigation, mirror shifts, carousel), `funhouse-hall.js` (Hall of Mirrors), `funhouse-textures.js` (canvas textures) |

- `maze.js` exports `createGridMap()`, which provides grid collision and BFS paths. The Funhouse reuses it.
- All mirror reflections share one cube camera. Each world registers its mirror walls with `addMirrorSource()`. Captures run only while play is active.
- Zombies (`src/entities/model-zombies.js`) handle all three worlds. In the Funhouse they navigate through `funhouse.navigation`.
- Shards and the exit live in `src/features/mirror-keys.js`.
- Don't toggle light visibility during play, because changing the light count recompiles shaders. Change light intensity instead.

## Audio

- `src/audio/audio.js` synthesizes all sound with the Web Audio API. There are no audio files.
- Only `game.js` imports it. Other systems report events through callbacks (`onWeaponFired`, `onZombieAlert`, `onExplosion` and so on), and `game.js` pans and attenuates each sound by its position relative to the camera.
- The public API is the `audio` object:
  - `init()`, which must be called from a user gesture
  - `startAmbient('maze' | 'forest' | 'funhouse')` and `stopAmbient()`
  - `weapon(name)`
  - `play(name, { pan, vol, ... })` for one-shot events
  - `explosion(opts, distance)`
  - `setBloodMoon(on)` and `setHealth(0..1)`
  - `setVolume(v)`, `setMuted(m)` and `toggleMute()`
  - `suspend()` and `resume()`
- Keep this API stable.

## Tuning values

- **Funhouse:** `FUNHOUSE_TUNING` at the top of `src/world/funhouse.js` sets the shift interval, warning and blackout length, walls moved per shift, carousel duration and cooldown, lure distance, and mirror-spawn chance and cooldown. `FUNHOUSE_LOOK` sets the sky, fog and lighting.
- **Audio:** in `src/audio/audio.js`, the master `volume` (0.8) and `SCREECH_VOLUME` / `GROAN_VOLUME` (zombie voices). In `src/game.js`, the sound cooldowns (`HURT_SOUND_INTERVAL`, `GROAN_SOUND_INTERVAL`, `CAW_SOUND_INTERVAL`).
- **Weapons and player:** `WEAPON_CONFIG`, `PLAYER_SPEED` and related constants in `src/core/constants.js`.
- **Zombie caps and shard count:** `maxActiveZombies` (4) and `keysRequired` (3) in `src/core/state.js`. The Blood Moon's +2 zombies is added in `src/entities/zombies.js`.

## Run the game

```
python -m http.server 5173 --bind 127.0.0.1
```

Then open `http://127.0.0.1:5173/`, or `http://127.0.0.1:5173/?theme=funhouse`. Hard-refresh with Ctrl+Shift+R after changes.

## Tests

Browser regression suites live in `tests/suites/*.js` and run in headless Chrome or Edge through `tests/run.py`. They need Python 3; set `CHROME_PATH` if the browser isn't found.

```
python tests/run.py                  # all suites (slow: software rendering)
python tests/run.py funhouse audio   # named suites
python tests/run.py --jobs 3         # parallel
python tests/run.py --list
```

- The runner exposes `game.js` internals as `window.__t`. Names listed in `EXPOSED` in `tests/run.py` are available to suites through `tests/lib/harness.js`.
- Screenshots go to `tests/output/`.
- Suites can be flaky under heavy parallel load. Re-run a failure on its own before trusting it.
