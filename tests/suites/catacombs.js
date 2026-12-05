// The Catacombs: the world loads from the menu, the flashlight battery drains
// only while lit and recharges from candles and pickups, zombies sense the
// player much further with the light on (or after a shot), lose them in the
// dark and search, candles go out as zombies pass and relight later, and the
// shards open the exit.
import {
  activeZombies, check, fire, frames, game, gameWait, hideZombies, pick, press, round, run,
  shot, sleep, startGame, state, theme, until, waitFor,
} from "/__lib/harness.js";

const { catacombs, audio } = game;
const cat = catacombs.debug;
const { CATACOMBS_TUNING: T, TUNNEL_HEIGHT } = await import("/src/world/catacombs.js?v=debug");
const CELL = 2.5;
// A fixed layout, so this suite always plays the same tunnels.
T.layoutSeed = 7;

const calls = [];
for (const name of ["startAmbient", "play"]) {
  const original = audio[name];
  audio[name] = function record(...args) {
    calls.push({ name, args });
    return original.apply(this, args);
  };
}
const played = (name, since = 0) => calls.slice(since).filter((call) => call.name === "play" && call.args[0] === name);

const root = game.scene.getObjectByName("catacombs");
const prompt = document.querySelector("#interaction-prompt");
const batteryPanel = document.querySelector("#battery-panel");
const batteryText = document.querySelector("#battery");
const isOpen = (x, z) => cat.grid[z]?.[x] !== undefined && cat.grid[z][x] !== "#";
// Refilled in place whenever the layout is rebuilt.
const openCells = cat.openCells;
const world = (cell) => ({ x: cell.x * CELL, z: cell.z * CELL });
const placePlayer = (cell) => state.player.set(cell.x * CELL, 1.45, cell.z * CELL);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const speeds = new Map();
const mazeWallsVisible = () => game.scene.children.some((object) => object.userData.isMirrorWall && object.visible);

function reachable(from, to) {
  const path = cat.map.findPath(from, to);
  const last = path[path.length - 1];
  return last.x === to.x && last.z === to.z;
}

function putZombie(index, cell, { moving = false } = {}) {
  const zombie = state.modelZombies[index];
  const point = world(cell);
  zombie.group.position.set(point.x, 0, point.z);
  zombie.group.visible = true;
  zombie.cell = { ...cell };
  zombie.speed = moving ? speeds.get(zombie) : 0;
  zombie.catacombsSense = null;
  zombie.catacombsPath = null;
  return zombie;
}

// Two open cells `cells` apart along a straight, open tunnel.
function straightPair(cells) {
  for (const a of openCells) {
    for (const [dx, dz] of [[1, 0], [0, 1]]) {
      let clear = true;
      for (let k = 1; k <= cells && clear; k += 1) clear = isOpen(a.x + dx * k, a.z + dz * k);
      if (clear) return [a, { x: a.x + dx * cells, z: a.z + dz * cells }];
    }
  }
  return null;
}

// Two open cells two apart with rock between them and a long way round.
function wallPair() {
  for (const a of openCells) {
    for (const [dx, dz] of [[2, 0], [0, 2]]) {
      const b = { x: a.x + dx, z: a.z + dz };
      if (!isOpen(b.x, b.z) || isOpen(a.x + dx / 2, a.z + dz / 2)) continue;
      if (cat.map.findPath(a, b).length - 1 >= 6) return [a, b];
    }
  }
  return null;
}

// An open cell at least `metres` from every candle.
function darkCell(metres = 3.5) {
  return openCells.find((cell) => cat.grid[cell.z][cell.x] === "." && cat.candles.every((candle) => (
    flat(candle.position, world(cell)) > metres
  )));
}

function setLight(on) {
  cat.light.on = on;
}

async function fps(seconds) {
  let count = 0;
  let done = false;
  const tick = () => {
    count += 1;
    if (!done) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  await sleep(seconds * 1000);
  done = true;
  return round(count / seconds);
}

async function worldLoads() {
  const button = document.querySelector('.theme-option[data-theme="catacombs"]');
  check("menu has a CATACOMBS option", button?.textContent === "CATACOMBS");
  theme("catacombs");
  check("selecting it applies the theme", state.theme === "catacombs" && button.classList.contains("selected"));
  const before = calls.length;
  await startGame();
  state.modelZombies.forEach((zombie) => speeds.set(zombie, zombie.speed));
  check(
    "Start plays the catacombs ambient",
    calls.slice(before).some((call) => call.name === "startAmbient" && call.args[0] === "catacombs"),
  );
  check("catacombs visible, maze walls hidden", root.visible && !mazeWallsVisible());
  check("same zombie cap as the other worlds", activeZombies().length === state.maxActiveZombies, activeZombies().length);
  check("zombies start in open tunnels", activeZombies().every((zombie) => (
    !catacombs.isCatacombsBlocked(zombie.group.position.x, zombie.group.position.z, 0.3)
  )));
  check("player starts in the open", !catacombs.isCatacombsBlocked(state.player.x, state.player.z, 0.55));
  check("flashlight starts off", !cat.isLightOn() && cat.getFlashlight().intensity === 0);
  await frames(3);
  check(
    "first-visit hint shows",
    prompt.classList.contains("visible") && prompt.textContent === "F: flashlight. Light draws the dead.",
    prompt.textContent,
  );
  check("battery meter shows in the HUD", !batteryPanel.hidden && batteryText.textContent === "100%", batteryText.textContent);

  const start = cat.map.worldToCell(state.player);
  check("every tunnel cell is reachable", openCells.every((cell) => reachable(start, cell)));
  const exitSides = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => isOpen(cat.EXIT_CELL.x + dx, cat.EXIT_CELL.z + dz));
  check("exit is a dead end reached from the west", exitSides.length === 1 && exitSides[0][0] === -1, exitSides);
  check(
    "exit sits on the shared exit point",
    flat(world(cat.EXIT_CELL), state.exit) < 0.01,
  );
  const sites = state.mirrorKeys.map((key) => key.site);
  check("the fixed seed is used", cat.getLayoutSeed() === 7, cat.getLayoutSeed());
  check("3 shards, one per ossuary chamber", sites.join(",") === "chamber-1,chamber-2,chamber-3", sites);
  check("shards stand in chambers", state.mirrorKeys.every((key) => {
    const cell = cat.map.worldToCell(key.group.position);
    return cat.grid[cell.z][cell.x] === "r";
  }));
  check("shards glint through the dark (fog-free halo)", state.mirrorKeys.every((key) => (
    key.halo?.visible && key.halo.material.fog === false
  )));
  const rock = openCells.map((cell) => ({ x: cell.x + 1, z: cell.z })).find((cell) => !isOpen(cell.x, cell.z));
  check("rock blocks the player", catacombs.isCatacombsBlocked(rock.x * CELL, rock.z * CELL, 0.55));
  check("candles burn in the tunnels", cat.candles.length === T.candleCount, cat.candles.length);
  check(
    `only ${T.candleLights} candles get real lights`,
    root.children.filter((child) => child.name === "candle-light").length === T.candleLights,
  );
  check("spare batteries lie in the tunnels", cat.batteries.length === T.batteryPickups, cat.batteries.length);
  check("reinforcements spawn far from the player", Array.from({ length: 20 }, () => game.catacombs.navigation.chooseSpawn())
    .every((spawn) => flat(spawn, state.player) > 18));

  // Third person stays under the low ceiling, with the lamp in the player's hand.
  press("KeyV", "v");
  setLight(true);
  await frames(4);
  check("third-person camera stays under the ceiling", game.camera.position.y < TUNNEL_HEIGHT - 0.2, round(game.camera.position.y));
  check("third-person flashlight comes from the player", flat(cat.getFlashlight().position, state.player) < 0.8);
  shot("third-person");
  press("KeyV", "v");
  setLight(false);
  await frames(2);
  shot("start-view");
}

async function battery() {
  hideZombies();
  const cell = darkCell();
  placePlayer(cell);
  cat.light.battery = 1;
  await frames(2);

  let since = calls.length;
  press("KeyF", "f");
  await frames(2);
  check("F turns the flashlight on", cat.isLightOn() && cat.getFlashlight().intensity > 0);
  check("the switch clicks", played("flashlight", since).some((call) => call.args[1]?.on === true));
  check("pressing F hides the hint", !prompt.classList.contains("visible"));
  check("lights are never added or removed (no shader recompiles)", cat.getFlashlight().visible);

  let level = cat.light.battery;
  await gameWait(3);
  const drained = level - cat.light.battery;
  check("battery drains while lit (~90s of light)", Math.abs(drained - 3 / T.batteryLife) < 0.012, round(drained));

  press("KeyF", "f");
  await frames(2);
  check("F turns it off again", !cat.isLightOn() && cat.getFlashlight().intensity === 0);
  level = cat.light.battery;
  await gameWait(2);
  check("battery holds while off", cat.light.battery === level);

  since = calls.length;
  cat.light.battery = 0.203;
  setLight(true);
  await until(() => cat.light.battery < 0.195, 120000);
  await frames(3);
  check("low battery beeps once at 20%", played("lowBattery", since).length === 1, played("lowBattery", since).length);
  check("HUD turns red when low", batteryPanel.classList.contains("low"));

  since = calls.length;
  cat.light.battery = 0.002;
  await until(() => !cat.light.on, 60000);
  check("the flashlight dies when the battery is empty", !cat.isLightOn() && cat.light.battery === 0);
  press("KeyF", "f");
  await frames(2);
  check("a dead flashlight will not turn on", !cat.isLightOn());

  // Next to a lit candle the battery creeps back up.
  const candle = cat.candles.find((c) => cat.grid[c.face.z][c.face.x] === ".");
  candle.lit = true;
  placePlayer({ x: candle.face.x, z: candle.face.z });
  cat.light.battery = 0.5;
  await gameWait(2);
  const charged = cat.light.battery - 0.5;
  check("a lit candle recharges the battery", charged > 0.02 && charged < 0.06, round(charged));
  check("HUD shows charging", batteryPanel.classList.contains("charging"));
  cat.snuffCandle(candle);
  candle.relightAt = state.time + 999;
  await frames(2);
  level = cat.light.battery;
  await gameWait(1);
  check("a snuffed candle does not", cat.light.battery === level, round(cat.light.battery - level));
  candle.relightAt = state.time;
  await frames(2);

  // Spare battery pickups.
  const pickup = cat.batteries[0];
  cat.light.battery = 0.3;
  state.player.set(pickup.position.x, 1.45, pickup.position.z);
  await until(() => pickup.taken, 30000);
  check("picking up a battery adds 50%", Math.abs(cat.light.battery - 0.8) < 0.02, round(cat.light.battery));
  cat.light.battery = 1;
}

// Defaults are the original beam; both close-range tweaks are opt-in.
async function flashlightOptions() {
  hideZombies();
  check("flashlight tweaks are off by default", T.flashlightSoftRange === 0 && T.flashlightAimAtCrosshair === false);
  // Face a wall from 0.6m.
  const cell = openCells.find((c) => cat.grid[c.z][c.x] === "." && !isOpen(c.x, c.z - 1));
  state.player.set(cell.x * CELL, 1.45, cell.z * CELL - CELL / 2 + 0.6);
  state.yaw = 0;
  state.pitch = 0;
  setLight(true);
  cat.light.battery = 1;
  await frames(4);
  const beam = () => cat.getFlashlight().target.position.clone().sub(cat.getFlashlight().position).normalize();
  const view = game.camera.getWorldDirection(game.camera.position.clone());
  check("default: full intensity up close", Math.abs(cat.getFlashlight().intensity - 70) < 0.01, round(cat.getFlashlight().intensity));
  check("default: beam points straight ahead", beam().angleTo(view) < 0.001);
  T.flashlightSoftRange = 2;
  T.flashlightAimAtCrosshair = true;
  await frames(8);
  check("option: soft range dims the beam up close", cat.getFlashlight().intensity < 50, round(cat.getFlashlight().intensity));
  check("option: beam aims at the crosshair", beam().angleTo(view) > 0.05, round(beam().angleTo(view)));
  T.flashlightSoftRange = 0;
  T.flashlightAimAtCrosshair = false;
  await frames(8);
  check("back to the original beam", Math.abs(cat.getFlashlight().intensity - 70) < 0.5 && beam().angleTo(view) < 0.001);
  setLight(false);
}

async function detection() {
  hideZombies();
  setLight(false);
  const [near, far] = straightPair(4);
  placePlayer(near);
  const zombie = putZombie(0, far);
  await frames(2);
  check("test tunnel is straight and open", cat.isLineClear(world(near), world(far), 0.05));

  check("dark: a zombie 10m away cannot sense you", !cat.canSense(zombie));
  await frames(4);
  check("dark: it does not hunt you", cat.senseOf(zombie).mode !== "chase");
  setLight(true);
  await frames(1);
  check("light: the same zombie senses you", cat.canSense(zombie));
  await frames(3);
  check("light: it starts hunting", cat.senseOf(zombie).mode === "chase");
  check("detect range with the light on", cat.getDetectRange() === T.detectRangeLight);
  setLight(false);
  check("detect range in the dark", cat.getDetectRange() === T.detectRangeDark);

  const [one, two] = straightPair(1);
  placePlayer(one);
  putZombie(0, two);
  check("dark: a zombie right beside you senses you", cat.canSense(zombie));

  // Stand 4.4m from a zombie in the next tunnel, with rock in between.
  const [a, b] = wallPair();
  state.player.set(a.x * CELL + (b.x - a.x) * 0.3, 1.45, a.z * CELL + (b.z - a.z) * 0.3);
  putZombie(0, b);
  await frames(1);
  check("dark: rock between you blocks it", flat(zombie.group.position, state.player) < T.detectRangeDark && !cat.canSense(zombie), { a, b });

  // A shot lights the tunnel and gives you away for a moment.
  placePlayer(near);
  putZombie(0, far);
  await frames(2);
  pick("laser");
  // Aim away, so the shot does not hit the zombie.
  state.yaw = Math.atan2(zombie.group.position.x - state.player.x, zombie.group.position.z - state.player.z);
  state.pitch = 0;
  await frames(2);
  state.ammo = 8;
  state.lastShot = 0;
  fire();
  check("firing exposes you", cat.canSense(zombie));
  await frames(1);
  check("the muzzle flash lights up", cat.getMuzzleLight().intensity > 0);
  await gameWait(T.muzzleRevealTime + 0.3);
  check("the exposure fades", !cat.canSense(zombie) && cat.getMuzzleLight().intensity === 0);

  // Lose the player: search where they were last seen, then wander.
  const searchTime = T.searchTime;
  T.searchTime = 1;
  setLight(true);
  placePlayer(near);
  putZombie(0, far, { moving: true });
  await until(() => cat.senseOf(zombie).mode === "chase", 30000);
  const seenAt = state.player.clone();
  setLight(false);
  const away = openCells.reduce((best, cell) => (flat(world(cell), seenAt) > flat(world(best), seenAt) ? cell : best));
  placePlayer(away);
  await until(() => cat.senseOf(zombie).mode !== "chase", 60000);
  const sense = cat.senseOf(zombie);
  check("losing you, it searches where it last saw the light", sense.mode === "search" && flat(sense.target, seenAt) < 0.5, sense.mode);
  check("it gave up only after the lose delay", state.time - sense.lastSeenAt >= T.loseDelay - 0.05);
  // Slow under software rendering: the zombie walks ~10m at wander speed.
  await until(() => cat.senseOf(zombie).mode === "wander", 900000);
  check("after searching it wanders", cat.senseOf(zombie).mode === "wander");
  T.searchTime = searchTime;
  hideZombies();
}

async function candles() {
  hideZombies();
  setLight(false);
  const candle = cat.candles.find((c) => c.lit && cat.grid[c.face.z][c.face.x] === "." && c.index > 0);
  candle.lit = true;
  candle.glow = 1;
  const playerCell = darkCell();
  placePlayer(playerCell);
  await frames(2);
  let since = calls.length;
  const zombie = putZombie(1, { x: candle.face.x, z: candle.face.z });
  await until(() => !candle.lit, 30000);
  check("a zombie walking past snuffs the candle", !candle.lit);
  check("with a soft snuff sound", played("candleSnuff", since).length >= 1);
  await gameWait(0.4);
  check("the flame goes out", candle.glow === 0);
  const relightAt = candle.relightAt - state.time;
  check("it is set to relight later", relightAt > 0 && relightAt <= T.candleRelight[1], round(relightAt));

  candle.relightAt = state.time + 0.2;
  await gameWait(0.6);
  check("it will not relight with a zombie standing over it", !candle.lit);
  zombie.group.visible = false;
  candle.relightAt = state.time + 0.2;
  await until(() => candle.lit, 30000);
  await gameWait(0.5);
  check("it relights once the zombie has gone", candle.lit && candle.glow > 0.3);

  // Real lights follow the nearest lit candles.
  placePlayer({ x: candle.face.x, z: candle.face.z });
  await frames(3);
  const viewer = game.camera.position;
  const nearest = cat.candles.filter((c) => c.glow > 0.01)
    .sort((p, q) => flat(p.position, viewer) - flat(q.position, viewer))
    .slice(0, T.candleLights + 1);
  check("candle lights sit on the nearest candles", cat.candleLights
    .filter((light) => light.intensity > 0)
    .every((light) => nearest.some((c) => c.lightPosition.distanceTo(light.position) < 0.01)));
  shot("candle");
}

async function weapons() {
  hideZombies();
  placePlayer(straightPair(3)[0]);
  for (const weapon of ["laser", "plasma", "knife", "rpg", "net"]) {
    pick(weapon);
    await sleep(400);
    state.ammo = 8;
    state.rpgAmmo = 3;
    state.rpgLoaded = true;
    state.netAmmo = 3;
    await waitFor(() => state.netGunState === "ready", "net gun ready");
    state.lastShot = 0;
    const before = { ammo: state.ammo, rpg: state.rpgAmmo, net: state.netAmmo };
    fire();
    await frames(3);
    const fired = weapon === "knife"
      ? state.lastShot > 0
      : state.ammo < before.ammo || state.rpgAmmo < before.rpg || state.netAmmo < before.net;
    check(`${weapon} fires in the catacombs`, fired);
  }
  pick("laser");
  await gameWait(2);
}

async function performance() {
  hideZombies();
  placePlayer(cat.START);
  state.yaw = Math.PI;
  setLight(true);
  await frames(3);
  const tunnel = await fps(3);
  const calls = game.renderer.info.render.calls;
  const chamber = cat.CHAMBERS[0];
  placePlayer({ x: chamber.x - chamber.halfX, z: chamber.z });
  state.yaw = -Math.PI / 2;
  await frames(3);
  const room = await fps(3);
  shot("chamber");
  check("frame rate (software renderer)", tunnel > 0 && room > 0, { tunnel, chamber: room, drawCalls: calls });
  check("draw calls stay low", calls < 60, calls);
  console.log("FPS tunnel", tunnel, "chamber", room, "draw calls", calls);
  setLight(false);
}

async function shardsAndExit() {
  hideZombies();
  state.player.set(state.exit.x, 1.45, state.exit.z);
  await frames(5);
  check("exit sealed before the shards", state.running && !state.exitUnlocked);
  check("the portcullis is down", cat.getGateOpen() === 0);
  for (const key of state.mirrorKeys) {
    state.player.set(key.group.position.x, 1.45, key.group.position.z);
    await until(() => key.collected, 60000);
  }
  check("all 3 shards collected", state.keysCollected === 3);
  check("exit unlocked", state.exitUnlocked);
  check("collected shards stop glinting", state.mirrorKeys.every((key) => !key.halo.visible));
  state.player.set(state.exit.x - 5, 1.45, state.exit.z);
  await until(() => cat.getGateOpen() > 0.95, 120000);
  check("the portcullis rises", cat.getGateOpen() > 0.95);
  setLight(true);
  state.yaw = -Math.PI / 2;
  await frames(4);
  shot("exit-open");
  state.player.set(state.exit.x, 1.45, state.exit.z);
  await until(() => !state.running, 30000);
  check("reaching the stair escapes", !state.running && document.querySelector("#message h1").textContent === "Escaped");

  theme("mirror");
  await sleep(300);
  check("leaving the catacombs hides it and its battery meter", !root.visible && batteryPanel.hidden);
}

run(async () => {
  await worldLoads();
  await battery();
  await flashlightOptions();
  await detection();
  await candles();
  await weapons();
  await performance();
  await shardsAndExit();
});
