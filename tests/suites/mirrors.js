// Mirror walls sit on real walls, and the cube capture only runs during play
// plus one forced refresh after a reset or theme change.
import {
  MAZE, check, frames, game, pause, resume, run, shot, sleep, startGame, state, theme,
} from "/__lib/harness.js";

const cubeCamera = game.scene.children.find((object) => object.type === "CubeCamera");
let captures = 0;
const update = cubeCamera.update.bind(cubeCamera);
cubeCamera.update = (...args) => {
  captures += 1;
  return update(...args);
};
async function countDuring(ms) {
  const before = captures;
  await sleep(ms);
  return captures - before;
}

run(async () => {
  const mirrors = [];
  game.scene.traverse((object) => {
    if (object.isMesh && object.userData.isMirrorWall) mirrors.push(object);
  });
  check("9 mirror walls", mirrors.length === 9, mirrors.length);
  check(
    "every mirror is on a wall cell",
    mirrors.every((mirror) => MAZE[Math.round(mirror.position.z / 5)][Math.round(mirror.position.x / 5)] === "#"),
  );

  check("no captures on the menu", await countDuring(2500) === 0);
  await startGame();
  // Count over game frames, not wall time: under parallel load a few seconds
  // can pass without a rendered frame.
  const beforePlay = captures;
  await frames(5);
  check("captures during play", captures - beforePlay >= 5, captures - beforePlay);
  await pause();
  check("no captures while paused", await countDuring(2500) === 0);
  theme("forest");
  check("no captures in the forest", await countDuring(1500) === 0);
  const beforeSwitch = captures;
  theme("mirror");
  // Paused, so game time stands still: count rendered frames instead. The
  // first frame after a theme switch recompiles shaders and can take seconds.
  const renders = game.renderer.info.render.frame;
  while (game.renderer.info.render.frame < renders + 20) await sleep(50);
  check("one forced capture after switching back", captures - beforeSwitch === 1, captures - beforeSwitch);
  await resume();
  state.player.set(5, 1.45, 22);
  state.yaw = Math.PI;
  await sleep(1500);
  shot("mirror-1-6");
});
