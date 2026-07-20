import * as THREE from "three";
import {
  INSPECTION_SPIN_AXIS,
  PLASMA_GUN_INSPECT_POSITION,
  PLASMA_GUN_INSPECT_QUATERNION,
  PLASMA_GUN_VIEW_POSITION,
  PLASMA_GUN_VIEW_QUATERNION,
  PLASMA_GUN_VIEW_ROTATION,
} from "../core/constants.js";

export function createPlasmaSystem({
  state,
  environmentMap,
}) {
  let plasmaGun = null;

  function createPlasmaGun() {
    const group = new THREE.Group();
    const chromeMaterial = new THREE.MeshStandardMaterial({
      color: 0xdde8ec,
      metalness: 1,
      roughness: 0.05,
      envMap: environmentMap,
      envMapIntensity: 1.4,
    });
    const darkGripMaterial = new THREE.MeshStandardMaterial({
      color: 0x111111,
      metalness: 0.1,
      roughness: 0.8,
    });
    const cyanGlowMaterial = new THREE.MeshStandardMaterial({
      color: 0x00ffff,
      emissive: 0x00ffff,
      emissiveIntensity: 2,
      metalness: 0.45,
      roughness: 0.16,
    });

    const chassis = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 24, 14),
      chromeMaterial,
    );
    chassis.scale.set(1.05, 0.7, 1.5);
    chassis.position.set(0, 0, -0.08);
    chassis.castShadow = true;
    group.add(chassis);

    const rearCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.42, 0.28, 20),
      chromeMaterial,
    );
    rearCap.rotation.x = Math.PI / 2;
    rearCap.position.set(0, 0, 0.54);
    rearCap.scale.y = 0.82;
    group.add(rearCap);

    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.16, 0.72, 14),
      darkGripMaterial,
    );
    grip.position.set(0.05, -0.56, 0.2);
    grip.rotation.x = -0.28;
    grip.rotation.z = -0.08;
    grip.castShadow = true;
    group.add(grip);

    const gripPommel = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 8),
      darkGripMaterial,
    );
    gripPommel.scale.set(0.9, 0.62, 1.05);
    gripPommel.position.set(0.08, -0.91, 0.3);
    group.add(gripPommel);

    const barrel = new THREE.Mesh(
      new THREE.ConeGeometry(0.105, 1.65, 20),
      chromeMaterial,
    );
    barrel.rotation.x = -Math.PI / 2;
    barrel.position.set(0, 0, -1.03);
    barrel.castShadow = true;
    group.add(barrel);

    const muzzleTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 16, 10),
      cyanGlowMaterial,
    );
    muzzleTip.position.set(0, 0, -1.86);
    group.add(muzzleTip);

    const ringAssemblies = [];
    [
      { z: -0.64, radius: 0.34 },
      { z: -1.02, radius: 0.27 },
      { z: -1.37, radius: 0.2 },
    ].forEach(({ z, radius }, index) => {
      const ringAssembly = new THREE.Group();
      ringAssembly.position.z = z;

      const outerRing = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.032, 10, 32),
        chromeMaterial,
      );
      ringAssembly.add(outerRing);

      const innerGlow = new THREE.Mesh(
        new THREE.TorusGeometry(radius - 0.018, 0.015, 8, 32),
        cyanGlowMaterial,
      );
      innerGlow.position.z = -0.008;
      ringAssembly.add(innerGlow);

      ringAssembly.rotation.z = index * 0.42;
      ringAssemblies.push(ringAssembly);
      group.add(ringAssembly);
    });

    [-0.17, 0.17].forEach((x) => {
      const sight = new THREE.Mesh(
        new THREE.BoxGeometry(0.075, 0.22, 0.34),
        chromeMaterial,
      );
      sight.position.set(x, 0.39, 0.24);
      sight.rotation.x = -0.12;
      group.add(sight);

      const sightTip = new THREE.Mesh(
        new THREE.BoxGeometry(0.085, 0.055, 0.12),
        cyanGlowMaterial,
      );
      sightTip.position.set(x, 0.51, 0.14);
      group.add(sightTip);
    });

    group.scale.setScalar(0.58);
    group.position.copy(PLASMA_GUN_VIEW_POSITION);
    group.rotation.copy(PLASMA_GUN_VIEW_ROTATION);
    group.visible = false;
    group.userData.rings = ringAssemblies;
    group.userData.glowMaterial = cyanGlowMaterial;
    group.userData.muzzle = muzzleTip;
    group.userData.recoilTime = 0;
    plasmaGun = group;
    return group;
  }

  function updatePlasmaGun(dt) {
    if (!plasmaGun) return;
    plasmaGun.visible = state.running
      && state.currentWeapon === "plasma"
      && state.cameraMode === "first";
    if (!plasmaGun.visible) return;

    plasmaGun.userData.recoilTime = Math.max(
      0,
      plasmaGun.userData.recoilTime - dt,
    );
    const recoil = plasmaGun.userData.recoilTime > 0
      ? Math.sin((plasmaGun.userData.recoilTime / 0.1) * Math.PI)
      : 0;
    const charge = 0.5 + Math.sin(state.time * 4.5) * 0.5;

    plasmaGun.userData.rings.forEach((ring, index) => {
      ring.rotation.z += dt * (0.75 + index * 0.34);
      const pulse = 1 + Math.sin(state.time * 5.2 - index * 0.8) * 0.045;
      ring.scale.setScalar(pulse);
    });

    const inspectionTarget = state.isInspecting ? 1 : 0;
    const transitionAlpha = 1 - Math.exp(-state.inspectionTransitionSpeed * dt);
    state.inspectionProgress = THREE.MathUtils.lerp(
      state.inspectionProgress,
      inspectionTarget,
      transitionAlpha,
    );
    if (Math.abs(state.inspectionProgress - inspectionTarget) < 0.001) {
      state.inspectionProgress = inspectionTarget;
    }
    if (state.isInspecting && state.inspectionProgress > 0.92) {
      state.inspectionSpin = (state.inspectionSpin + dt * 0.42) % (Math.PI * 2);
    }

    const spinQuaternion = new THREE.Quaternion().setFromAxisAngle(
      INSPECTION_SPIN_AXIS,
      state.inspectionSpin,
    );
    const inspectionQuaternion = spinQuaternion.multiply(
      PLASMA_GUN_INSPECT_QUATERNION,
    );
    const weaponQuaternion = new THREE.Quaternion().slerpQuaternions(
      PLASMA_GUN_VIEW_QUATERNION,
      inspectionQuaternion,
      state.inspectionProgress,
    );

    plasmaGun.userData.glowMaterial.emissiveIntensity = 1.7
      + charge * 1.15
      + recoil * 1.2;
    plasmaGun.position.lerpVectors(
      PLASMA_GUN_VIEW_POSITION,
      PLASMA_GUN_INSPECT_POSITION,
      state.inspectionProgress,
    );
    plasmaGun.quaternion.copy(weaponQuaternion);
    if (state.inspectionProgress < 0.01) {
      plasmaGun.position.z += recoil * 0.08;
      plasmaGun.rotateX(recoil * 0.025);
    }
    if (!state.isInspecting && state.inspectionProgress === 0) {
      state.inspectionSpin = 0;
      plasmaGun.position.copy(PLASMA_GUN_VIEW_POSITION);
      plasmaGun.quaternion.copy(PLASMA_GUN_VIEW_QUATERNION);
    }
  }

  function resetPlasmaGun() {
    if (!plasmaGun) return;
    plasmaGun.position.copy(PLASMA_GUN_VIEW_POSITION);
    plasmaGun.quaternion.copy(PLASMA_GUN_VIEW_QUATERNION);
    plasmaGun.userData.recoilTime = 0;
  }

  function triggerPlasmaRecoil() {
    if (plasmaGun) plasmaGun.userData.recoilTime = 0.1;
  }

  function getPlasmaMuzzlePosition(target = new THREE.Vector3()) {
    if (!plasmaGun?.userData.muzzle) return null;
    return plasmaGun.userData.muzzle.getWorldPosition(target);
  }

  return {
    createPlasmaGun,
    updatePlasmaGun,
    resetPlasmaGun,
    triggerPlasmaRecoil,
    getPlasmaMuzzlePosition,
  };
}
