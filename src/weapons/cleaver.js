import * as THREE from "three";
import {
  INSPECTION_SPIN_AXIS,
  KNIFE_INSPECT_POSITION,
  KNIFE_INSPECT_QUATERNION,
  KNIFE_VIEW_POSITION,
  KNIFE_VIEW_QUATERNION,
  KNIFE_VIEW_ROTATION,
  WEAPON_CONFIG,
} from "../core/constants.js";

export function createCleaverSystem({
  state,
  scene,
  camera,
  environmentMap,
  getMuzzlePosition,
}) {
  let cleaver = null;

  function createCleaver() {
    const group = new THREE.Group();
    const bladeMaterial = new THREE.MeshStandardMaterial({
      color: 0xaeb8ba,
      metalness: 1,
      roughness: 0.2,
      envMap: environmentMap,
      envMapIntensity: 1.15,
    });
    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: 0xf1f7f7,
      metalness: 1,
      roughness: 0.075,
      emissive: 0x9bc7c9,
      emissiveIntensity: 0.62,
      envMap: environmentMap,
      envMapIntensity: 1.45,
    });
    const edgeGlowMaterial = new THREE.MeshBasicMaterial({
      color: 0xd8ffff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bloodMaterial = new THREE.MeshStandardMaterial({
      color: 0x940812,
      emissive: 0x260003,
      emissiveIntensity: 0.42,
      metalness: 0.1,
      roughness: 0.05,
      transparent: true,
      opacity: 0.97,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const handleMaterial = new THREE.MeshStandardMaterial({
      color: 0x4a2318,
      metalness: 0,
      roughness: 0.7,
    });
    const bolsterMaterial = new THREE.MeshStandardMaterial({
      color: 0x6d7677,
      metalness: 0.92,
      roughness: 0.24,
    });
    const holeMaterial = new THREE.MeshStandardMaterial({
      color: 0x090b0b,
      metalness: 0.08,
      roughness: 0.95,
    });
    const wearMaterial = new THREE.MeshBasicMaterial({
      color: 0x253033,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.82, -0.34);
    bladeShape.lineTo(-0.86, -0.25);
    bladeShape.lineTo(-0.84, 0.27);
    bladeShape.quadraticCurveTo(-0.8, 0.38, -0.68, 0.4);
    bladeShape.lineTo(0.2, 0.4);
    bladeShape.lineTo(0.39, 0.25);
    bladeShape.lineTo(0.37, -0.25);
    bladeShape.quadraticCurveTo(0.31, -0.34, 0.18, -0.35);
    bladeShape.closePath();

    const hangingHole = new THREE.Path();
    hangingHole.absarc(-0.67, 0.24, 0.065, 0, Math.PI * 2, true);
    bladeShape.holes.push(hangingHole);

    const bladeGeometry = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.022,
      bevelThickness: 0.018,
      curveSegments: 16,
    });
    bladeGeometry.translate(0, 0, -0.05);
    const blade = new THREE.Mesh(bladeGeometry, bladeMaterial);
    blade.castShadow = true;
    group.add(blade);

    const spine = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.035, 0.112),
      bolsterMaterial,
    );
    spine.position.set(-0.2, 0.34, 0);
    spine.rotation.z = -0.01;
    group.add(spine);

    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(1.12, 0.04, 0.115),
      edgeMaterial,
    );
    edge.position.set(-0.23, -0.32, 0);
    edge.rotation.z = -0.008;
    group.add(edge);

    const edgeGlow = new THREE.Mesh(
      new THREE.BoxGeometry(1.13, 0.014, 0.124),
      edgeGlowMaterial,
    );
    edgeGlow.position.set(-0.23, -0.345, 0.004);
    edgeGlow.rotation.z = -0.008;
    group.add(edgeGlow);

    const bladeGlint = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.018),
      edgeGlowMaterial.clone(),
    );
    bladeGlint.position.set(-0.27, -0.285, 0.064);
    bladeGlint.rotation.z = -0.01;
    bladeGlint.material.opacity = 0.2;
    group.add(bladeGlint);

    const holeInterior = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.064, 0.13, 20),
      holeMaterial,
    );
    holeInterior.rotation.x = Math.PI / 2;
    holeInterior.position.set(-0.67, 0.24, 0);
    group.add(holeInterior);

    const bolster = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.28, 0.16),
      bolsterMaterial,
    );
    bolster.position.set(0.42, 0.14, 0);
    group.add(bolster);

    const handle = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.14, 0.7, 6, 14),
      handleMaterial,
    );
    handle.scale.set(0.72, 1, 0.58);
    handle.position.set(0.82, 0.14, 0);
    handle.rotation.z = -Math.PI / 2;
    handle.castShadow = true;
    group.add(handle);

    const handleInset = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 0.63, 5, 12),
      new THREE.MeshStandardMaterial({
        color: 0x25100c,
        metalness: 0,
        roughness: 0.86,
      }),
    );
    handleInset.scale.set(0.64, 1, 0.64);
    handleInset.position.set(0.82, 0.14, 0.065);
    handleInset.rotation.z = -Math.PI / 2;
    group.add(handleInset);

    const endCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 14, 10),
      bolsterMaterial,
    );
    endCap.scale.set(0.82, 0.6, 0.72);
    endCap.position.set(1.25, 0.14, 0);
    group.add(endCap);

    [[0.61, 0.14], [0.82, 0.14], [1.03, 0.14]].forEach(([x, y]) => {
      const rivet = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.17, 14),
        bolsterMaterial,
      );
      rivet.rotation.x = Math.PI / 2;
      rivet.position.set(x, y, 0);
      group.add(rivet);
    });

    const bloodStreakShape = new THREE.Shape();
    bloodStreakShape.moveTo(-0.76, -0.31);
    bloodStreakShape.bezierCurveTo(-0.53, -0.25, -0.37, -0.3, -0.18, -0.22);
    bloodStreakShape.bezierCurveTo(0.02, -0.14, 0.16, -0.23, 0.29, -0.27);
    bloodStreakShape.lineTo(0.27, -0.33);
    bloodStreakShape.bezierCurveTo(0.04, -0.3, -0.2, -0.29, -0.43, -0.34);
    bloodStreakShape.closePath();
    const bloodStreak = new THREE.Mesh(
      new THREE.ShapeGeometry(bloodStreakShape, 12),
      bloodMaterial,
    );
    bloodStreak.position.z = 0.072;
    group.add(bloodStreak);

    [
      [-0.67, 0.04, 0.075, 0.72, -0.18],
      [-0.54, -0.08, 0.043, 1.45, 0.2],
      [-0.42, 0.14, 0.058, 0.68, -0.4],
      [-0.27, 0.02, 0.036, 1.25, 0.12],
      [-0.08, 0.18, 0.052, 0.76, 0.34],
      [0.12, -0.08, 0.062, 0.62, -0.22],
      [0.24, 0.1, 0.032, 1.5, 0.16],
    ].forEach(([x, y, size, stretch, rotation]) => {
      const stain = new THREE.Mesh(
        new THREE.CircleGeometry(size, 14),
        bloodMaterial,
      );
      stain.position.set(x, y, 0.074);
      stain.scale.x = 0.72 + stretch * 0.18;
      stain.scale.y = stretch;
      stain.rotation.z = rotation;
      group.add(stain);
    });

    [
      [-0.58, 0.08, 0.018, 0.18, -0.08],
      [-0.35, 0.16, 0.014, 0.14, 0.04],
      [-0.04, 0.09, 0.012, 0.12, -0.03],
    ].forEach(([x, y, width, length, tilt]) => {
      const drip = new THREE.Mesh(
        new THREE.CapsuleGeometry(width, length, 4, 8),
        bloodMaterial,
      );
      drip.scale.z = 0.08;
      drip.position.set(x, y - length * 0.5, 0.076);
      drip.rotation.z = tilt;
      group.add(drip);
    });

    [
      [-0.58, 0.17, 0.24],
      [-0.31, 0.23, 0.19],
      [-0.02, 0.03, 0.3],
    ].forEach(([x, y, width], index) => {
      const scratch = new THREE.Mesh(
        new THREE.PlaneGeometry(width, 0.012),
        wearMaterial,
      );
      scratch.position.set(x, y, 0.066);
      scratch.rotation.z = -0.12 + index * 0.08;
      group.add(scratch);
    });

    group.scale.setScalar(0.58);
    group.position.copy(KNIFE_VIEW_POSITION);
    group.rotation.copy(KNIFE_VIEW_ROTATION);
    group.visible = false;
    group.userData.edgeMaterial = edgeMaterial;
    group.userData.edgeGlowMaterial = edgeGlowMaterial;
    group.userData.bladeGlintMaterial = bladeGlint.material;
    group.userData.swingTime = 0;
    cleaver = group;
    return group;
  }

  function updateCleaver(dt, elapsedTime) {
    if (!cleaver) return;
    cleaver.visible = state.running
      && state.currentWeapon === "knife"
      && state.cameraMode === "first";
    if (!cleaver.visible) return;

    cleaver.userData.swingTime = Math.max(
      0,
      (cleaver.userData.swingTime ?? 0) - dt,
    );
    const swing = cleaver.userData.swingTime > 0
      ? Math.sin((cleaver.userData.swingTime / 0.16) * Math.PI)
      : 0;
    const shimmer = 0.5 + Math.sin(elapsedTime * 5.2) * 0.5;
    cleaver.userData.edgeMaterial.emissiveIntensity = 0.62
      + shimmer * 0.3
      + swing * 0.85;
    cleaver.userData.edgeGlowMaterial.opacity = 0.34
      + shimmer * 0.22
      + swing * 0.32;
    cleaver.userData.bladeGlintMaterial.opacity = 0.12
      + shimmer * 0.2
      + swing * 0.22;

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
      state.inspectionSpin = (state.inspectionSpin + dt * 0.36) % (Math.PI * 2);
    }

    const spinQuaternion = new THREE.Quaternion().setFromAxisAngle(
      INSPECTION_SPIN_AXIS,
      state.inspectionSpin,
    );
    const inspectionQuaternion = spinQuaternion.multiply(
      KNIFE_INSPECT_QUATERNION,
    );
    const weaponQuaternion = new THREE.Quaternion().slerpQuaternions(
      KNIFE_VIEW_QUATERNION,
      inspectionQuaternion,
      state.inspectionProgress,
    );

    cleaver.position.lerpVectors(
      KNIFE_VIEW_POSITION,
      KNIFE_INSPECT_POSITION,
      state.inspectionProgress,
    );
    cleaver.quaternion.copy(weaponQuaternion);
    if (!state.isInspecting && state.inspectionProgress === 0) {
      state.inspectionSpin = 0;
      cleaver.position.set(
        KNIFE_VIEW_POSITION.x - swing * 0.18,
        KNIFE_VIEW_POSITION.y + swing * 0.1,
        KNIFE_VIEW_POSITION.z - swing * 0.08,
      );
      cleaver.rotation.set(
        KNIFE_VIEW_ROTATION.x - swing * 0.18,
        KNIFE_VIEW_ROTATION.y + swing * 0.12,
        KNIFE_VIEW_ROTATION.z - swing * 1.02,
      );
    }
  }

  function resetCleaver() {
    if (!cleaver) return;
    cleaver.position.copy(KNIFE_VIEW_POSITION);
    cleaver.quaternion.copy(KNIFE_VIEW_QUATERNION);
    cleaver.userData.swingTime = 0;
  }

  function triggerCleaverSwing() {
    if (cleaver) cleaver.userData.swingTime = 0.16;
  }

  function drawCleaverSlash(direction, distance, origin = null, rayOrigin = null) {
    const start = origin ?? getMuzzlePosition();
    const forward = direction.clone().normalize();
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const up = camera.up.clone().normalize();
    const reach = Math.min(distance, WEAPON_CONFIG.knife.range);
    const center = (rayOrigin ?? camera.position)
      .clone()
      .add(forward.clone().multiplyScalar(reach * 0.55));
    const points = [];

    for (let index = 0; index <= 10; index += 1) {
      const t = index / 10;
      const sweep = (t - 0.5) * 1.65;
      const lift = Math.sin(t * Math.PI) * 0.34;
      points.push(
        center.clone()
          .add(right.clone().multiplyScalar(sweep))
          .add(up.clone().multiplyScalar(lift - 0.18))
          .lerp(start, 0.08),
      );
    }

    const curve = new THREE.CatmullRomCurve3(points);
    const geometry = new THREE.TubeGeometry(curve, 18, 0.025, 8, false);
    const material = new THREE.MeshBasicMaterial({
      color: WEAPON_CONFIG.knife.color,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
    });
    const slash = new THREE.Mesh(geometry, material);
    scene.add(slash);
    window.setTimeout(() => {
      scene.remove(slash);
      geometry.dispose();
      material.dispose();
    }, 150);
  }

  return {
    createCleaver,
    updateCleaver,
    resetCleaver,
    triggerCleaverSwing,
    drawCleaverSlash,
  };
}
