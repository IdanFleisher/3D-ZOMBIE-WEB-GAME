// The Funhouse: the world loads from the menu, its shards and exit work, the
// Hall of Mirrors shifts without trapping anyone or moving a wall onto the
// player or a zombie, the carousel lures zombies, zombies can step out of
// mirrors, and reflections stay cheap.
import {
  activeZombies, check, frames, game, gameWait, hideZombies, pause, press, resume,
  round, run, shot, sleep, startGame, state, theme, until, waitFor,
} from "/__lib/harness.js";

const { funhouse, audio } = game;
const fh = funhouse.debug;
const { FUNHOUSE_TUNING } = await import("/src/world/funhouse.js?v=catacombs");
const CELL = 2.5;

const calls = [];
for (const name of ["startAmbient", "play"]) {
  const original = audio[name];
  audio[name] = function record(...args) {
    calls.push({ name, args });
    return original.apply(this, args);
  };
}
const played = (name, since = 0) => calls.slice(since).filter((call) => call.name === "play" && call.args[0] === name);

const cubeCamera = game.scene.children.find((object) => object.type === "CubeCamera");
let captures = 0;
const update = cubeCamera.update.bind(cubeCamera);
cubeCamera.update = (...args) => {
  captures += 1;
  return update(...args);
};

const cellOf = (position) => fh.map.worldToCell(position);
const tile = (cell) => fh.grid[cell.z]?.[cell.x];
const reachable = (from, to) => {
  const path = fh.map.findPath(from, to);
  const last = path[path.length - 1];
  return last.x === to.x && last.z === to.z;
};
const allGoalsReachable = () => {
  const start = fh.nearestOpenCell(cellOf(state.player));
  return fh.getShiftGoals().every((goal) => reachable(start, goal));
};
const interiorCells = () => {
  const cells = [];
  for (let z = fh.HALL.minZ + 1; z < fh.HALL.maxZ; z += 1) {
    for (let x = fh.HALL.minX + 1; x < fh.HALL.maxX; x += 1) {
      if (fh.grid[z][x] === ".") cells.push({ x, z });
    }
  }
  return cells;
};
const wallCells = () => fh.hall.getWallCells().sort().join(" ");
const pick = (items) => items[Math.floor(Math.random() * items.length)];
const placeAt = (cell) => state.player.set(cell.x * CELL, 1.45, cell.z * CELL);
const putZombie = (index, x, z) => {
  const zombie = state.modelZombies[index];
  zombie.group.position.set(x, 0, z);
  zombie.group.visible = true;
  zombie.cell = cellOf(zombie.group.position);
  return zombie;
};
function aimAt(x, y, z) {
  const dx = x - state.player.x;
  const dz = z - state.player.z;
  state.yaw = Math.atan2(-dx, -dz);
  state.pitch = Math.atan2(y - 1.45, Math.hypot(dx, dz));
}
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const carouselPoint = () => ({ x: fh.CAROUSEL.x, z: fh.CAROUSEL.z });
const mazeWallsVisible = () => game.scene.children.some((object) => object.userData.isMirrorWall && object.visible);
const funhouseRoot = game.scene.getObjectByName("funhouse");
const prompt = document.querySelector("#interaction-prompt");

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
  const button = document.querySelector('.theme-option[data-theme="funhouse"]');
  check("menu has a FUNHOUSE option", button?.textContent === "FUNHOUSE");
  theme("funhouse");
  check("selecting it applies the theme", state.theme === "funhouse" && button.classList.contains("selected"));
  const before = calls.length;
  await startGame();
  check(
    "Start plays the funhouse ambient",
    calls.slice(before).some((call) => call.name === "startAmbient" && call.args[0] === "funhouse"),
  );
  check("funhouse visible, maze walls hidden", funhouseRoot.visible && !mazeWallsVisible());
  check("player starts in the open", !game.funhouse.isFunhouseBlocked(state.player.x, state.player.z, 0.55));

  const sites = state.mirrorKeys.map((key) => key.site);
  check("3 shards: hall, carousel, big top", sites.join(",") === "hall,carousel,bigTop", sites);
  const [hallKey, carouselKey, bigTopKey] = state.mirrorKeys;
  const hallCell = cellOf(hallKey.group.position);
  check("hall shard is inside the Hall of Mirrors", fh.hall.isInterior(hallCell.x, hallCell.z), hallCell);
  check("carousel shard is on the carousel", flat(carouselKey.group.position, carouselPoint()) < 4.5);
  check("big top shard is inside the big top", flat(bigTopKey.group.position, { x: 47.5, z: 10 }) < 6);
  check("every shard and the exit is reachable", allGoalsReachable());
  check(
    "zombies start on open ground",
    activeZombies().every((zombie) => !game.funhouse.isFunhouseBlocked(zombie.group.position.x, zombie.group.position.z, 0.3)),
  );

  const wall = fh.hall.getWallCells()[0].split(",").map(Number);
  check("hall walls block the player", game.funhouse.isFunhouseBlocked(wall[0] * CELL, wall[1] * CELL, 0.55));
  check("big top canvas blocks the player", game.funhouse.isFunhouseBlocked(47.5, 10 + 6.5, 0.55));
  check("big top door lets the player in", !game.funhouse.isFunhouseBlocked(41.5, 10, 0.55));
  check("hall door lets the player in", !game.funhouse.isFunhouseBlocked(fh.HALL.door.x * CELL, fh.HALL.door.z * CELL, 0.55));
}

// Many instant shifts with the player and zombies scattered through the hall.
async function shiftStress() {
  hideZombies();
  const before = fh.getSafetyCorrections();
  let moved = 0;
  let wallOnPlayer = 0;
  let wallOnZombie = 0;
  let unsolvable = 0;
  const layouts = new Set();
  for (let round = 0; round < 40; round += 1) {
    // Only cells a player could walk to: earlier shifts can seal pockets off.
    placeAt(pick(interiorCells().filter((cell) => reachable(fh.HALL.entry, cell))));
    game.camera.position.copy(state.player);
    for (let index = 0; index < 3; index += 1) {
      const cell = pick(interiorCells());
      putZombie(index, cell.x * CELL + (Math.random() - 0.5), cell.z * CELL + (Math.random() - 0.5));
    }
    moved += fh.shiftNow().length;
    if (game.funhouse.isFunhouseBlocked(state.player.x, state.player.z, 0.55)) wallOnPlayer += 1;
    activeZombies().forEach((zombie) => {
      if (tile(cellOf(zombie.group.position)) === "#") wallOnZombie += 1;
    });
    if (!allGoalsReachable()) unsolvable += 1;
    layouts.add(wallCells());
  }
  check("40 shifts moved walls", moved >= 40, moved);
  check("shifts produce new layouts", layouts.size > 10, layouts.size);
  check("no wall ever moved onto the player", wallOnPlayer === 0, wallOnPlayer);
  check("no wall ever moved onto a zombie", wallOnZombie === 0, wallOnZombie);
  check("every shard and the exit stayed reachable", unsolvable === 0, unsolvable);
  check("the safety net never had to move anyone", fh.getSafetyCorrections() === before);
  hideZombies();
  fh.hall.reset();
}

// One real shift: warning, blackout, walls move, paths recompute.
async function timedShift() {
  hideZombies();
  placeAt(fh.HALL.entry);
  const zombie = putZombie(0, 22.5, 25);
  zombie.speed = 1.6;
  await frames(3);
  const layout = wallCells();
  const navBefore = fh.getNavVersion();
  const mark = calls.length;
  fh.triggerShift();
  await waitFor(() => fh.shift.phase === "warning", "shift warning");
  check("warning plays the music box winding down", played("shiftWarning", mark).length === 1);
  await waitFor(() => fh.shift.phase === "blackout", "blackout");
  await frames(1);
  check("lights go out during the blackout", fh.getLightLevel() < 0.1, fh.getLightLevel());
  shot("shift-blackout");
  await waitFor(() => fh.shift.phase === "idle", "shift end");
  check("walls moved", wallCells() !== layout && fh.shift.lastMoves.length > 0, fh.shift.lastMoves.length);
  check("grid version bumped at blackout and end", fh.getNavVersion() === navBefore + 2);
  check("timer restarts at the shift interval", Math.abs(fh.shift.timer - FUNHOUSE_TUNING.shiftInterval) < 0.5);
  await frames(2);
  check("zombie paths recomputed after the shift", zombie.funhousePath?.version === fh.getNavVersion());
  check("lights back on", fh.getLightLevel() === 1);
  check("still solvable", allGoalsReachable());
  hideZombies();
}

async function carouselLure() {
  hideZombies();
  state.player.set(fh.LEVER.x - 1, 1.45, fh.LEVER.z);
  await frames(2);
  check("lever hint shows near the lever", prompt.classList.contains("visible") && /E/.test(prompt.textContent), prompt.textContent);
  const close = putZombie(0, state.player.x + 1.6, state.player.z);
  const farA = putZombie(1, 50, 40);
  const farB = putZombie(2, 39, 7);
  [close, farA, farB].forEach((zombie) => {
    zombie.speed = 1.6;
  });
  const startA = flat(farA.group.position, carouselPoint());
  const startB = flat(farB.group.position, carouselPoint());
  const mark = calls.length;
  press("KeyE", "e");
  await frames(1);
  check("E starts the carousel", fh.carousel.running);
  check("carousel tune plays", played("carousel", mark).length === 1 && played("carousel", mark)[0].args[1].duration === FUNHOUSE_TUNING.carouselDuration);
  check("hint hides once used", !prompt.classList.contains("visible"));
  await gameWait(5);
  shot("carousel-running");
  check("far zombies are lured", farA.lured && farB.lured);
  check("far zombie A walks to the carousel", flat(farA.group.position, carouselPoint()) < startA - 4, round(flat(farA.group.position, carouselPoint())));
  check("far zombie B walks to the carousel", flat(farB.group.position, carouselPoint()) < startB - 4, round(flat(farB.group.position, carouselPoint())));
  check("the zombie next to the player keeps chasing", !close.lured && flat(close.group.position, state.player) < 3, round(flat(close.group.position, state.player)));
  const remaining = fh.carousel.remaining;
  press("KeyE", "e");
  await frames(1);
  check("pressing E again does not restart it", fh.carousel.remaining <= remaining);
  fh.carousel.remaining = 0.05;
  await waitFor(() => !fh.carousel.running, "carousel stop");
  check("cooldown starts when it stops", Math.abs(fh.carousel.cooldown - FUNHOUSE_TUNING.carouselCooldown) < 0.5, fh.carousel.cooldown);
  await frames(2);
  check("zombies stop being lured", !farA.lured && !farB.lured);
  press("KeyE", "e");
  await frames(1);
  check("lever is locked during the cooldown", !fh.carousel.running);
  fh.carousel.cooldown = 0.01;
  await frames(3);
  check("hint shows only the first time", !prompt.classList.contains("visible"));
  press("KeyE", "e");
  await frames(1);
  check("lever works again after the cooldown", fh.carousel.running);
  fh.carousel.remaining = 0.01;
  await waitFor(() => !fh.carousel.running, "carousel stop");
  hideZombies();
}

async function mirrorSpawn() {
  hideZombies();
  fh.hall.reset();
  placeAt({ x: 9, z: 8 });
  state.yaw = 0;
  await frames(2);
  const saved = { ...FUNHOUSE_TUNING };
  FUNHOUSE_TUNING.mirrorSpawnChance = 1;
  FUNHOUSE_TUNING.mirrorSpawnCooldown = 0;
  state.zombieSpawnTimer = 0.001;
  await waitFor(() => activeZombies().length === 1, "mirror spawn");
  state.zombieSpawnTimer = 999;
  const zombie = activeZombies()[0];
  const emergence = zombie.emergence;
  check("zombie spawns from a mirror", zombie.status === "emerging" && Boolean(emergence?.mirror));
  check("first only a reflection: flat and not hittable", zombie.group.scale.z < 0.1 && zombie.targetObject.position.y < -50);
  const wall = emergence.mirror.wallCell;
  const face = emergence.mirror.face;
  state.player.set(emergence.mirror.exit.x + emergence.mirror.normal.x * 2.4, 1.45, emergence.mirror.exit.z + emergence.mirror.normal.z * 2.4);
  if (game.funhouse.isFunhouseBlocked(state.player.x, state.player.z, 0.55)) state.player.set(emergence.mirror.exit.x, 1.45, emergence.mirror.exit.z);
  aimAt(face.x, 1.3, face.z);
  await frames(2);
  check("it appears on a hall mirror wall", tile(wall) === "#" && fh.hall.isInHall(wall.x, wall.z));
  shot("mirror-reflection");
  await waitFor(() => zombie.emergence?.climbing, "climb");
  await frames(2);
  check("then it climbs out, full size and hittable", zombie.group.scale.z === 1 && zombie.targetObject.position.y > 0);
  shot("mirror-climb");
  await waitFor(() => zombie.status === "free", "emerged");
  const exit = emergence.mirror.exit;
  check("it ends on the open cell in front of the mirror", flat(zombie.group.position, exit) < 1.2 && tile(cellOf(zombie.group.position)) !== "#");
  Object.assign(FUNHOUSE_TUNING, saved);
  hideZombies();
  check("mirror spawns are off when the player is outside the hall", (() => {
    state.player.set(5, 1.45, 5);
    return Array.from({ length: 20 }, () => fh.chooseSpawn()).every((spawn) => !spawn.mirror);
  })());
}

async function reflections() {
  hideZombies();
  fh.hall.reset();
  state.player.set(5, 1.45, 5);
  await frames(3);
  let before = captures;
  await frames(5);
  check("no reflection captures outside the hall", captures === before, captures - before);
  const outside = await fps(3);
  placeAt({ x: 11, z: 10 });
  state.yaw = Math.PI / 2;
  await frames(3);
  before = captures;
  await frames(5);
  check("reflections capture inside the hall", captures - before >= 5, captures - before);
  const inside = await fps(3);
  shot("hall-inside");
  check("frame rate in the hall", inside > 0, { insideHall: inside, startArea: outside });
  console.log("FPS hall", inside, "outside", outside);
}

async function shardsAndExit() {
  hideZombies();
  state.player.set(state.exit.x, 1.45, state.exit.z - 1);
  await frames(5);
  check("exit sealed before the shards", state.running && !state.exitUnlocked);
  check("gate mouth closed", fh.getMouthOpen() < 0.05);
  for (const key of state.mirrorKeys) {
    state.player.set(key.group.position.x, 1.45, key.group.position.z);
    await until(() => key.collected, 60000);
  }
  check("all 3 shards collected, exit unlocked", state.keysCollected === 3 && state.exitUnlocked);
  state.player.set(state.exit.x, 1.45, state.exit.z - 6);
  state.yaw = Math.PI;
  state.pitch = 0.25;
  await waitFor(() => fh.getMouthOpen() > 0.95, "mouth open");
  check("gate mouth opens", fh.getMouthOpen() > 0.95);
  shot("gate-open");
  state.player.set(state.exit.x, 1.45, state.exit.z);
  await until(() => !state.running, 60000);
  check("walking into the mouth wins", document.querySelector("#message h1").textContent === "Escaped");
}

async function overview() {
  await pause();
  game.camera.position.set(30, 38, -14);
  game.camera.lookAt(30, 0, 26);
  shot("overview");
  game.camera.position.set(4, 3, 3);
  game.camera.lookAt(30, 4, 30);
  shot("start-view");
  await resume();
}

run(async () => {
  await worldLoads();
  await overview();
  await shiftStress();
  await timedShift();
  await carouselLure();
  await mirrorSpawn();
  await reflections();
  await shardsAndExit();
});
