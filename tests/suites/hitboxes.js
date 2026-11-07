// Zombie capsule hitboxes: head and feet shots land, aim assist still works,
// walls block shots, and the nearest zombie takes the hit.
import {
  aim, check, fire, frames, hideZombies, pause, pick, placeZombie, resume, run,
  startGame, state, theme,
} from "/__lib/harness.js";

async function shoot(weapon, from, target) {
  state.ammo = 8;
  pick(weapon);
  state.player.set(from[0], 1.45, from[1]);
  aim(...target);
  await frames(3);
  state.lastShot = 0;
  fire();
}

async function shotKills(weapon, offsetX, y, distance = 8) {
  hideZombies();
  const zombie = placeZombie(0, 5, 5 + distance);
  await shoot(weapon, [5, 5], [5 + offsetX, y, 5 + distance]);
  return !zombie.group.visible;
}

run(async () => {
  await startGame();
  for (const weapon of ["laser", "plasma"]) {
    for (const [part, y] of [["feet", 0.2], ["shin", 0.6], ["body", 1.45], ["head", 2.4], ["top of head", 2.5]]) {
      check(`${weapon} hits ${part}`, await shotKills(weapon, 0, y));
    }
    check(`${weapon} misses over the head`, !await shotKills(weapon, 0, 3.0));
  }
  check("laser aim assist at 0.7", await shotKills("laser", 0.7, 1.45));
  check("laser misses at 1.3", !await shotKills("laser", 1.3, 1.45));
  check("plasma aim assist at 0.55", await shotKills("plasma", 0.55, 1.45));
  check("plasma misses at 1.0", !await shotKills("plasma", 1.0, 1.45));
  check("point blank hit", await shotKills("laser", 0, 1.45, 0.25));

  hideZombies();
  const walled = placeZombie(0, 15, 10);
  await shoot("laser", [5, 10], [15, 1.45, 10]);
  check("walls block shots", walled.group.visible);

  hideZombies();
  const near = placeZombie(0, 5.4, 10);
  const far = placeZombie(1, 5, 18);
  await shoot("laser", [5, 5], [5, 1.45, 18]);
  check("the nearer zombie takes the hit", !near.group.visible && far.group.visible);

  await pause();
  theme("forest");
  await resume();
  for (const [part, y] of [["feet", 0.2], ["body", 1.45], ["head", 2.4]]) {
    hideZombies();
    const zombie = placeZombie(0, 6, 8);
    await shoot("laser", [2.5, 4], [6, y, 8]);
    check(`forest laser hits ${part}`, !zombie.group.visible);
  }

  const zombie = state.modelZombies[0];
  check("hitbox is an invisible mesh", zombie.targetObject.isMesh && !zombie.targetObject.visible);
  let halvesHaveHitbox = false;
  [zombie.severPair.upper, zombie.severPair.lower].forEach((half) => half.traverse((object) => {
    if (object.geometry === zombie.targetObject.geometry) halvesHaveHitbox = true;
  }));
  check("sever halves do not clone the hitbox", !halvesHaveHitbox);
});
