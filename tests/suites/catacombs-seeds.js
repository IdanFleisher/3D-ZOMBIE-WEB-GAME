// Random Catacombs layouts: many seeds are generated and every one must keep
// the tunnels connected, the exit a reachable dead end, the shards in their
// chambers, and candles, batteries and skulls in valid spots. A seed must
// always rebuild the same layout, and a new game gets a new seed unless one
// is fixed.
import {
  check, frames, game, pause, run, sleep, startGame, state, theme,
} from "/__lib/harness.js";

const { catacombs } = game;
const cat = catacombs.debug;
const { CATACOMBS_TUNING: T } = await import("/src/world/catacombs.js?v=debug");
const CELL = 2.5;
// Seed lines the game prints to the console.
const seedLogs = [];
const consoleLog = console.log;
console.log = (...args) => {
  if (String(args[0]).startsWith("Catacombs layout seed")) seedLogs.push(String(args[0]));
  return consoleLog(...args);
};
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const round = (value) => Math.round(value * 1000) / 1000;
const key = (x, z) => `${x},${z}`;
const open = (x, z) => cat.grid[z]?.[x] !== undefined && cat.grid[z][x] !== "#";
const cellAt = (position) => ({ x: Math.round(position.x / CELL), z: Math.round(position.z / CELL) });

// A fixed spread of seeds, so a failure can always be replayed.
const SEEDS = [0, 1, 2, 3, 7, 42, 99, 1234, 65535, 2147483646];
for (let value = 12345; SEEDS.length < 40;) {
  value = (Math.imul(value, 1103515245) + 12345) >>> 0;
  SEEDS.push(value % 2147483647);
}

function reachableFrom(start) {
  const seen = new Set([key(start.x, start.z)]);
  const queue = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const { x, z } = queue[head];
    DIRS.forEach(([dx, dz]) => {
      const next = { x: x + dx, z: z + dz };
      if (!open(next.x, next.z) || seen.has(key(next.x, next.z))) return;
      seen.add(key(next.x, next.z));
      queue.push(next);
    });
  }
  return seen;
}

function inBox(cell, chamber, margin = 0) {
  return cell.x >= chamber.x - chamber.halfX - margin && cell.x <= chamber.x + chamber.halfX + margin
    && cell.z >= chamber.z - chamber.halfZ - margin && cell.z <= chamber.z + chamber.halfZ + margin;
}

function layoutProblems() {
  const problems = [];
  const { START, EXIT_CELL } = cat;
  if (!open(START.x, START.z)) problems.push("start is rock");
  const seen = reachableFrom(START);
  const stranded = cat.openCells.filter((cell) => !seen.has(key(cell.x, cell.z)));
  if (stranded.length) problems.push(`${stranded.length} cells unreachable`);
  const exitSides = DIRS.filter(([dx, dz]) => open(EXIT_CELL.x + dx, EXIT_CELL.z + dz));
  if (!open(EXIT_CELL.x, EXIT_CELL.z) || exitSides.length !== 1 || exitSides[0][0] !== -1) problems.push("exit is not a west-facing dead end");

  if (cat.CHAMBERS.length !== 3) problems.push(`${cat.CHAMBERS.length} chambers`);
  cat.CHAMBERS.forEach((chamber) => {
    for (let z = chamber.z - chamber.halfZ; z <= chamber.z + chamber.halfZ; z += 1) {
      for (let x = chamber.x - chamber.halfX; x <= chamber.x + chamber.halfX; x += 1) {
        if (cat.grid[z]?.[x] !== "r") problems.push(`${chamber.name} cell ${x},${z} is not floor`);
      }
    }
    if (inBox(START, chamber, 2) || inBox(EXIT_CELL, chamber, 2)) problems.push(`${chamber.name} crowds the start or exit`);
  });
  const shards = catacombs.getCatacombsKeyPositions();
  shards.forEach((shard) => {
    const chamber = cat.CHAMBERS.find((candidate) => candidate.name === shard.site);
    if (!chamber || !inBox(cellAt(shard), chamber)) problems.push(`shard ${shard.site} outside its chamber`);
  });
  if (new Set(shards.map((shard) => shard.site)).size !== 3) problems.push("shards share a chamber");
  for (let index = 0; index < 4; index += 1) {
    const spot = catacombs.navigation.getStartPosition(index);
    if (!open(Math.round(spot.x / CELL), Math.round(spot.z / CELL))) problems.push(`zombie start ${index} in rock`);
  }

  if (cat.candles.length !== T.candleCount) problems.push(`${cat.candles.length} candles`);
  if (!cat.candles.some((candle) => candle.face.x === START.x && candle.face.z === START.z)) problems.push("no candle at the start");
  cat.candles.forEach((candle, index) => {
    const { face } = candle;
    if (!open(face.x, face.z) || open(face.x + face.dir.dx, face.z + face.dir.dz)) problems.push(`candle ${index} not on a wall`);
    if (face.x === EXIT_CELL.x && face.z === EXIT_CELL.z) problems.push(`candle ${index} in the exit`);
    cat.candles.slice(index + 1).forEach((other) => {
      const gap = Math.hypot(candle.position.x - other.position.x, candle.position.z - other.position.z);
      if (gap < T.candleSpacing - 0.5) problems.push(`candles ${index} too close`);
    });
  });

  if (cat.batteries.length !== T.batteryPickups) problems.push(`${cat.batteries.length} batteries`);
  cat.batteries.forEach((battery, index) => {
    const { cell, position } = battery;
    if (cat.grid[cell.z][cell.x] !== ".") problems.push(`battery ${index} not in a tunnel`);
    if (cell.x === EXIT_CELL.x && cell.z === EXIT_CELL.z) problems.push(`battery ${index} in the exit`);
    if (Math.abs(cell.x - START.x) + Math.abs(cell.z - START.z) <= 4) problems.push(`battery ${index} at the start`);
    if (Math.abs(position.x - cell.x * CELL) > 0.45 || Math.abs(position.z - cell.z * CELL) > 0.45) problems.push(`battery ${index} off its cell`);
    cat.batteries.slice(index + 1).forEach((other) => {
      if (Math.abs(other.cell.x - cell.x) + Math.abs(other.cell.z - cell.z) < 5) problems.push(`batteries ${index} too close`);
    });
  });

  const wallSkulls = cat.skullPlacements.filter((skull) => skull.group !== "piles");
  if (wallSkulls.length < 100) problems.push(`only ${wallSkulls.length} wall skulls`);
  wallSkulls.forEach((skull) => {
    const chamber = cat.CHAMBERS.find((candidate) => candidate.name === skull.group);
    if (!chamber || !inBox(cellAt(skull.position), chamber, 1)) problems.push("wall skull outside its chamber");
    if (skull.position.y < 0.15 || skull.position.y > 2.75) problems.push("wall skull off the wall");
  });
  cat.skullPlacements.filter((skull) => skull.group === "piles").forEach((skull) => {
    const cell = cellAt(skull.position);
    if (!open(cell.x, cell.z) || skull.position.y > 0.6) problems.push("loose skull not on open floor");
  });
  return [...new Set(problems)];
}

// Everything a seed decides, so two builds can be compared.
function signature() {
  const meshes = [];
  game.scene.getObjectByName("catacombs-layout").traverse((object) => {
    if (object.isMesh) meshes.push(object);
  });
  const geometrySum = meshes.reduce((sum, mesh) => {
    const values = mesh.geometry.attributes.position.array;
    let total = 0;
    for (let i = 0; i < values.length; i += 97) total += values[i];
    return sum + total;
  }, 0);
  return JSON.stringify({
    grid: cat.grid.map((row) => row.join("")).join("|"),
    chambers: cat.CHAMBERS,
    candles: cat.candles.map((c) => [c.face.x, c.face.z, c.face.dir.dx, c.face.dir.dz, round(c.position.y)]),
    batteries: cat.batteries.map((b) => [b.cell.x, b.cell.z, round(b.position.x), round(b.position.z)]),
    skulls: cat.skullPlacements.map((s) => [s.variant, round(s.position.x), round(s.position.y), round(s.position.z), round(s.scale)]),
    geometry: round(geometrySum),
    boneSeed: round(game.scene.getObjectByName("catacombs-ossuary").material.userData.uniforms.boneSeed.value),
  });
}

// Every build must finish quickly: a slow or stuck seed fails this suite by
// name instead of hanging the run.
const BUILD_LIMIT_MS = 2000;
const SUITE_LIMIT_MS = 90000;

async function manySeeds() {
  const failures = {};
  const grids = new Set();
  const signatures = new Map();
  const slow = [];
  const started = performance.now();
  for (const seed of SEEDS) {
    if (performance.now() - started > SUITE_LIMIT_MS) {
      slow.push(`stopped after ${Math.round((performance.now() - started) / 1000)}s at seed ${seed}`);
      break;
    }
    const t0 = performance.now();
    const built = cat.buildLayout(seed);
    const ms = performance.now() - t0;
    if (ms > BUILD_LIMIT_MS) slow.push(`seed ${seed} took ${Math.round(ms)}ms`);
    if (built !== seed) failures[seed] = [`replaced by seed ${built}`];
    const problems = layoutProblems();
    if (problems.length) failures[seed] = problems;
    grids.add(cat.grid.map((row) => row.join("")).join("|"));
    signatures.set(seed, signature());
    await sleep(0);
  }
  check(`every build finishes within ${BUILD_LIMIT_MS}ms`, slow.length === 0, slow);
  check(`${SEEDS.length} seeds all give valid layouts`, Object.keys(failures).length === 0, failures);
  check("different seeds give different tunnels", grids.size >= SEEDS.length - 1, grids.size);
  const chamberSpots = new Set(SEEDS.map((seed) => JSON.parse(signatures.get(seed)).chambers.map((c) => key(c.x, c.z)).join(" ")));
  check("chambers move from seed to seed", chamberSpots.size >= SEEDS.length / 2, chamberSpots.size);

  // The same seed always rebuilds exactly the same world, ossuary included.
  const mismatches = [];
  for (const seed of [SEEDS[4], SEEDS[17], SEEDS[33]]) {
    cat.buildLayout(SEEDS[0]);
    cat.buildLayout(seed);
    if (signature() !== signatures.get(seed)) mismatches.push(seed);
  }
  check("a seed always rebuilds the same layout, skulls and piles", mismatches.length === 0, mismatches);

  // A layout that breaks the rules is never used: it falls back to a good one.
  const candleCount = T.candleCount;
  T.candleCount = 999;
  const used = cat.buildLayout(SEEDS[9]);
  T.candleCount = candleCount;
  check("an impossible layout falls back instead of hanging", typeof used === "number", used);
  cat.buildLayout(SEEDS[0]);
  check("and a normal seed builds again afterwards", cat.getLayoutSeed() === SEEDS[0]);
}

async function newGameNewLayout() {
  check("building layouts prints nothing", seedLogs.length === 0, seedLogs);
  T.layoutSeed = null;
  check("random layouts by default", cat.chooseSeed() !== cat.chooseSeed());
  theme("catacombs");
  await startGame();
  const first = cat.getLayoutSeed();
  await frames(3);
  check("a Catacombs game prints its seed once", seedLogs.join("|") === `Catacombs layout seed: ${first}`, seedLogs);
  check("without ?debug=1 there is no seed on screen", !document.querySelector("#debug-info"));
  // Leave mid-game and come back: that is a new game.
  await pause();
  theme("mirror");
  theme("catacombs");
  const second = cat.getLayoutSeed();
  check("a new game gets a new layout", second !== first, { first, second });
  // Still paused after the switch: Continue starts playing the new layout.
  document.querySelector("#start").click();
  await frames(3);
  check("the next game prints its own seed", seedLogs.at(-1) === `Catacombs layout seed: ${second}` && seedLogs.length === 2, seedLogs);
  check("the new layout is valid", layoutProblems().length === 0, layoutProblems());

  T.layoutSeed = 4242;
  document.querySelector("#start").click();
  await frames(3);
  await pause();
  theme("mirror");
  theme("catacombs");
  check("a fixed layoutSeed is used for the next game", cat.getLayoutSeed() === 4242, cat.getLayoutSeed());
  document.querySelector("#start").click();
  await frames(3);
  await pause();
  theme("mirror");
  theme("catacombs");
  check("and keeps being used", cat.getLayoutSeed() === 4242, cat.getLayoutSeed());
  T.layoutSeed = null;
}

run(async () => {
  await manySeeds();
  await newGameNewLayout();
});
