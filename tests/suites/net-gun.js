// Net Gun FSM: ready, firing, reloading and empty, with timing, R handling,
// holstering, pause, the ammo altar and other weapons unaffected.
import {
  check, clickStart, fire, frame, frames, game, hideZombies, near, pause, pick,
  press, resume, round, run, shot, sleep, startGame, state, until, waitFor,
} from "/__lib/harness.js";

const hud = () => document.querySelector("#ammo").textContent;
const held = () => game.camera.children.find((child) => child.name === "held-net-gun");
const gunIs = (name) => waitFor(() => state.netGunState === name, "gun " + name);

run(async () => {
  await startGame();
  hideZombies();
  check("weapon button exists", document.querySelector('.weapon-button[data-weapon="net"]'));
  pick("net");
  await frames(2);
  check("5 selects the net gun", state.currentWeapon === "net" && state.netGunState === "ready" && held().visible);
  check("HUD shows 3 nets", hud() === "3");
  await sleep(500);
  shot("held");

  state.lastShot = 0;
  fire();
  const fireTime = state.time;
  check("firing uses one net", state.netGunState === "firing" && state.netAmmo === 2);
  fire();
  check("cannot fire again while firing", state.netAmmo === 2);
  await gunIs("reloading");
  const reloadTime = state.time;
  await frame();
  check("HUD shows Reloading", hud() === "Reloading");
  press("KeyR");
  await gunIs("ready");
  check("firing lasts about 0.15s", near(reloadTime - fireTime, 0.15, 0.06), round(reloadTime - fireTime));
  check("reload lasts about 1.5s", near(state.time - reloadTime, 1.5, 0.06), round(state.time - reloadTime));
  check("R is ignored mid-reload", state.netAmmo === 2);

  press("KeyR");
  check("R from ready starts a reload", state.netGunState === "reloading");
  await gunIs("ready");
  check("R refills to 3", state.netAmmo === 3);
  press("KeyR");
  check("R at full does nothing", state.netGunState === "ready");

  for (let shotIndex = 0; shotIndex < 3; shotIndex += 1) {
    await gunIs("ready");
    fire();
  }
  await gunIs("empty");
  check("last net goes straight to empty", state.netAmmo === 0 && hud() === "0");
  fire();
  await frame();
  check("dry fire does nothing", state.netGunState === "empty");
  press("KeyR");
  check("R from empty starts a reload", state.netGunState === "reloading");
  await frame();
  pick("laser");
  await frame();
  check("gun hides when holstered", !held().visible);
  await gunIs("ready");
  check("reload finishes while holstered", state.netAmmo === 3);

  pick("net");
  await frame();
  fire();
  await gunIs("reloading");
  await pause();
  const pausedAt = state.time;
  await sleep(2500);
  check("reload pauses with the game", state.netGunState === "reloading" && state.time === pausedAt);
  await resume();
  await gunIs("ready");

  press("KeyV", "v");
  await frames(2);
  check("gun hidden in third person", !held().visible);
  press("KeyV", "v");
  await frame();

  state.netAmmo = 0;
  state.netGunState = "empty";
  await frame();
  state.netAmmo = 3;
  await gunIs("ready");
  check("empty recovers when ammo returns", state.netAmmo === 3);

  pick("rpg");
  await frame();
  state.lastShot = 0;
  fire();
  check("RPG still fires", state.rpgAmmo === 2);
  pick("laser");
  await frame();
  state.lastShot = 0;
  fire();
  check("laser still fires", state.ammo === 7);

  pick("net");
  await frame();
  fire();
  await gunIs("reloading");
  state.exitUnlocked = true;
  state.player.copy(state.exit).setY(1.45);
  await until(() => !state.running, 60000);
  check("gun hidden after game over", !held().visible);
  clickStart();
  await waitFor(() => state.running && state.time > 0, "restart");
  await frame();
  check("restart resets the gun", state.netGunState === "ready" && state.netAmmo === 3);
});
