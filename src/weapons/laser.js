import * as THREE from "three";
import { WEAPON_CONFIG } from "../core/constants.js";

export function createLaserSystem({
  state,
  scene,
  camera,
  getPlasmaMuzzlePosition,
}) {
  const aimDirection = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const down = new THREE.Vector3();
  const verticalAxis = new THREE.Vector3(0, 1, 0);

  function getAimDirection(target = new THREE.Vector3()) {
    camera.getWorldDirection(target);
    return target.normalize();
  }

  function getFiringOrigin() {
    if (state.cameraMode === "third") {
      forward.set(
        -Math.sin(state.yaw),
        0,
        -Math.cos(state.yaw),
      ).normalize();
      right.crossVectors(forward, camera.up).normalize();
      return state.player.clone()
        .add(forward.clone().multiplyScalar(0.55))
        .add(right.clone().multiplyScalar(0.32))
        .setY(state.player.y + 0.45);
    }
    return getWeaponMuzzlePosition();
  }

  function getWeaponMuzzlePosition() {
    if (state.currentWeapon === "plasma" && state.cameraMode === "first") {
      const plasmaPosition = getPlasmaMuzzlePosition(new THREE.Vector3());
      if (plasmaPosition) return plasmaPosition;
    }

    camera.getWorldDirection(forward);
    right.crossVectors(forward, camera.up).normalize();
    down.copy(camera.up).multiplyScalar(-1);
    return camera.position.clone()
      .add(forward.clone().multiplyScalar(0.45))
      .add(right.clone().multiplyScalar(0.32))
      .add(down.clone().multiplyScalar(0.22));
  }

  function drawLaserBeam(
    direction,
    distance,
    weapon = WEAPON_CONFIG.laser,
    origin = null,
    rayOrigin = null,
  ) {
    const start = origin ?? getWeaponMuzzlePosition();
    const end = (rayOrigin ?? camera.position)
      .clone()
      .add(aimDirection.copy(direction).multiplyScalar(distance));
    const midpoint = start.clone().lerp(end, 0.5);
    const length = start.distanceTo(end);
    const beamDirection = end.clone().sub(start).normalize();
    const geometry = new THREE.CylinderGeometry(
      weapon.beamRadius,
      weapon.beamRadius,
      length,
      10,
    );
    const material = new THREE.MeshBasicMaterial({
      color: weapon.color,
      transparent: true,
      opacity: weapon.opacity,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(geometry, material);
    beam.position.copy(midpoint);
    beam.quaternion.setFromUnitVectors(verticalAxis, beamDirection);
    scene.add(beam);
    window.setTimeout(() => {
      scene.remove(beam);
      geometry.dispose();
      material.dispose();
    }, 120);
  }

  return {
    getAimDirection,
    getFiringOrigin,
    getWeaponMuzzlePosition,
    drawLaserBeam,
  };
}
