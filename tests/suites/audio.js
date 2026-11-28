// Audio wiring: the game starts and plays with audio in both worlds, every
// sound fires from the right action, cooldowns hold, and the ambient bed and
// audio context follow the game lifecycle.
import {
  aim, check, clickStart, fire, frame, frames, game, gameWait, hideZombies,
  pause, pick, placeZombie, press, resume, run, setKeepHealth, sleep, startGame,
  state, theme, until, waitFor,
} from "/__lib/harness.js";

const { audio, crows } = game;
const calls = [];
for (const name of [
  "init", "startAmbient", "stopAmbient", "weapon", "play", "explosion",
  "setBloodMoon", "setHealth", "suspend", "resume", "toggleMute",
]) {
  const original = audio[name];
  audio[name] = function record(...args) {
    calls.push({ name, args });
    return original.apply(this, args);
  };
}
const contexts = [];
const NativeAudioContext = window.AudioContext;
window.AudioContext = class extends NativeAudioContext {
  constructor(...args) {
    super(...args);
    contexts.push(this);
  }
};

const mark = () => calls.length;
const since = (start, name, first) => calls
  .slice(start)
  .filter((call) => call.name === name && (first === undefined || call.args[0] === first));
const nets = () => game.scene.children.filter((child) => child.name === "net-projectile");
const soundHud = () => document.querySelector("#sound").textContent;

function setHidden(hidden) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function fireAt(weapon, target) {
  pick(weapon);
  state.ammo = 8;
  state.rpgAmmo = 3;
  state.rpgLoaded = true;
  state.rpgReloadTimer = 0;
  if (weapon === "net") {
    state.netAmmo = 3;
    await waitFor(() => state.netGunState === "ready", "net gun ready");
    await waitFor(() => nets().every((net) => net.userData.status === "pooled"), "nets pooled");
  }
  if (target) aim(...target);
  await frames(2);
  const start = mark();
  state.lastShot = 0;
  fire();
  return start;
}

run(async () => {
  check("no audio context before Start", contexts.length === 0);

  let start = mark();
  await startGame();
  const context = contexts[0];
  check("Start creates one audio context", contexts.length === 1);
  await until(() => context?.state === "running", 20000);
  check("audio context runs after Start", context?.state === "running", context?.state);
  check("Start begins the maze ambient", since(start, "startAmbient", "maze").length === 1);
  check("Start reports full health", since(start, "setHealth").some((call) => call.args[0] === 1));

  hideZombies();
  state.player.set(5, 1.45, 5);
  for (const [weapon, sound] of [["laser", "laser"], ["plasma", "plasma"], ["knife", "cleaver"], ["rpg", "rpg"], ["net", "net"]]) {
    start = await fireAt(weapon, [5, 1.45, 25]);
    check(`${weapon} plays '${sound}' once per shot`, since(start, "weapon", sound).length === 1 && since(start, "weapon").length === 1);
  }
  start = await fireAt("plasma");
  await frames(2);
  state.lastShot = 0;
  fire();
  check("plasma plays once per shot when fired twice", since(start, "weapon", "plasma").length === 2);

  start = await fireAt("rpg", [5, 1.45, 25]);
  await waitFor(() => since(start, "explosion").length > 0, "explosion sound");
  const [explosion] = since(start, "explosion");
  check(
    "RPG detonation plays an explosion with pan and distance",
    typeof explosion.args[0].pan === "number" && explosion.args[1] > 0 && explosion.args[1] <= 1,
    explosion.args,
  );

  hideZombies();
  let zombie = placeZombie(0, 5, 7.2);
  state.player.set(5, 1.45, 5);
  start = await fireAt("knife", [5, 1.45, 7.2]);
  check("cleaver hit on a zombie plays 'cleaverHit'", !zombie.group.visible && since(start, "play", "cleaverHit").length === 1);
  hideZombies();
  start = await fireAt("knife", [5, 1.45, 9]);
  check("cleaver swing that misses plays no hit", since(start, "play", "cleaverHit").length === 0);

  zombie = placeZombie(0, 5, 13);
  start = await fireAt("net", [5, 1.45, 13]);
  await waitFor(() => zombie.status === "netted", "net hit");
  check("net catching a zombie plays 'netHit'", since(start, "play", "netHit").length === 1);

  hideZombies();
  zombie = placeZombie(1, 5, 20);
  zombie.speed = 1.42;
  state.player.set(5, 1.45, 5);
  start = mark();
  await waitFor(() => zombie.noticedPlayer, "zombie to notice the player");
  check("a zombie groans when it notices the player", since(start, "play", "groan").length === 1);
  zombie.speed = 0;
  state.player.set(5, 1.45, zombie.group.position.z - 0.4);
  setKeepHealth(false);
  state.health = 100;
  start = mark();
  await gameWait(2);
  const hurts = since(start, "play", "hurt").length;
  check("contact damage plays 'hurt' on a cooldown", hurts >= 2 && hurts <= 5, hurts);
  check("contact damage lowers the reported health", since(start, "setHealth").some((call) => call.args[0] < 1));
  check("groans are rate-limited per zombie", since(start, "play", "groan").length <= 1);
  setKeepHealth(true);
  hideZombies();
  state.player.set(5, 1.45, 5);
  await frame();

  start = mark();
  for (const key of state.mirrorKeys) {
    state.player.set(key.group.position.x, 1.45, key.group.position.z);
    await until(() => key.collected, 60000);
  }
  check("each shard plays 'shard'", since(start, "play", "shard").length === 3);
  check("the third shard plays 'exitUnlocked'", since(start, "play", "exitUnlocked").length === 1);

  start = mark();
  await pause();
  await until(() => context.state === "suspended", 20000);
  check("pausing suspends audio", since(start, "suspend").length >= 1 && context.state === "suspended");
  await resume();
  await until(() => context.state === "running", 20000);
  check("resuming resumes audio", context.state === "running");

  setHidden(true);
  await until(() => context.state === "suspended", 20000);
  check("hiding the tab suspends audio", context.state === "suspended");
  setHidden(false);
  await until(() => context.state === "running", 20000);
  check("showing the tab resumes audio", context.state === "running");

  start = mark();
  press("KeyM", "m");
  check("M mutes and the HUD shows Muted", since(start, "toggleMute").length === 1 && soundHud() === "Muted");
  press("KeyM", "m");
  check("M again unmutes", soundHud() === "On");

  start = mark();
  state.player.copy(state.exit).setY(1.45);
  await until(() => !state.running, 60000);
  check("winning stops the ambient", since(start, "stopAmbient").length >= 1);
  start = mark();
  clickStart();
  await waitFor(() => state.running && state.time > 0, "restart");
  check("restart starts the ambient once", since(start, "startAmbient").length === 1);
  check("restart reuses the audio context", contexts.length === 1);

  await pause();
  start = mark();
  theme("forest");
  check("switching world while paused starts the forest ambient", since(start, "startAmbient", "forest").length === 1);
  await sleep(500);
  check("audio stays suspended until Continue", context.state === "suspended");
  await resume();
  await until(() => context.state === "running", 20000);
  await gameWait(2);
  hideZombies();

  const flying = crows.filter((crow) => !crow.perched && crow.sprite.visible);
  start = mark();
  flying.forEach((crow) => {
    crow.attackCooldown = 0;
    crow.attackTime = 0;
  });
  await frames(3);
  const caws = since(start, "play", "caw").length;
  check("swooping crows caw, with a cooldown", flying.length > 1 && caws === 1, { crows: flying.length, caws });

  const altar = state.altars[0];
  state.player.set(altar.group.position.x + 0.8, 1.45, altar.group.position.z);
  await waitFor(() => state.nearbyAltar, "altar prompt");
  start = mark();
  press("KeyE");
  check("taking an offering plays 'altar'", since(start, "play", "altar").length === 1);
  check("the Blood Moon starts its audio", since(start, "setBloodMoon").some((call) => call.args[0] === true));
  start = mark();
  state.bloodMoon.remaining = 0.001;
  await waitFor(() => !state.bloodMoon.active, "Blood Moon end");
  check("the Blood Moon fading ends its audio", since(start, "setBloodMoon").some((call) => call.args[0] === false));

  start = mark();
  setKeepHealth(false);
  state.health = 0.5;
  zombie = placeZombie(0, state.player.x, state.player.z + 0.4);
  await until(() => !state.running, 60000);
  setKeepHealth(true);
  check("dying stops the ambient", since(start, "stopAmbient").length >= 1);
  check("game over resets the Blood Moon audio", since(start, "setBloodMoon").every((call) => call.args[0] === false));
});
