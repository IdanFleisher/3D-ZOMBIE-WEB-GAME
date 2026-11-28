import * as THREE from "three";
import {
  NET_CAPACITY,
  FOREST_BACKGROUND_COLOR,
  FOREST_FOG_COLOR,
} from "../core/constants.js";

export function createBloodMoonSystem({
  state,
  scene,
  floorMaterial,
  forestObjects,
  interactionPrompt,
  cows,
  worms,
  isForestBlocked,
  showObjectiveMessage,
  spawnReinforcementZombie,
  onAltarActivated,
  onBloodMoonChanged,
}) {
  function buildAltars() {
    const positions = getAltarPositions();
    const rewards = ["health", "ammo", "binding"];

    positions.forEach((position, index) => {
      const group = new THREE.Group();
      group.position.copy(position);

      const stoneMaterial = new THREE.MeshStandardMaterial({
        color: 0x241b22,
        roughness: 0.88,
        metalness: 0.08,
      });
      const runeMaterial = new THREE.MeshBasicMaterial({
        color: 0xff243d,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
      });
      const bowlMaterial = new THREE.MeshStandardMaterial({
        color: 0x13090c,
        roughness: 0.5,
        metalness: 0.46,
        emissive: 0x31020a,
        emissiveIntensity: 0.65,
      });

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 1.1, 0.32, 7),
        stoneMaterial,
      );
      base.position.y = 0.16;
      group.add(base);

      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.72, 0.72, 6),
        stoneMaterial.clone(),
      );
      pedestal.position.y = 0.66;
      group.add(pedestal);

      const bowl = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.12, 8, 24),
        bowlMaterial,
      );
      bowl.rotation.x = Math.PI / 2;
      bowl.position.y = 1.08;
      group.add(bowl);

      const rune = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.49, 6),
        runeMaterial,
      );
      rune.rotation.x = -Math.PI / 2;
      rune.position.y = 0.34;
      group.add(rune);

      const flame = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        runeMaterial.clone(),
      );
      flame.position.y = 1.28;
      flame.scale.set(0.72, 1.5, 0.72);
      group.add(flame);

      const light = new THREE.PointLight(0xff1838, 1.5, 7);
      light.position.y = 1.35;
      group.add(light);

      group.visible = false;
      scene.add(group);
      forestObjects.push(group);
      state.altars.push({
        group,
        bowl,
        rune,
        flame,
        light,
        used: false,
        phase: index * 2.1,
        rewardType: rewards[index % rewards.length],
        interactionRadius: 2.35,
      });
    });
  }

  function updateBloodMoonFeature(dt, time) {
    updateAltars(dt, time);
    updateBloodMoon(dt);
  }

  function updateAltars(dt, time) {
    const forestActive = state.running && state.theme === "forest";
    state.nearbyAltar = null;

    state.altars.forEach((altar) => {
      altar.group.visible = forestActive;
      if (!forestActive) return;

      const pulse = 0.72 + Math.sin(time * 3.2 + altar.phase) * 0.28;
      altar.rune.rotation.z += dt * (altar.used ? 0.18 : 0.7);
      altar.flame.rotation.y += dt * 1.8;
      altar.flame.position.y = 1.28 + Math.sin(time * 4 + altar.phase) * 0.06;
      const moonBoost = state.bloodMoon.intensity * 1.8;
      altar.light.intensity = altar.used
        ? 0.28 + moonBoost
        : 1.15 + pulse * 0.75 + moonBoost;
      altar.rune.material.opacity = altar.used
        ? 0.16 + moonBoost * 0.12
        : 0.5 + pulse * 0.28;
      altar.flame.material.opacity = altar.used
        ? 0.12 + moonBoost * 0.12
        : 0.56 + pulse * 0.3;

      if (
        altar.used
        || state.bloodMoon.active
        || state.bloodMoon.intensity > 0.08
      ) {
        return;
      }
      const distance = altar.group.position.distanceTo(state.player);
      if (
        distance <= altar.interactionRadius
        && (!state.nearbyAltar || distance < state.nearbyAltar.distance)
      ) {
        state.nearbyAltar = { altar, distance };
      }
    });

    if (!forestActive) return;
    if (state.nearbyAltar) {
      interactionPrompt.textContent = (
        `E - Accept ${getAltarRewardLabel(state.nearbyAltar.altar.rewardType)}`
      );
      interactionPrompt.classList.add("visible");
    } else {
      interactionPrompt.classList.remove("visible");
    }
  }

  function activateNearbyAltar() {
    if (!state.running || state.theme !== "forest" || state.bloodMoon.active) return;
    const altar = state.nearbyAltar?.altar;
    if (!altar || altar.used) return;

    altar.used = true;
    applyAltarReward(altar.rewardType);
    onAltarActivated();
    startBloodMoon();
    hideInteractionPrompt();
  }

  function resetBloodMoonFeature() {
    endBloodMoon(true);
    resetAltars();
  }

  function resetAltars() {
    hideInteractionPrompt();
    state.altars.forEach((altar, index) => {
      altar.used = false;
      altar.rewardType = ["health", "ammo", "binding"][index % 3];
      altar.group.visible = false;
    });
  }

  function endBloodMoon(forceVisualReset = false) {
    const moon = state.bloodMoon;
    const wasActive = moon.active;
    moon.active = false;
    moon.remaining = 0;
    moon.freezeRemaining = 0;
    moon.zombieSpeedMultiplier = 1;
    moon.zombieDamageMultiplier = 1;
    moon.spawnMultiplier = 1;
    moon.crowCooldownMultiplier = 1;
    if (forceVisualReset) moon.intensity = 0;
    if (wasActive || forceVisualReset) onBloodMoonChanged(false);

    if (forceVisualReset && state.theme === "forest") {
      scene.background.copy(FOREST_BACKGROUND_COLOR);
      scene.fog.color.copy(FOREST_FOG_COLOR);
      scene.fog.density = 0.026;
      floorMaterial.color.setHex(0x1b3b20);
    }
    if (!forceVisualReset && wasActive && state.running) {
      showObjectiveMessage("The Blood Moon Fades");
    }
  }

  function getAltarPositions() {
    const regions = [
      { minX: 5, maxX: 19, minZ: 7, maxZ: 43 },
      { minX: 22, maxX: 39, minZ: 5, maxZ: 45 },
      { minX: 42, maxX: 56, minZ: 7, maxZ: 43 },
    ];
    const selected = [];

    regions.forEach((region, regionIndex) => {
      let best = null;
      let bestScore = -Infinity;
      for (let x = region.minX; x <= region.maxX; x += 2.5) {
        for (let z = region.minZ + regionIndex; z <= region.maxZ; z += 2.5) {
          const position = new THREE.Vector3(x, 0, z);
          if (!isAltarPositionSafe(position, selected)) continue;
          const score = Math.min(
            position.distanceTo(state.playerStart.clone().setY(0)),
            position.distanceTo(state.exit.clone().setY(0)),
            ...selected.map((chosen) => position.distanceTo(chosen)),
          );
          if (score > bestScore) {
            best = position;
            bestScore = score;
          }
        }
      }
      if (best) selected.push(best);
    });

    return selected;
  }

  function isAltarPositionSafe(position, selected) {
    if (isForestBlocked(position.x, position.z, 1.65)) return false;
    if (position.distanceTo(state.playerStart.clone().setY(0)) < 7) return false;
    if (position.distanceTo(state.exit.clone().setY(0)) < 7) return false;
    if (selected.some((chosen) => position.distanceTo(chosen) < 12)) return false;
    if (cows.some((cow) => position.distanceTo(cow.home.clone().setY(0)) < 4)) {
      return false;
    }
    if (worms.some((worm) => position.distanceTo(worm.home.clone().setY(0)) < 4)) {
      return false;
    }
    return true;
  }

  function applyAltarReward(rewardType) {
    if (rewardType === "health") {
      state.health = Math.min(100, state.health + 45);
      showObjectiveMessage("Health restored - Blood Moon Rising");
      return;
    }
    if (rewardType === "ammo") {
      state.ammo = 8;
      state.rpgAmmo = 3;
      state.rpgLoaded = true;
      state.rpgReloadTimer = 0;
      state.netAmmo = NET_CAPACITY;
      showObjectiveMessage("Ammunition restored - Blood Moon Rising");
      return;
    }

    state.bloodMoon.freezeRemaining = 4.5;
    showObjectiveMessage("The dead are frozen - Blood Moon Rising");
  }

  function getAltarRewardLabel(rewardType) {
    if (rewardType === "health") return "Vital Offering";
    if (rewardType === "ammo") return "Hunter's Offering";
    return "Binding Offering";
  }

  function startBloodMoon() {
    const moon = state.bloodMoon;
    moon.active = true;
    moon.remaining = moon.duration;
    moon.zombieSpeedMultiplier = 1.42;
    moon.zombieDamageMultiplier = 1.3;
    moon.spawnMultiplier = 2.35;
    moon.crowCooldownMultiplier = 2.1;
    state.zombieSpawnTimer = Math.min(state.zombieSpawnTimer, 2.5);
    onBloodMoonChanged(true);
    spawnReinforcementZombie();
  }

  function updateBloodMoon(dt) {
    const moon = state.bloodMoon;
    if (state.theme !== "forest") {
      if (moon.active || moon.intensity > 0) endBloodMoon(true);
      return;
    }

    moon.freezeRemaining = Math.max(0, moon.freezeRemaining - dt);
    if (moon.active) {
      moon.remaining = Math.max(0, moon.remaining - dt);
      moon.intensity = THREE.MathUtils.lerp(
        moon.intensity,
        1,
        1 - Math.exp(-dt * 2.8),
      );
      if (moon.remaining <= 0) endBloodMoon(false);
    } else {
      moon.intensity = THREE.MathUtils.lerp(
        moon.intensity,
        0,
        1 - Math.exp(-dt * 2.1),
      );
      if (moon.intensity < 0.002) moon.intensity = 0;
    }
  }

  function hideInteractionPrompt() {
    state.nearbyAltar = null;
    interactionPrompt.classList.remove("visible");
  }

  return {
    buildAltars,
    updateBloodMoonFeature,
    activateNearbyAltar,
    resetBloodMoonFeature,
    endBloodMoon,
    hideInteractionPrompt,
  };
}
