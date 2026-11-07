// Knife-severed halves keep the live walking pose and face the same way as the
// zombie, from every direction, including reused pooled halves.
import * as THREE from "three";
import {
  aim, check, fire, frame, frames, pick, round, run, shot, startGame, state, until,
} from "/__lib/harness.js";

function boneLocal(root, suffix, frameObject) {
  let bone = null;
  root.traverse((object) => { if (object.isBone && object.name.endsWith(suffix)) bone = object; });
  frameObject.updateWorldMatrix(true, true);
  return frameObject.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
}

function forward(object) {
  object.updateWorldMatrix(true, false);
  const direction = new THREE.Vector3(0, 0, 1).transformDirection(object.matrixWorld);
  direction.y = 0;
  return direction.normalize();
}

async function cut(index, angle) {
  state.zombieSpawnTimer = 999;
  state.modelZombies.forEach((zombie) => { zombie.group.visible = false; zombie.speed = 0; });
  const zombie = state.modelZombies[index];
  const { upper, lower } = zombie.severPair;
  await until(() => !upper.visible && !lower.visible, 120000);
  zombie.group.position.set(5, 0, 13);
  zombie.cell = { x: 1, z: 3 };
  zombie.group.visible = true;
  state.player.set(5 + Math.sin(angle) * 1.9, 1.45, 13 + Math.cos(angle) * 1.9);
  aim(5, 1.45, 13);
  await frames(6);
  const liveHand = boneLocal(zombie.model, "LeftHand", zombie.group);
  const liveFoot = boneLocal(zombie.model, "LeftFoot", zombie.group);
  const liveForward = forward(zombie.group);
  state.lastShot = 0;
  fire();
  const label = `angle ${angle.toFixed(1)}`;
  check(`${label}: knife kills`, !zombie.group.visible);
  const poseError = Math.max(
    boneLocal(upper.userData.model, "LeftHand", upper).distanceTo(liveHand),
    boneLocal(lower.userData.model, "LeftFoot", lower).distanceTo(liveFoot),
  );
  check(`${label}: halves keep the live pose`, poseError < 0.01, round(poseError));
  check(
    `${label}: halves face the zombie's way`,
    forward(upper).dot(liveForward) > 0.99 && forward(lower).dot(liveForward) > 0.99,
  );
}

run(async () => {
  await startGame();
  pick("knife");
  await frame();
  const angles = [Math.PI, 2.2, 1.2, 0, -1.2, -2.2];
  for (let index = 0; index < angles.length; index += 1) {
    await cut(index % 2, angles[index]);
    if (index === 0) {
      await frame();
      shot("cut");
    }
  }
});
