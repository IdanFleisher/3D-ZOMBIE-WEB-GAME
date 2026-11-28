# MAZE

MAZE is a browser-based Three.js horror survival game with three playable worlds: a metallic maze, a haunted forest, and an abandoned night carnival. The game runs directly in the browser using vanilla JavaScript, ES modules, HTML, CSS, and Three.js.

## Highlights

- **Three themed worlds**: switch between `MAZE`, `FOREST` and `FUNHOUSE`, each with different atmosphere, enemy behavior, collisions, and visual treatment.
- **The Funhouse**: a carnival whose Hall of Mirrors rearranges itself every minute (always staying solvable), a carousel lever that lures zombies away for 15 seconds, and zombies that sometimes step out of a mirror. Tuning values live in `FUNHOUSE_TUNING` in `src/world/funhouse.js`.
- **Modular game architecture**: systems are split into `core`, `world`, `entities`, `weapons`, `combat`, `features`, `player`, and `ui`.
- **Three.js rendering**: realtime 3D camera control, fog, lighting, reflective maze materials, sprite-based ambience, FBX model loading, and procedural weapon models.
- **Weapon systems**: laser, plasma gun, cleaver, RPG, and net gun are implemented as independent modules with their own visuals, update loops, and firing behavior.
- **Performance-aware effects**: gore, blood, explosions, RPG particles, and other transient visuals use pooled/lightweight objects to reduce runtime allocation spikes.
- **Procedural animation**: worms and ambient effects use sine-wave motion and timed update throttling for organic movement without heavy animation cost.
- **Gameplay systems**: mirror keys, exit unlocking, Blood Moon altar events, enemy spawning, pause/resume, weapon inspection, and theme-aware world reset logic.

## Project Structure

```text
src/
  combat/      Damage, hit detection, explosions, gore/effects
  core/        Shared constants, global state, game coordinator
  entities/    Zombies, worms, crows, cows, animated model enemies
  features/    Mirror keys and Blood Moon altar systems
  player/      Movement, camera, pointer lock, inspection controls
  ui/          HUD, menus, theme selection, pause overlay
  weapons/     Laser, plasma gun, cleaver, RPG, net gun
  world/       Maze, forest and funhouse construction/collision systems
assets/        Game textures and 3D model assets
```

## Running Locally

This project does not require a build step. It uses browser-native ES modules and imports Three.js from a CDN.

1. Clone the repository:

```bash
git clone https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
cd YOUR_REPOSITORY
```

2. Start a local web server:

```bash
python -m http.server 5173 --bind 127.0.0.1
```

3. Open the game:

```text
http://127.0.0.1:5173/
```

## Controls

- `WASD`: Move
- Mouse: Look around
- Left click: Fire / attack
- `1`: Laser
- `2`: Plasma
- `3`: Cleaver
- `4`: RPG
- `5`: Net Gun
- `I`: Inspect supported weapons
- `V`: Toggle camera mode
- `E`: Interact (forest altars, funhouse carousel lever)
- `R`: Reload/refill current ranged weapon
- `M`: Mute / unmute sound
- `Esc`: Pause / continue

## Running Tests

Browser regression tests live in `tests/`. Each suite opens the game in headless Chrome, drives it through its internals, and checks the 3D mechanics: hit detection, severing, the zombie pool, camera collision, mirrors and the Net Gun.

```bash
python tests/run.py                 # every suite
python tests/run.py net-gun camera  # named suites
python tests/run.py --jobs 3        # run suites in parallel
python tests/run.py --list          # list suites
```

The tests need Python 3 and Chrome or Edge. Set `CHROME_PATH` if the browser is not found. The full run takes a while, because headless Chrome renders in software. Screenshots are saved to `tests/output/`.

## Notes For Contributors

- Keep gameplay systems modular. New entities belong in `src/entities`, weapons in `src/weapons`, and world logic in `src/world`.
- Prefer object pooling for short-lived particles and debris.
- Keep asset references explicit and avoid committing local browser profiles, logs, environment files, or editor-specific state.
- Large source art and abandoned prototype models should stay out of the public repository unless they are actively used by the game.
