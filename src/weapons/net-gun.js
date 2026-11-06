import * as THREE from "three";
import { NET_CAPACITY } from "../core/constants.js";

const FIRE_DURATION = 0.15;
const RELOAD_DURATION = 1.5;
const GUN_TRANSITIONS = {
  ready: ["firing", "reloading"],
  firing: ["reloading", "empty"],
  reloading: ["ready"],
  empty: ["reloading"],
};
const VIEW_POSITION = new THREE.Vector3(0.5, -0.4, -0.86);
const VIEW_ROTATION = new THREE.Euler(-0.08, -0.16, -0.04);

export function createNetGunSystem({
  state,
  environmentMap,
}) {
  let heldNetGun;
  let loadedNet;
  let gunTimer = 0;
  let refillOnReload = false;

  function createNetGun() {
    heldNetGun = new THREE.Group();
    heldNetGun.name = "held-net-gun";

    const steelMaterial = new THREE.MeshStandardMaterial({
      color: 0x8b989e,
      metalness: 0.6,
      roughness: 0.34,
      envMap: environmentMap,
    });
    const darkMaterial = new THREE.MeshStandardMaterial({
      color: 0x14181a,
      metalness: 0.35,
      roughness: 0.62,
    });
    const accentMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd84a,
      emissive: 0x8a6400,
      emissiveIntensity: 0.9,
      metalness: 0.3,
      roughness: 0.4,
    });

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.15, 0.78, 20, 1, true),
      steelMaterial,
    );
    barrel.rotation.x = -Math.PI / 2;
    barrel.position.z = -0.42;
    heldNetGun.add(barrel);

    const muzzleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.026, 10, 28),
      accentMaterial,
    );
    muzzleRing.position.z = -0.81;
    heldNetGun.add(muzzleRing);

    const breech = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.17, 0.3, 18),
      darkMaterial,
    );
    breech.rotation.x = Math.PI / 2;
    breech.position.z = 0.1;
    heldNetGun.add(breech);

    const canister = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.075, 0.34, 4, 12),
      steelMaterial,
    );
    canister.rotation.x = Math.PI / 2;
    canister.position.set(0, 0.21, -0.1);
    heldNetGun.add(canister);

    const canisterBand = new THREE.Mesh(
      new THREE.TorusGeometry(0.08, 0.012, 8, 20),
      accentMaterial,
    );
    canisterBand.position.set(0, 0.21, -0.1);
    heldNetGun.add(canisterBand);

    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.38, 0.16),
      darkMaterial,
    );
    grip.position.set(0.02, -0.3, 0.1);
    grip.rotation.x = -0.22;
    heldNetGun.add(grip);

    loadedNet = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.19, 1),
      new THREE.MeshBasicMaterial({ color: 0xffe9a0, wireframe: true }),
    );
    loadedNet.position.z = -0.95;
    heldNetGun.add(loadedNet);

    heldNetGun.position.copy(VIEW_POSITION);
    heldNetGun.rotation.copy(VIEW_ROTATION);
    heldNetGun.visible = false;
    return heldNetGun;
  }

  function setGunState(nextState) {
    if (!GUN_TRANSITIONS[state.netGunState].includes(nextState)) return false;
    state.netGunState = nextState;
    if (nextState === "firing") gunTimer = FIRE_DURATION;
    if (nextState === "reloading") gunTimer = RELOAD_DURATION;
    return true;
  }

  function fireNet() {
    if (
      !heldNetGun
      || state.netGunState !== "ready"
      || state.netAmmo <= 0
    ) {
      return false;
    }

    state.netAmmo -= 1;
    return setGunState("firing");
  }

  function reloadNetGun() {
    if (
      state.netAmmo >= NET_CAPACITY
      || !["ready", "empty"].includes(state.netGunState)
    ) {
      return;
    }
    refillOnReload = setGunState("reloading");
  }

  function updateNetGun(dt) {
    if (!heldNetGun) return;
    heldNetGun.visible = (
      state.running
      && state.currentWeapon === "net"
      && state.cameraMode === "first"
    );

    gunTimer = Math.max(0, gunTimer - dt);
    if (state.netGunState === "firing" && gunTimer === 0) {
      setGunState(state.netAmmo > 0 ? "reloading" : "empty");
    } else if (state.netGunState === "reloading" && gunTimer === 0) {
      if (refillOnReload) state.netAmmo = NET_CAPACITY;
      refillOnReload = false;
      setGunState("ready");
    } else if (state.netGunState === "empty" && state.netAmmo > 0) {
      setGunState("reloading");
    }

    updateViewmodel();
  }

  function updateViewmodel() {
    const firing = state.netGunState === "firing"
      ? Math.sin((gunTimer / FIRE_DURATION) * Math.PI)
      : 0;
    const reloading = state.netGunState === "reloading"
      ? Math.sin((gunTimer / RELOAD_DURATION) * Math.PI)
      : 0;

    loadedNet.visible = state.netGunState === "ready";
    heldNetGun.position.copy(VIEW_POSITION);
    heldNetGun.position.z += firing * 0.1;
    heldNetGun.position.y -= reloading * 0.16;
    heldNetGun.rotation.copy(VIEW_ROTATION);
    heldNetGun.rotation.x += firing * 0.05 - reloading * 0.34;
  }

  function resetNetGun() {
    state.netAmmo = NET_CAPACITY;
    state.netGunState = "ready";
    gunTimer = 0;
    refillOnReload = false;
    if (heldNetGun) heldNetGun.visible = false;
  }

  return {
    createNetGun,
    fireNet,
    reloadNetGun,
    updateNetGun,
    resetNetGun,
  };
}
