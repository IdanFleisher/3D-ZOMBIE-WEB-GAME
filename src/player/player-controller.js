import * as THREE from "three";
import {
  PLAYER_RADIUS,
  PLAYER_SPEED,
  TURN_SENSITIVITY,
} from "../core/constants.js";

const MOVEMENT_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);
const CAMERA_RADIUS = 0.3;
const CAMERA_BOOM_STEPS = 12;
const CAMERA_FOLLOW_RATE = 0.35;
const CAMERA_CEILING_GAP = 0.3;

export function createPlayerController({
  state,
  scene,
  camera,
  canvas,
  textureLoader,
  isForestBlocked,
  collidesWithMaze,
  isFunhouseBlocked,
  isCatacombsBlocked,
  getCeilingHeight = () => Infinity,
  resetPlasmaGun,
  resetCleaver,
  onCameraModeChanged,
}) {
  function createPlayerSprite() {
    const texture = textureLoader.load("./assets/player.png");
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    state.playerSprite = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 2.75),
      material,
    );
    state.playerSprite.visible = false;
    scene.add(state.playerSprite);
  }

  function updatePlayer(dt) {
    if (state.isInspecting || state.inspectionProgress > 0.001) return;

    const forward = getYawForward();
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const move = new THREE.Vector3();

    if (state.keys.has("KeyW")) move.add(forward);
    if (state.keys.has("KeyS")) move.sub(forward);
    if (state.keys.has("KeyD")) move.add(right);
    if (state.keys.has("KeyA")) move.sub(right);

    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(PLAYER_SPEED * dt);
      tryMove(move.x, move.z);
    }
  }

  function updatePlayerCamera(instant = false) {
    const forward = getYawForward();
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const viewDirection = getViewDirectionFromState();

    if (state.playerSprite) {
      state.playerSprite.position.copy(state.player).setY(1.25);
      state.playerSprite.visible = state.cameraMode === "third" && state.running;
      state.playerSprite.rotation.set(0, state.yaw + Math.PI, 0);
    }

    if (state.cameraMode === "third") {
      const cameraPosition = getClearCameraPosition(
        state.player.clone()
          .add(forward.clone().multiplyScalar(-2.5))
          .add(right.multiplyScalar(0.85))
          // Stay under a low ceiling (the Catacombs).
          .setY(Math.min(state.player.y + 1.5, getCeilingHeight() - CAMERA_CEILING_GAP)),
      );
      if (instant) {
        camera.position.copy(cameraPosition);
      } else {
        followCameraTarget(cameraPosition);
      }
      camera.lookAt(camera.position.clone().add(viewDirection.multiplyScalar(12)));
      return;
    }

    camera.position.copy(state.player);
    camera.rotation.y = state.yaw;
    camera.rotation.x = state.pitch;
  }

  function toggleCameraMode() {
    resetWeaponInspection();
    state.cameraMode = state.cameraMode === "first" ? "third" : "first";
    updatePlayerCamera(true);
    onCameraModeChanged(state.cameraMode);
  }

  function resetWeaponInspection() {
    state.isInspecting = false;
    state.inspectionProgress = 0;
    state.inspectionSpin = 0;
    resetPlasmaGun();
    resetCleaver();
  }

  function handleKeyDown(event) {
    if (event.code === "KeyI" && !event.repeat) {
      if (
        state.running
        && ["plasma", "knife"].includes(state.currentWeapon)
        && state.cameraMode === "first"
      ) {
        state.isInspecting = !state.isInspecting;
        state.keys.clear();
      }
      return true;
    }

    if (
      MOVEMENT_KEYS.has(event.code)
      && (state.isInspecting || state.inspectionProgress > 0.001)
    ) {
      state.isInspecting = false;
      state.keys.delete(event.code);
      return true;
    }

    state.keys.add(event.code);
    return false;
  }

  function handleKeyUp(event) {
    state.keys.delete(event.code);
  }

  function handleMouseMove(event) {
    if (document.pointerLockElement !== canvas || !state.running) return;
    state.yaw -= event.movementX * TURN_SENSITIVITY;
    state.pitch = THREE.MathUtils.clamp(
      state.pitch - event.movementY * TURN_SENSITIVITY,
      -Math.PI / 2.6,
      Math.PI / 2.6,
    );
  }

  function clearMovementInput() {
    state.keys.clear();
  }

  function tryMove(dx, dz) {
    const nextX = state.player.x + dx;
    const nextZ = state.player.z + dz;
    if (!collides(nextX, state.player.z)) state.player.x = nextX;
    if (!collides(state.player.x, nextZ)) state.player.z = nextZ;
  }

  function collides(x, z, radius = PLAYER_RADIUS) {
    if (state.theme === "forest") {
      return isForestBlocked(x, z, radius);
    }
    if (state.theme === "funhouse") {
      return isFunhouseBlocked(x, z, radius);
    }
    if (state.theme === "catacombs") {
      return isCatacombsBlocked(x, z, radius);
    }
    return collidesWithMaze(x, z, radius);
  }

  function followCameraTarget(target) {
    const previous = camera.position.clone();
    for (let rate = CAMERA_FOLLOW_RATE; rate < 1; rate += 0.05) {
      camera.position.lerpVectors(previous, target, rate);
      if (!collides(camera.position.x, camera.position.z, CAMERA_RADIUS)) return;
    }
    camera.position.copy(target);
  }

  function getClearCameraPosition(desired) {
    const clear = state.player.clone().setY(desired.y);
    for (let step = 1; step <= CAMERA_BOOM_STEPS; step += 1) {
      const t = step / CAMERA_BOOM_STEPS;
      const x = THREE.MathUtils.lerp(state.player.x, desired.x, t);
      const z = THREE.MathUtils.lerp(state.player.z, desired.z, t);
      if (collides(x, z, CAMERA_RADIUS)) break;
      clear.x = x;
      clear.z = z;
    }
    return clear;
  }

  function getYawForward() {
    return new THREE.Vector3(
      -Math.sin(state.yaw),
      0,
      -Math.cos(state.yaw),
    ).normalize();
  }

  function getViewDirectionFromState() {
    const forward = getYawForward();
    const horizontalScale = Math.cos(state.pitch);
    return new THREE.Vector3(
      forward.x * horizontalScale,
      Math.sin(state.pitch),
      forward.z * horizontalScale,
    ).normalize();
  }

  return {
    createPlayerSprite,
    updatePlayer,
    updatePlayerCamera,
    toggleCameraMode,
    resetWeaponInspection,
    handleKeyDown,
    handleKeyUp,
    handleMouseMove,
    clearMovementInput,
  };
}
