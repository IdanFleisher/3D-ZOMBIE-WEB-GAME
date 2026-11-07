// Mirror keys spawn for the active theme, the run can be won in both themes,
// every weapon fires, and clicking the active theme keeps progress.
import {
  check, clickStart, fire, frame, inMazeWall, pause, pick, resume, run,
  setKeepHealth, sleep, startGame, state, theme, until, waitFor,
} from "/__lib/harness.js";

async function smokeWeapons() {
  for (const weapon of ["laser", "plasma", "knife", "rpg", "net"]) {
    pick(weapon);
    await sleep(600);
    state.lastShot = 0;
    const before = { ammo: state.ammo, rpg: state.rpgAmmo, net: state.netAmmo };
    fire();
    check(`${state.theme} ${weapon} selected`, state.currentWeapon === weapon);
    const fired = weapon === "knife"
      ? state.lastShot > 0
      : state.ammo < before.ammo || state.rpgAmmo < before.rpg || state.netAmmo < before.net;
    check(`${state.theme} ${weapon} fires`, fired, before);
    await waitFor(() => state.netGunState === "ready" || weapon !== "net", "net reload");
  }
  pick("laser");
}

async function switchAndWin(from, to) {
  theme(from);
  await startGame();
  await smokeWeapons();
  await frame();
  await pause();
  theme(to);
  const expectedY = to === "forest" ? 1.0 : 1.15;
  check(`${from} -> ${to}: theme applied, still paused`, state.theme === to && state.paused);
  check(
    `${from} -> ${to}: keys spawned for the new theme`,
    state.mirrorKeys.length === 3 && state.mirrorKeys.every((key) => key.baseY === expectedY),
  );
  if (to === "mirror") {
    check(
      "forest -> mirror: no key inside a maze wall",
      state.mirrorKeys.every((key) => !inMazeWall(key.group.position)),
      state.mirrorKeys.map((key) => key.group.position.toArray()),
    );
  }
  await resume();
  await frame();
  const altars = state.altars.filter((altar) => altar.group.visible).length;
  check(`${to}: altars visible only in the forest`, to === "forest" ? altars === 3 : altars === 0, altars);

  for (const key of state.mirrorKeys) {
    state.player.set(key.group.position.x, 1.45, key.group.position.z);
    await until(() => key.collected, 60000);
  }
  check(`${to}: all keys collected, exit unlocked`, state.keysCollected === 3 && state.exitUnlocked);
  state.player.copy(state.exit).setY(1.45);
  await until(() => !state.running, 60000);
  check(`${to}: reaching the exit wins`, document.querySelector("#message h1").textContent === "Escaped");
}

async function sameThemeKeepsProgress() {
  theme("mirror");
  clickStart();
  await waitFor(() => state.running && state.time > 0, "restart");
  const key = state.mirrorKeys[0];
  state.player.set(key.group.position.x, 1.45, key.group.position.z);
  await until(() => key.collected, 60000);
  setKeepHealth(false);
  state.health = 77;
  await pause();
  const time = state.time;
  theme("mirror");
  check(
    "clicking the active theme keeps progress",
    state.keysCollected === 1 && state.health === 77 && state.time === time && state.paused,
    { keys: state.keysCollected, health: state.health, paused: state.paused },
  );
  setKeepHealth(true);
  theme("forest");
  check("clicking the other theme still resets", state.theme === "forest" && state.keysCollected === 0);
}

run(async () => {
  await switchAndWin("mirror", "forest");
  await switchAndWin("forest", "mirror");
  await sameThemeKeepsProgress();
});
