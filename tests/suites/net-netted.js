// Netted zombies freeze for 6 seconds, deal no damage, struggle at the end,
// can be killed, and leave no stale net behind.
import * as THREE from "three";
import {
  aim, check, fire, frame, frames, game, gameWait, hideZombies, near, pause,
  pick, placeZombie, resume, round, run, setKeepHealth, sleep, startGame, state,
  theme, waitFor,
} from "/__lib/harness.js";

const { netZombie, combatApi } = game;
const nets = () => game.scene.children.filter((child) => child.name === "net-projectile");

async function netWithGun(zombie) {
  pick("net");
  state.netAmmo = 3;
  await waitFor(() => state.netGunState === "ready", "gun ready");
  await waitFor(() => nets().every((net) => net.userData.status === "pooled"), "nets pooled");
  aim(zombie.group.position.x, 1.45, zombie.group.position.z);
  await frames(3);
  const before = zombie.netRemaining;
  state.lastShot = 0;
  fire();
  await waitFor(() => zombie.status === "netted" && zombie.netRemaining > before + 0.5, "net hit");
}

const snapshot = (zombie) => ({
  position: zombie.group.position.clone(),
  quaternion: zombie.group.quaternion.clone(),
  clip: zombie.walkAction.time,
});

async function healthAfterContact(zombie) {
  state.player.set(zombie.group.position.x, 1.45, zombie.group.position.z - 0.5);
  setKeepHealth(false);
  state.health = 100;
  await gameWait(0.6);
  const health = state.health;
  setKeepHealth(true);
  return health;
}

function handLocal(root, frameObject) {
  let bone = null;
  root.traverse((object) => { if (object.isBone && object.name.endsWith("LeftHand")) bone = object; });
  frameObject.updateWorldMatrix(true, true);
  return frameObject.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
}

run(async () => {
  await startGame();
  hideZombies();
  const zombie = placeZombie(0, 5, 20);
  zombie.speed = 1.42;
  state.player.set(5, 1.45, 5);
  await netWithGun(zombie);
  const hitTime = state.time;
  const frozen = snapshot(zombie);
  const base = zombie.model.position.x;
  let turned = false;
  for (const [x, z] of [[5, 5], [3.5, 12], [6.5, 12], [5, 8]]) {
    state.player.set(x, 1.45, z);
    await gameWait(0.5);
    if (zombie.group.quaternion.angleTo(frozen.quaternion) > 0.001) turned = true;
  }
  check("netted zombie does not move", zombie.group.position.distanceTo(frozen.position) < 0.001);
  check("netted animation is paused", zombie.walkAction.time === frozen.clip && zombie.walkAction.getEffectiveTimeScale() === 0);
  check("netted zombie does not turn", !turned);
  check("no struggle before the last 1.2s", zombie.model.position.x === base);
  check("no contact damage while netted", await healthAfterContact(zombie) === 100);

  await waitFor(() => zombie.netRemaining < 1.0, "struggle phase");
  let shake = 0;
  for (let index = 0; index < 6; index += 1) {
    shake = Math.max(shake, Math.abs(zombie.model.position.x - base));
    await frame();
  }
  check("struggles in the last 1.2s", shake > 0.005 && zombie.status === "netted", round(shake));
  await waitFor(() => zombie.status === "free", "release");
  check("net lasts 6 seconds", near(state.time - hitTime, 6, 0.15), round(state.time - hitTime));
  check("model returns to rest on release", zombie.model.position.x === base);
  const released = snapshot(zombie);
  state.player.set(3.5, 1.45, 8);
  await gameWait(0.6);
  check("walks again after release", zombie.group.position.distanceTo(released.position) > 0.1 && zombie.walkAction.time !== released.clip);
  check("contact damage resumes after release", await healthAfterContact(zombie) < 100);

  hideZombies();
  let target = placeZombie(0, 5, 14);
  state.player.set(5, 1.45, 5);
  await netWithGun(target);
  await gameWait(3);
  await netWithGun(target);
  check("a second net restarts the timer", target.netRemaining > 5.5, round(target.netRemaining));
  await pause();
  const remaining = target.netRemaining;
  await sleep(2000);
  check("net timer pauses with the game", target.netRemaining === remaining);
  await resume();

  pick("laser");
  state.ammo = 8;
  aim(5, 1.45, 14);
  await frames(2);
  state.lastShot = 0;
  fire();
  check("laser kills a netted zombie", !target.group.visible);
  target.speed = 1.42;
  state.modelZombies.forEach((entry, index) => { entry.group.visible = index !== 0 && index < 4; });
  state.zombieSpawnTimer = 0.001;
  await waitFor(() => target.group.visible, "respawn");
  state.zombieSpawnTimer = 999;
  const respawned = snapshot(target);
  await gameWait(0.5);
  check("respawn clears the net", target.status === "free" && target.netRemaining === 0);
  check("respawned zombie walks", target.group.position.distanceTo(respawned.position) > 0);

  hideZombies();
  target = placeZombie(0, 5, 13);
  state.player.set(5, 1.45, 5);
  await netWithGun(target);
  const frozenHand = handLocal(target.model, target.group);
  pick("knife");
  state.player.set(5, 1.45, 11);
  aim(5, 1.45, 13);
  await frames(3);
  state.lastShot = 0;
  fire();
  const half = target.severPair.upper;
  check("knife severs a netted zombie in its frozen pose", !target.group.visible && half.visible && handLocal(half.userData.model, half).distanceTo(frozenHand) < 0.01);

  hideZombies();
  const exploded = placeZombie(1, 5, 13);
  netZombie(exploded);
  const explosionTarget = combatApi.getExplosionTargets().find((entry) => entry.owner === exploded);
  combatApi.applyExplosionDamage(explosionTarget, explosionTarget.maxHealth + 1, explosionTarget.position);
  check("RPG kills a netted zombie", !exploded.group.visible);

  hideZombies();
  [0, 1, 4, 5].forEach((index) => netZombie(placeZombie(index, 5, 10 + index)));
  await pause();
  theme("forest");
  check("theme reset frees every zombie", state.modelZombies.every((entry) => entry.status === "free" && entry.netRemaining === 0));
  await resume();
  await frame();

  hideZombies();
  const forestZombie = placeZombie(0, 8, 8);
  state.player.set(3, 1.45, 4);
  netZombie(forestZombie);
  state.bloodMoon.freezeRemaining = 1;
  await frames(2);
  const tint = forestZombie.originalMaterials[0].material.color.getHex();
  await waitFor(() => state.bloodMoon.freezeRemaining === 0, "Blood Moon freeze end");
  await frames(2);
  check("Blood Moon freeze tints cyan", tint === 0x8ee8ff);
  check("net outlasts the Blood Moon freeze", forestZombie.status === "netted");
  check("tint restores after the freeze", forestZombie.originalMaterials[0].material.color.getHex() === forestZombie.originalMaterials[0].color.getHex());
});
