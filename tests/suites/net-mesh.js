// The net mesh wraps the frozen pose, bursts on release, and the zombie turns
// back toward the player gradually.
import * as THREE from "three";
import {
  aim, check, fire, frame, frames, game, gameWait, hideZombies, pause, pick,
  placeZombie, round, run, shot, sleep, startGame, state, theme, waitFor,
} from "/__lib/harness.js";

const { netZombie } = game;

function bonesOutsideNet(zombie) {
  const { rings } = zombie.net.userData;
  const point = new THREE.Vector3();
  let outside = 0;
  let worst = 0;
  zombie.group.updateWorldMatrix(true, true);
  zombie.bones.forEach((bone) => {
    zombie.group.worldToLocal(bone.getWorldPosition(point));
    let index = rings.findIndex((ring, i) => i < rings.length - 1 && point.y <= rings[i + 1].y);
    if (index < 0) index = rings.length - 2;
    const below = rings[index];
    const above = rings[index + 1];
    const t = THREE.MathUtils.clamp((point.y - below.y) / (above.y - below.y), 0, 1);
    const lerp = (key) => below[key] + (above[key] - below[key]) * t;
    const distance = Math.hypot((point.x - lerp("cx")) / lerp("rx"), (point.z - lerp("cz")) / lerp("rz"));
    if (distance > 1 || point.y > rings.at(-1).y + 0.12) {
      outside += 1;
      worst = Math.max(worst, distance - 1);
    }
  });
  return { outside, worst: round(worst), legWidth: round(rings[1].rx * 2) };
}

function angleToPlayer(zombie) {
  const facing = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    Math.atan2(state.player.x - zombie.group.position.x, state.player.z - zombie.group.position.z),
  );
  return zombie.group.quaternion.angleTo(facing);
}

run(async () => {
  await startGame();
  hideZombies();
  pick("net");
  const zombie = placeZombie(0, 5, 13);
  state.player.set(5, 1.45, 5);
  state.netAmmo = 3;
  await waitFor(() => state.netGunState === "ready", "gun ready");
  aim(5, 1.45, 13);
  await frames(3);
  state.lastShot = 0;
  fire();
  await waitFor(() => zombie.status === "netted", "net hit");
  const projectiles = game.scene.children.filter((child) => child.name === "net-projectile");
  check("hit hands off to the zombie's net", zombie.net.visible && zombie.net.userData.phase === "wrapping" && projectiles.every((net) => !net.visible));
  await waitFor(() => zombie.net.userData.phase === "held", "net held");
  check("held net is opaque at full size", zombie.net.material.opacity === 1 && zombie.net.scale.equals(new THREE.Vector3(1, 1, 1)));
  await sleep(300);
  shot("front");
  state.player.set(5, 1.45, 10.2);
  aim(5, 1.4, 13);
  await frames(2);
  await sleep(300);
  shot("close");

  state.player.set(5, 1.45, 21);
  await waitFor(() => zombie.status === "free", "release");
  check("net bursts on release", zombie.net.userData.phase === "bursting");
  check("release starts a gradual turn", zombie.turningAfterNet && angleToPlayer(zombie) > 2.5);
  let maxRate = 0;
  let previous = zombie.group.quaternion.clone();
  let previousTime = state.time;
  while (zombie.turningAfterNet) {
    await frame();
    const dt = state.time - previousTime;
    if (dt > 0) maxRate = Math.max(maxRate, zombie.group.quaternion.angleTo(previous) / dt);
    previous = zombie.group.quaternion.clone();
    previousTime = state.time;
  }
  check("turn is capped at 3.5 rad/s", maxRate <= 3.6, round(maxRate));
  check("turn ends facing the player", angleToPlayer(zombie) < 0.02);
  check("net hides after the burst", zombie.net.userData.phase === "hidden" && !zombie.net.visible);
  state.player.set(3.5, 1.45, 16);
  await frames(2);
  check("normal tracking resumes", angleToPlayer(zombie) < 0.02);

  for (let trial = 0; trial < 5; trial += 1) {
    hideZombies();
    const posed = placeZombie(trial % 4, 5, 13);
    posed.speed = 1.42;
    state.player.set(5, 1.45, 5);
    await gameWait(0.3 + trial * 0.7);
    posed.speed = 0;
    netZombie(posed);
    await waitFor(() => posed.net.userData.phase === "held", "net held");
    const fit = bonesOutsideNet(posed);
    check(`pose ${trial}: net fits the pose`, fit.outside <= 3 && fit.worst < 0.05, fit);
    check(`pose ${trial}: net stays snug around the legs`, fit.legWidth < 1.4, fit.legWidth);
  }

  hideZombies();
  const severed = placeZombie(1, 5, 13);
  netZombie(severed);
  await waitFor(() => severed.net.userData.phase === "held", "net held");
  pick("knife");
  state.player.set(5, 1.45, 11);
  aim(5, 1.45, 13);
  await frames(3);
  state.lastShot = 0;
  fire();
  let halvesHaveNet = false;
  [severed.severPair.upper, severed.severPair.lower].forEach((half) => half.traverse((object) => {
    if (object.geometry === severed.net.geometry) halvesHaveNet = true;
  }));
  check("sever halves do not carry the net", !severed.group.visible && !halvesHaveNet);
  severed.speed = 1.42;
  state.modelZombies.forEach((entry, index) => { entry.group.visible = index !== 1 && index < 4; });
  state.zombieSpawnTimer = 0.001;
  await waitFor(() => severed.group.visible, "respawn");
  state.zombieSpawnTimer = 999;
  check("respawn hides the net", severed.net.userData.phase === "hidden" && !severed.net.visible && !severed.turningAfterNet);

  hideZombies();
  const renetted = placeZombie(0, 5, 12);
  netZombie(renetted);
  await frame();
  const rings = JSON.stringify(renetted.net.userData.rings);
  await gameWait(1);
  netZombie(renetted);
  check("a second net wraps again on the same pose", renetted.net.userData.phase === "wrapping" && JSON.stringify(renetted.net.userData.rings) === rings);
  await pause();
  theme("forest");
  check("theme reset hides every net", state.modelZombies.every((entry) => entry.net.userData.phase === "hidden" && !entry.net.visible));
});
