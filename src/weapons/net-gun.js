import * as THREE from "three";
import { NET_CAPACITY, WEAPON_CONFIG } from "../core/constants.js";

const FIRE_DURATION = 0.15;
const RELOAD_DURATION = 1.5;
const NET_SPEED = 18;
const NET_POOL_SIZE = 3;
const NET_OPEN_DURATION = 0.22;
const NET_SPIN_SPEED = 5;
const WRAPPED_DURATION = 0.6;
const SPENT_DURATION = 0.4;
const FORWARD_AXIS = new THREE.Vector3(0, 0, -1);
const MUZZLE_POSITION = new THREE.Vector3(0, 0, -0.95);
const GUN_TRANSITIONS = {
  ready: ["firing", "reloading"],
  firing: ["reloading", "empty"],
  reloading: ["ready"],
  empty: ["reloading"],
};
const PROJECTILE_TRANSITIONS = {
  pooled: ["flying"],
  flying: ["wrapped", "spent"],
  wrapped: ["pooled"],
  spent: ["pooled"],
};
const VIEW_POSITION = new THREE.Vector3(0.5, -0.4, -0.86);
const VIEW_ROTATION = new THREE.Euler(-0.08, -0.16, -0.04);

export function createNetGunSystem({
  state,
  scene,
  camera,
  environmentMap,
  getFiringOrigin,
  findProjectileHit,
  netZombie,
}) {
  const netPool = [];
  const aimEnd = new THREE.Vector3();
  const nextPosition = new THREE.Vector3();
  const flightDirection = new THREE.Vector3();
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

  function buildNetPool() {
    if (netPool.length > 0) return;
    const webGeometry = new THREE.PlaneGeometry(1.5, 1.5, 6, 6);
    const weightGeometry = new THREE.SphereGeometry(0.055, 10, 8);

    for (let index = 0; index < NET_POOL_SIZE; index += 1) {
      const group = new THREE.Group();
      group.name = "net-projectile";
      const material = new THREE.MeshBasicMaterial({
        color: 0xffe9a0,
        wireframe: true,
        transparent: true,
        side: THREE.DoubleSide,
      });
      group.add(new THREE.Mesh(webGeometry, material));

      [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]].forEach(
        ([x, y]) => {
          const weight = new THREE.Mesh(weightGeometry, material);
          weight.position.set(x, y, 0);
          group.add(weight);
        },
      );

      group.visible = false;
      group.userData.status = "pooled";
      group.userData.material = material;
      group.userData.velocity = new THREE.Vector3();
      group.userData.sweepStart = new THREE.Vector3();
      scene.add(group);
      netPool.push(group);
    }
  }

  function setNetStatus(net, nextStatus) {
    if (!PROJECTILE_TRANSITIONS[net.userData.status].includes(nextStatus)) {
      return;
    }
    net.userData.status = nextStatus;
    if (nextStatus === "wrapped") net.userData.timer = WRAPPED_DURATION;
    if (nextStatus === "spent") net.userData.timer = SPENT_DURATION;
    if (nextStatus === "pooled") net.visible = false;
  }

  function launchNet(net, direction) {
    const { range } = WEAPON_CONFIG.net;
    const origin = getLaunchOrigin();

    aimEnd.copy(camera.position).addScaledVector(direction, range);
    const aimHit = findProjectileHit(camera.position, aimEnd);
    flightDirection.copy(aimHit?.point ?? aimEnd).sub(origin);
    if (flightDirection.dot(direction) <= 0) flightDirection.copy(direction);
    flightDirection.normalize();

    setNetStatus(net, "flying");
    net.position.copy(origin);
    net.quaternion.setFromUnitVectors(FORWARD_AXIS, flightDirection);
    net.scale.setScalar(0.2);
    net.visible = true;
    net.userData.age = 0;
    net.userData.traveled = 0;
    net.userData.target = null;
    net.userData.material.opacity = 1;
    net.userData.velocity.copy(flightDirection).multiplyScalar(NET_SPEED);
    net.userData.sweepStart.copy(state.player);
  }

  function getLaunchOrigin() {
    if (state.cameraMode !== "first") return getFiringOrigin();
    heldNetGun.updateWorldMatrix(true, false);
    return MUZZLE_POSITION.clone().applyMatrix4(heldNetGun.matrixWorld);
  }

  function updateNetProjectiles(dt) {
    netPool.forEach((net) => {
      if (net.userData.status === "flying") {
        updateFlyingNet(net, dt);
      } else if (net.userData.status === "wrapped") {
        updateWrappedNet(net, dt);
      } else if (net.userData.status === "spent") {
        updateSpentNet(net, dt);
      }
    });
  }

  function updateFlyingNet(net, dt) {
    const { sweepStart, velocity } = net.userData;
    nextPosition.copy(net.position).addScaledVector(velocity, dt);
    const hit = findProjectileHit(sweepStart, nextPosition);

    if (hit) {
      net.position.copy(hit.point);
      if (hit.type === "zombie") {
        net.userData.target = hit.owner;
        netZombie(hit.owner);
        setNetStatus(net, "wrapped");
      } else {
        setNetStatus(net, "spent");
      }
      return;
    }

    net.userData.age += dt;
    net.userData.traveled += NET_SPEED * dt;
    net.position.copy(nextPosition);
    sweepStart.copy(nextPosition);
    net.scale.setScalar(
      THREE.MathUtils.lerp(0.2, 1, Math.min(1, net.userData.age / NET_OPEN_DURATION)),
    );
    net.rotateZ(NET_SPIN_SPEED * dt);
    if (net.userData.traveled >= WEAPON_CONFIG.net.range) {
      setNetStatus(net, "spent");
    }
  }

  function updateWrappedNet(net, dt) {
    net.userData.timer -= dt;
    net.position.copy(net.userData.target.group.position).setY(1.4);
    net.userData.material.opacity = Math.max(0, net.userData.timer / WRAPPED_DURATION);
    if (net.userData.timer <= 0) setNetStatus(net, "pooled");
  }

  function updateSpentNet(net, dt) {
    net.userData.timer -= dt;
    net.userData.material.opacity = Math.max(0, net.userData.timer / SPENT_DURATION);
    if (net.userData.timer <= 0) setNetStatus(net, "pooled");
  }

  function setGunState(nextState) {
    if (!GUN_TRANSITIONS[state.netGunState].includes(nextState)) return false;
    state.netGunState = nextState;
    if (nextState === "firing") gunTimer = FIRE_DURATION;
    if (nextState === "reloading") gunTimer = RELOAD_DURATION;
    return true;
  }

  function fireNet(direction) {
    if (
      !heldNetGun
      || state.netGunState !== "ready"
      || state.netAmmo <= 0
    ) {
      return false;
    }

    const net = netPool.find((entry) => entry.userData.status === "pooled");
    if (!net) return false;

    launchNet(net, direction);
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
    netPool.forEach((net) => {
      net.userData.status = "pooled";
      net.userData.target = null;
      net.visible = false;
    });
  }

  return {
    createNetGun,
    buildNetPool,
    fireNet,
    reloadNetGun,
    updateNetGun,
    updateNetProjectiles,
    resetNetGun,
  };
}
