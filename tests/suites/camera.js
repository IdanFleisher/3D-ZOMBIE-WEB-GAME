// Third-person camera never ends up inside walls or trees, shots from corners
// work, and vertical look matches first person.
import {
  check, fire, frame, frames, game, hideZombies, pause, press, release, resume,
  round, run, shot, sleep, startGame, state, theme,
} from "/__lib/harness.js";

const { camera, updatePlayerCamera, collidesWithMaze, isForestBlocked } = game;
const NEAR = 0.12;

function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

// Walks the player randomly for many steps, turning constantly, and counts
// steps where the camera is blocked or behind a wall from the player.
function randomWalk(blocked, steps) {
  const random = seededRandom(12345);
  let x = 5;
  let z = 5;
  let heading = 0;
  let cameraBlocked = 0;
  let throughWall = 0;
  state.yaw = 0;
  state.pitch = 0;
  state.player.set(x, 1.45, z);
  updatePlayerCamera(true);
  for (let step = 0; step < steps; step += 1) {
    heading += (random() - 0.5) * 0.6;
    state.yaw += (random() - 0.5) * 0.25;
    const nextX = x + Math.sin(heading) * 0.12;
    const nextZ = z + Math.cos(heading) * 0.12;
    if (!blocked(nextX, z, 0.55)) x = nextX; else heading += 1.2;
    if (!blocked(x, nextZ, 0.55)) z = nextZ; else heading += 1.2;
    state.player.set(x, 1.45, z);
    updatePlayerCamera();
    if (blocked(camera.position.x, camera.position.z, NEAR)) cameraBlocked += 1;
    for (let t = 0.1; t < 1; t += 0.1) {
      if (blocked(x + (camera.position.x - x) * t, z + (camera.position.z - z) * t, 0.01)) {
        throughWall += 1;
        break;
      }
    }
  }
  return { cameraBlocked, throughWall };
}

run(async () => {
  await startGame();
  hideZombies();
  state.player.set(5, 1.45, 5);
  state.yaw = Math.PI;
  state.pitch = 0;
  await frames(2);
  press("KeyW");
  const startZ = state.player.z;
  await frames(4);
  check("first person: WASD moves", state.player.z > startZ);
  check("first person: camera on the player", camera.position.distanceTo(state.player) < 0.0001);
  release("KeyW");
  await frame();

  state.pitch = 0.3;
  await frames(2);
  const firstY = camera.getWorldDirection(camera.position.clone()).y;
  press("KeyV", "v");
  await frames(2);
  const thirdY = camera.getWorldDirection(camera.position.clone()).y;
  check("vertical look matches in both modes", Math.sign(firstY) === Math.sign(thirdY) && thirdY > 0, [round(firstY), round(thirdY)]);
  state.pitch = 0;

  const maze = randomWalk(collidesWithMaze, 20000);
  check("maze walk: camera never in a wall", maze.cameraBlocked === 0 && maze.throughWall === 0, maze);

  state.player.set(5, 1.45, 15);
  state.yaw = Math.PI;
  updatePlayerCamera(true);
  check("open corridor keeps the full boom", Math.hypot(camera.position.x - 5, camera.position.z - 15) > 2.6);

  state.player.set(3.2, 1.45, 3.2);
  state.yaw = Math.PI;
  updatePlayerCamera(true);
  await frames(3);
  check("corner: camera out of the wall", !collidesWithMaze(camera.position.x, camera.position.z, NEAR));
  await sleep(500);
  shot("corner");
  const zombie = state.modelZombies[0];
  zombie.group.position.set(camera.position.x, 0, 11);
  zombie.cell = { x: 1, z: 2 };
  zombie.group.visible = true;
  state.pitch = -Math.atan2(1.5, 11 - camera.position.z);
  await frames(3);
  state.ammo = 8;
  state.lastShot = 0;
  fire();
  check("corner: shot hits", !zombie.group.visible);
  state.pitch = 0;

  await pause();
  theme("forest");
  await resume();
  hideZombies();
  const forest = randomWalk(isForestBlocked, 20000);
  check("forest walk: camera never blocked", forest.cameraBlocked === 0 && forest.throughWall === 0, forest);
  state.player.set(1, 1.45, 1);
  state.yaw = Math.PI;
  updatePlayerCamera(true);
  check("forest edge: camera stays on the map", !isForestBlocked(camera.position.x, camera.position.z, NEAR));

  press("KeyV", "v");
  await frames(2);
  check("back to first person", state.cameraMode === "first" && camera.position.distanceTo(state.player) < 0.0001);
});
