// Shared helpers for browser suites. tests/run.py serves this file and exposes
// the game's internals as window.__t.

export const game = window.__t;
export const { state } = game;

const results = { checks: [], errors: [], shots: {} };
let keepHealth = true;

window.addEventListener("error", (event) => results.errors.push(String(event.message)));
window.addEventListener("unhandledrejection", (event) => {
  const message = String(event.reason?.message ?? event.reason);
  // Headless Chrome refuses pointer lock without a real click.
  if (!/pointer ?lock|user gesture/i.test(message)) results.errors.push(message);
});
const consoleError = console.error;
console.error = (...args) => {
  results.errors.push(args.map(String).join(" "));
  consoleError(...args);
};

export const MAZE = [
  "#############",
  "#S..#...#...#",
  "#.#.#.#.#.#.#",
  "#.#...#...#.#",
  "#.#####.###.#",
  "#.....#.....#",
  "###.#.#####.#",
  "#...#...#...#",
  "#.#####.#.#.#",
  "#.....#...#E#",
  "#############",
];

export function check(name, pass, detail) {
  results.checks.push({ name, pass: Boolean(pass), detail });
}

export function near(value, expected, tolerance) {
  return Math.abs(value - expected) <= tolerance;
}

export const round = (value) => +value.toFixed(2);

// Software rendering is slow, so time out generously.
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function setKeepHealth(value) {
  keepHealth = value;
}

export async function until(condition, ms = 300000) {
  const startedAt = performance.now();
  while (performance.now() - startedAt < ms) {
    if (keepHealth) state.health = 100;
    if (condition()) return true;
    await sleep(15);
  }
  return false;
}

export async function waitFor(condition, label, ms = 300000) {
  if (!await until(condition, ms)) throw new Error("timed out waiting for " + label);
}

export async function frame() {
  const time = state.time;
  await waitFor(() => state.time > time, "next frame");
}

export async function frames(count) {
  for (let index = 0; index < count; index += 1) await frame();
}

export async function gameWait(seconds) {
  const time = state.time;
  await waitFor(() => state.time >= time + seconds, seconds + " game seconds");
}

export const theme = (name) => (
  document.querySelector(`.theme-option[data-theme="${name}"]`).click()
);
export const clickStart = () => document.querySelector("#start").click();
export const press = (code, key = code) => (
  window.dispatchEvent(new KeyboardEvent("keydown", { code, key }))
);
export const release = (code) => window.dispatchEvent(new KeyboardEvent("keyup", { code }));
export const fire = () => window.dispatchEvent(new MouseEvent("mousedown", { button: 0 }));

const WEAPON_KEYS = { laser: "1", plasma: "2", knife: "3", rpg: "4", net: "5" };
export const pick = (weapon) => press("Digit" + WEAPON_KEYS[weapon], WEAPON_KEYS[weapon]);

export async function startGame() {
  clickStart();
  await waitFor(() => state.running && state.time > 0, "game start");
}

export async function pause() {
  press("Escape");
  await waitFor(() => state.paused, "pause");
}

export async function resume() {
  clickStart();
  await waitFor(() => !state.paused, "resume");
}

export function aim(x, y, z) {
  const dx = x - state.player.x;
  const dz = z - state.player.z;
  state.yaw = Math.atan2(-dx, -dz);
  state.pitch = Math.atan2(y - 1.45, Math.hypot(dx, dz));
}

export function hideZombies() {
  state.zombieSpawnTimer = 999;
  state.modelZombies.forEach((zombie) => {
    zombie.group.visible = false;
    zombie.speed = 0;
  });
}

export function placeZombie(index, x, z) {
  const zombie = state.modelZombies[index];
  zombie.group.position.set(x, 0, z);
  zombie.cell = { x: Math.round(x / 5), z: Math.round(z / 5) };
  zombie.group.visible = true;
  return zombie;
}

export const activeZombies = () => state.modelZombies.filter((zombie) => zombie.group.visible);

export function inMazeWall(position) {
  const row = MAZE[Math.round(position.z / 5)];
  const cell = row?.[Math.round(position.x / 5)];
  return cell === undefined || cell === "#";
}

export function shot(name) {
  game.renderer.render(game.scene, game.camera);
  results.shots[name] = game.renderer.domElement.toDataURL("image/jpeg", 0.85);
}

export function run(body) {
  (async () => {
    try {
      await waitFor(() => state.modelZombies.length > 0, "zombie models to load");
      await body();
    } catch (error) {
      results.errors.push("HARNESS: " + (error.stack ?? error));
    }
    await fetch("/__result", { method: "POST", body: JSON.stringify(results) });
  })();
}
