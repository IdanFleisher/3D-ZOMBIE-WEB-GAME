// Spawning, weapon kills, severing and explosion damage across both themes.
import {
  activeZombies, aim, check, fire, frame, frames, game, hideZombies, pause, pick,
  resume, run, sleep, startGame, state, theme, until,
} from "/__lib/harness.js";

const { combatApi, cows, crows } = game;

async function spawnChecks(label) {
  state.modelZombies.forEach((zombie, index) => { zombie.group.visible = index < 4; });
  await frame();
  state.zombieSpawnTimer = 0.001;
  await frames(2);
  check(`${label}: full pool stays at 4`, activeZombies().length === 4 && state.zombieSpawnTimer > 20);
  state.modelZombies[1].group.visible = false;
  state.zombieSpawnTimer = 0.001;
  await frames(2);
  check(`${label}: a dead zombie respawns`, activeZombies().length === 4 && state.zombieSpawnTimer > 20);
}

async function shootZombie(weapon, distance) {
  state.ammo = 8;
  state.rpgAmmo = 3;
  state.rpgLoaded = true;
  state.rpgReloadTimer = 0;
  pick(weapon);
  hideZombies();
  const zombie = state.modelZombies[0];
  zombie.group.position.set(5, 0, 5 + distance);
  zombie.cell = { x: 1, z: 1 };
  zombie.group.visible = true;
  state.player.set(5, 1.45, 5);
  aim(5, 1.45, 5 + distance);
  await frames(3);
  const ammo = state.ammo;
  state.lastShot = 0;
  fire();
  const killed = weapon === "rpg"
    ? await until(() => !zombie.group.visible, 120000)
    : !zombie.group.visible;
  check(`${weapon} kills a zombie`, killed);
  check(`${weapon} uses the right ammo`, ammo - state.ammo === (["laser", "plasma"].includes(weapon) ? 1 : 0));
  if (weapon === "knife") {
    check("knife severs a zombie", zombie.severPair.upper.visible && zombie.severPair.lower.visible);
  }
  await sleep(300);
}

async function hitSprite(list, label, weapon, standoff) {
  const target = list.find((entry) => entry.sprite.visible);
  if (!target) {
    check(`${label} available`, false);
    return;
  }
  hideZombies();
  pick(weapon);
  for (let attempt = 0; attempt < 12 && target.sprite.visible; attempt += 1) {
    const position = target.sprite.position;
    const angle = attempt * 0.9;
    state.ammo = 8;
    state.player.set(position.x + Math.cos(angle) * standoff, 1.45, position.z + Math.sin(angle) * standoff);
    aim(position.x, position.y, position.z);
    await frames(2);
    aim(target.sprite.position.x, target.sprite.position.y, target.sprite.position.z);
    await frame();
    state.lastShot = 0;
    fire();
    await sleep(30);
  }
  check(`${weapon} kills a ${label}`, !target.sprite.visible);
}

run(async () => {
  await startGame();
  await spawnChecks("maze");
  for (const [weapon, distance] of [["laser", 8], ["plasma", 7], ["knife", 2], ["rpg", 14]]) {
    await shootZombie(weapon, distance);
  }

  await pause();
  theme("forest");
  await resume();
  await frame();
  await spawnChecks("forest");

  Object.assign(state.bloodMoon, { active: true, remaining: 20 });
  state.zombieSpawnTimer = 0.001;
  await frames(2);
  check("Blood Moon spawn timer resets to 10", Math.round(state.zombieSpawnTimer) === 10, state.zombieSpawnTimer);
  Object.assign(state.bloodMoon, { active: false, remaining: 0 });

  await hitSprite(cows, "cow", "laser", 5);
  await hitSprite(cows, "cow", "knife", 1.8);
  await hitSprite(crows, "crow", "laser", 5);

  state.modelZombies.forEach((zombie) => { zombie.group.visible = true; });
  const targets = combatApi.getExplosionTargets();
  const types = [...new Set(targets.map((target) => target.type))].sort();
  check("explosion targets", JSON.stringify(types) === JSON.stringify(["cow", "crow", "modelZombie", "worm"]), types);
  for (const type of types) {
    const target = combatApi.getExplosionTargets().find((entry) => entry.type === type);
    if (!target) continue;
    const killed = combatApi.applyExplosionDamage(target, target.maxHealth + 1, target.position.clone());
    const hidden = ["modelZombie", "worm"].includes(type) ? !target.owner.group.visible : !target.object.visible;
    check(`explosion kills a ${type}`, killed && hidden);
  }

  const hurt = combatApi.getExplosionTargets().find((target) => target.type === "modelZombie");
  combatApi.applyExplosionDamage(hurt, 5, hurt.position);
  check("partial explosion damage leaves the zombie alive", hurt.owner.group.visible && hurt.owner.rpgHealth === 100);
  combatApi.resetExplosionDamage();
  check("explosion damage resets", hurt.owner.rpgHealth === undefined);
});
