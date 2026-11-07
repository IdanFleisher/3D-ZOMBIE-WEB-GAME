// Net projectile: hits zombies under the crosshair, stops at walls, floor,
// ceiling, trees and max range, and passes through cows.
import {
  aim, check, fire, frame, frames, game, hideZombies, pause, pick,
  placeZombie, press, resume, round, run, shot, sleep, startGame, state, theme,
  waitFor,
} from "/__lib/harness.js";

const nets = () => game.scene.children.filter((child) => child.name === "net-projectile");

async function loaded() {
  state.netAmmo = 3;
  await waitFor(() => state.netGunState === "ready", "gun ready");
  await waitFor(() => nets().every((net) => net.userData.status === "pooled"), "nets pooled");
}

async function launch(from, target) {
  await loaded();
  state.player.set(from[0], 1.45, from[1]);
  aim(...target);
  await frames(3);
  state.lastShot = 0;
  fire();
  const net = nets().find((entry) => entry.userData.status === "flying");
  if (!net) throw new Error("net did not launch");
  return net;
}

async function landing(net) {
  await waitFor(() => net.userData.status !== "flying", "net to land");
  return {
    hit: net.userData.target,
    status: net.userData.target ? "wrapped" : net.userData.status,
    at: net.position.clone(),
  };
}

run(async () => {
  await startGame();
  hideZombies();
  pick("net");
  await frame();
  check("pool of 3 nets", nets().length === 3);

  for (const [part, y] of [["body", 1.45], ["head", 2.4], ["feet", 0.2]]) {
    hideZombies();
    const zombie = placeZombie(0, 5, 13);
    const net = await launch([5, 5], [5, y, 13]);
    if (part === "body") {
      await frame();
      shot("flying");
    }
    const result = await landing(net);
    check(`net hits the ${part}`, result.hit === zombie);
  }

  hideZombies();
  let result = await landing(await launch([5, 5], [5, 1.45, 27.5]));
  check("wall stops the net", result.status === "spent" && Math.abs(result.at.z - 27.5) < 0.1, result.at.toArray());
  result = await landing(await launch([5, 5], [5, 0, 12]));
  check("floor stops the net", result.status === "spent" && result.at.y < 0.1);
  result = await landing(await launch([5, 5], [5, 3.4, 12]));
  check("ceiling stops the net", result.status === "spent" && result.at.y > 3.3);
  result = await landing(await launch([55, 5], [55, 1.45, 45]));
  check("net spends at 30 units", result.status === "spent" && Math.abs(result.at.z - 5 - 32) < 1.5, round(result.at.z));

  const walled = placeZombie(0, 15, 10);
  result = await landing(await launch([5, 10], [15, 1.45, 10]));
  check("zombie behind a wall is not netted", result.status === "spent" && result.hit !== walled);

  hideZombies();
  result = await landing(await launch([5, 3.1], [5, 1.45, -5]));
  check("point blank against a wall does not pass through", result.status === "spent" && result.at.z >= 2.4);
  let zombie = placeZombie(0, 5, 5.3);
  result = await landing(await launch([5, 5], [5, 1.45, 5.3]));
  check("point blank zombie is netted", result.hit === zombie);

  hideZombies();
  const near = placeZombie(0, 5, 10);
  placeZombie(1, 5, 18);
  result = await landing(await launch([5, 5], [5, 1.45, 18]));
  check("the nearer zombie is netted", result.hit === near);

  for (const distance of [8, 18]) {
    hideZombies();
    zombie = placeZombie(0, 5, 5 + distance);
    result = await landing(await launch([5, 5], [5, 1.45, 5 + distance]));
    check(`lands on the crosshair at ${distance}`, result.hit === zombie && Math.abs(result.at.x - 5) < 0.05);
  }

  press("KeyV", "v");
  await frames(2);
  hideZombies();
  zombie = placeZombie(0, 5, 20);
  await loaded();
  state.player.set(5, 1.45, 8);
  state.yaw = Math.PI;
  state.pitch = 0;
  await frames(6);
  zombie.group.position.x = game.camera.position.x;
  state.pitch = Math.atan2(1.5 - game.camera.position.y, 20 - game.camera.position.z);
  await frames(4);
  state.lastShot = 0;
  fire();
  result = await landing(nets().find((net) => net.userData.status === "flying"));
  check("third person net hits", result.hit === zombie);
  press("KeyV", "v");
  await frame();

  hideZombies();
  zombie = placeZombie(0, 5, 25);
  const flying = await launch([5, 5], [5, 1.45, 25]);
  await frame();
  await pause();
  const pausedAt = flying.position.clone();
  await sleep(1200);
  check("net pauses mid-flight", flying.position.equals(pausedAt));
  await resume();
  result = await landing(flying);
  check("net resumes and hits", result.hit === zombie);

  await launch([5, 5], [5, 1.45, 20]);
  await pause();
  theme("forest");
  check("theme reset clears nets in flight", nets().every((net) => !net.visible && net.userData.status === "pooled"));
  await resume();
  await frame();

  hideZombies();
  zombie = placeZombie(0, 7, 8);
  result = await landing(await launch([3, 4], [7, 1.45, 8]));
  check("forest net hits", result.hit === zombie);

  const tree = game.forestTreeColliders
    .filter((entry) => entry.position.x > 8 && entry.position.x < 52 && entry.position.z > 8 && entry.position.z < 42)
    .sort((a, b) => b.radius - a.radius)[0];
  hideZombies();
  zombie = placeZombie(0, tree.position.x + 4, tree.position.z);
  result = await landing(await launch([tree.position.x - 4, tree.position.z], [tree.position.x + 4, 1.45, tree.position.z]));
  check("trees stop the net", result.status === "spent" && result.hit !== zombie);

  let caught = 0;
  let sweeps = 0;
  for (const step of [0.15, 0.3, 0.72]) {
    for (let index = 0; index < 40; index += 1) {
      const angle = (index / 40) * Math.PI * 2 + 0.013;
      const point = tree.position.clone().setY(1.45);
      point.x -= Math.cos(angle) * 5.05;
      point.z -= Math.sin(angle) * 5.05;
      sweeps += 1;
      for (let segment = 0; segment < 80; segment += 1) {
        const next = point.clone();
        next.x += Math.cos(angle) * step;
        next.z += Math.sin(angle) * step;
        if (game.combatApi.findProjectileHit(point, next)) {
          caught += 1;
          break;
        }
        point.copy(next);
      }
    }
  }
  check("trees are caught at every frame rate", caught === sweeps, `${caught}/${sweeps}`);

  const cow = game.cows.find((entry) => entry.sprite.visible);
  hideZombies();
  zombie = placeZombie(0, cow.sprite.position.x + 3, cow.sprite.position.z);
  result = await landing(await launch(
    [cow.sprite.position.x - 3, cow.sprite.position.z],
    [cow.sprite.position.x + 3, 1.45, cow.sprite.position.z],
  ));
  check("nets pass through cows", result.hit === zombie && cow.sprite.visible);

  const altar = state.altars.find((entry) => entry.rewardType === "ammo");
  await loaded();
  state.netAmmo = 0;
  await frame();
  state.player.set(altar.group.position.x + 0.8, 1.45, altar.group.position.z);
  await waitFor(() => state.nearbyAltar?.altar === altar, "ammo altar");
  press("KeyE");
  check("ammo altar refills nets", state.netAmmo === 3);
});
