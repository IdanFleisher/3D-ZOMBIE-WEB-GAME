// Pool of 6 zombies: 4 active normally, up to 6 during the Blood Moon, and
// every spawn lands in open space.
import {
  activeZombies, aim, check, clickStart, fire, frame, frames, game, inMazeWall,
  pause, pick, press, resume, run, startGame, state, theme, until, waitFor,
} from "/__lib/harness.js";

const safeInForest = (zombie) => (
  !game.isForestBlocked(zombie.group.position.x, zombie.group.position.z, 0.7)
);

async function timerFires(count) {
  const counts = [];
  for (let index = 0; index < count; index += 1) {
    state.zombieSpawnTimer = 0.001;
    await frames(2);
    counts.push(activeZombies().length);
  }
  state.zombieSpawnTimer = 999;
  return counts;
}

const killAll = () => state.modelZombies.forEach((zombie) => { zombie.group.visible = false; });
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

run(async () => {
  check("pool of 6, cap of 4", state.modelZombies.length === 6 && state.maxActiveZombies === 4);
  check("4 active on load", activeZombies().length === 4);

  await startGame();
  state.zombieSpawnTimer = 999;
  check("maze start: 4 in open cells", activeZombies().length === 4 && activeZombies().every((z) => !inMazeWall(z.group.position)));
  const capped = await timerFires(3);
  check("maze cap holds at 4", same(capped, [4, 4, 4]), capped);

  killAll();
  const refill = [];
  let allOpen = true;
  for (let index = 0; index < 6; index += 1) {
    refill.push((await timerFires(1))[0]);
    allOpen = allOpen && activeZombies().every((zombie) => !inMazeWall(zombie.group.position));
  }
  check("refills from empty to 4", same(refill, [1, 2, 3, 4, 4, 4]), refill);
  check("refills spawn in open cells", allOpen);

  killAll();
  const extra = state.modelZombies[5];
  extra.group.position.set(5, 0, 20);
  extra.cell = { x: 1, z: 4 };
  extra.speed = 1.6;
  extra.group.visible = true;
  state.player.set(5, 1.45, 5);
  const startZ = extra.group.position.z;
  await frames(12);
  check("an extra zombie walks to the player", extra.group.position.z < startZ);
  pick("laser");
  aim(extra.group.position.x, 1.45, extra.group.position.z);
  await frames(2);
  state.ammo = 8;
  state.lastShot = 0;
  fire();
  check("an extra zombie can be killed", !extra.group.visible);

  await pause();
  theme("forest");
  await resume();
  await frame();
  state.zombieSpawnTimer = 999;
  check("forest start: 4 in clear spots", activeZombies().length === 4 && activeZombies().every(safeInForest));

  const altar = state.altars[0];
  state.player.set(altar.group.position.x + 0.8, 1.45, altar.group.position.z);
  await waitFor(() => state.nearbyAltar, "altar prompt");
  press("KeyE");
  check("altar starts the Blood Moon and spawns one", state.bloodMoon.active && activeZombies().length === 5);
  state.zombieSpawnTimer = 999;
  state.bloodMoon.remaining = 500;
  const moon = await timerFires(4);
  check("Blood Moon cap holds at 6", same(moon, [6, 6, 6, 6]), moon);
  check("Blood Moon spawns in clear spots", activeZombies().every(safeInForest));

  state.bloodMoon.remaining = 0.001;
  await waitFor(() => !state.bloodMoon.active, "Blood Moon end");
  const afterMoon = await timerFires(2);
  check("survivors stay after the moon, no new spawns", same(afterMoon, [6, 6]), afterMoon);
  let hidden = 0;
  activeZombies().forEach((zombie) => {
    if (hidden < 3) {
      zombie.group.visible = false;
      hidden += 1;
    }
  });
  const backToCap = await timerFires(3);
  check("refills back to 4 after the moon", same(backToCap, [4, 4, 4]), backToCap);

  await pause();
  theme("mirror");
  check("theme switch resets to 4", activeZombies().length === 4);
  await resume();
  state.exitUnlocked = true;
  state.player.copy(state.exit).setY(1.45);
  await until(() => !state.running, 60000);
  clickStart();
  await waitFor(() => state.running && state.time > 0, "restart");
  await frame();
  check("restart resets to 4", activeZombies().length === 4 && activeZombies().every((z) => !inMazeWall(z.group.position)));
});
