import * as THREE from "three";
import { zombieStarts } from "../core/constants.js";

const KEY_LOOKS = {
  mirror: { color: 0xb9ffef, emissive: 0x155d56, ring: 0xd4fff7, glow: 0x70ffcf, baseY: 1.15 },
  forest: { color: 0xd7a8ff, emissive: 0x5b1d83, ring: 0xe4c4ff, glow: 0xc66cff, baseY: 1.0 },
  funhouse: { color: 0xffd0ec, emissive: 0x8a1660, ring: 0xffe2f4, glow: 0xff6ec7, baseY: 1.15 },
  // halo: a faint glint that ignores fog, so shards show from far off in the dark.
  catacombs: { color: 0xcdf3ff, emissive: 0x2a6f8a, ring: 0xd8f6ff, glow: 0x7fd8ff, baseY: 1.1, halo: 0.5 },
};

let haloTexture = null;
function getHaloTexture() {
  if (haloTexture) return haloTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
  gradient.addColorStop(0.18, "rgba(255, 255, 255, 0.45)");
  gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  haloTexture = new THREE.CanvasTexture(canvas);
  haloTexture.colorSpace = THREE.SRGBColorSpace;
  return haloTexture;
}

export function createMirrorKeySystem({
  state,
  scene,
  exitMaterial,
  cows,
  worms,
  cellToWorld,
  worldToCell,
  findPath,
  isForestBlocked,
  findOpenForestSpot,
  getFunhouseKeyPositions,
  getCatacombsKeyPositions,
  showObjectiveMessage,
  endGame,
  onKeyCollected,
}) {
  function resetMirrorKeys() {
    state.keysCollected = 0;
    state.exitUnlocked = false;
    state.exitLockedCooldown = 0;
    spawnMirrorKeys();
    updateExitAppearance();
  }

  function spawnMirrorKeys() {
    clearMirrorKeys();
    const positions = {
      forest: getForestKeyPositions,
      funhouse: getFunhouseKeyPositions,
      catacombs: getCatacombsKeyPositions,
    }[state.theme]?.() ?? getMazeKeyPositions();
    const look = KEY_LOOKS[state.theme] ?? KEY_LOOKS.mirror;

    positions.slice(0, state.keysRequired).forEach((position, index) => {
      const group = new THREE.Group();
      const shardMaterial = new THREE.MeshPhysicalMaterial({
        color: look.color,
        emissive: look.emissive,
        emissiveIntensity: 1.2,
        metalness: 0.72,
        roughness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      });
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42, 0),
        shardMaterial,
      );
      shard.scale.set(0.62, 1.55, 0.36);
      shard.rotation.set(0.24, index * 0.9, -0.18);
      shard.castShadow = true;
      group.add(shard);

      const ringMaterial = new THREE.MeshBasicMaterial({
        color: look.ring,
        transparent: true,
        opacity: 0.64,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.62, 0.025, 8, 28),
        ringMaterial,
      );
      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      const glow = new THREE.PointLight(look.glow, 2.2, 7);
      group.add(glow);

      let halo = null;
      if (look.halo) {
        halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: getHaloTexture(),
          color: look.glow,
          opacity: look.halo,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }));
        halo.scale.setScalar(1.7);
        group.add(halo);
      }

      const { baseY } = look;
      group.position.set(position.x, baseY, position.z);
      group.visible = false;
      scene.add(group);
      state.mirrorKeys.push({
        group,
        shard,
        ring,
        glow,
        halo,
        baseY,
        phase: index * 2.1,
        collected: false,
        site: position.site,
      });
    });
  }

  function updateMirrorKeys(dt, time) {
    state.mirrorKeys.forEach((key) => {
      if (key.collected || !key.shard.visible) return;
      key.group.rotation.y += dt * 0.85;
      key.shard.rotation.z += dt * 0.48;
      key.ring.rotation.z -= dt * 0.7;
      key.group.position.y = key.baseY + Math.sin(time * 2.1 + key.phase) * 0.14;

      if (key.group.position.distanceTo(state.player) >= 1.45) return;
      key.collected = true;
      setMirrorKeyRenderState(key, false);
      state.keysCollected += 1;
      onKeyCollected(state.keysCollected, state.keysRequired);

      if (state.keysCollected >= state.keysRequired) {
        state.exitUnlocked = true;
        updateExitAppearance();
        showObjectiveMessage("Exit unlocked");
      } else {
        showObjectiveMessage(`Mirror shard ${state.keysCollected}/${state.keysRequired}`);
      }
    });

    if (state.exitBeacon) {
      const pulse = 0.82 + Math.sin(time * 3.2) * 0.18;
      state.exitBeacon.intensity = (state.exitUnlocked ? 4 : 1.25) * pulse;
    }
  }

  function updateExitInteraction(dt) {
    if (state.player.distanceTo(state.exit) < 1.8) {
      if (state.exitUnlocked) {
        endGame("Escaped", "You restored the shattered mirror keys and opened the exit.");
      } else if (state.exitLockedCooldown <= 0) {
        const remaining = state.keysRequired - state.keysCollected;
        showObjectiveMessage(
          `Exit sealed - ${remaining} shard${remaining === 1 ? "" : "s"} remain`,
        );
        state.exitLockedCooldown = 1.5;
      }
    }
    state.exitLockedCooldown = Math.max(0, state.exitLockedCooldown - dt);
  }

  function setMirrorKeyVisibility(visible) {
    state.mirrorKeys.forEach((key) => {
      key.group.visible = visible;
      setMirrorKeyRenderState(key, visible && !key.collected);
    });
  }

  function updateExitAppearance() {
    const unlocked = state.exitUnlocked;
    exitMaterial.color.setHex(unlocked ? 0x61ff9e : 0x7a1830);
    exitMaterial.emissive.setHex(unlocked ? 0x1fd66d : 0x36030d);
    exitMaterial.emissiveIntensity = unlocked ? 2.3 : 1.1;
    state.exitMarker?.scale.setScalar(unlocked ? 1 : 0.82);
    if (state.exitBeacon) {
      state.exitBeacon.color.setHex(unlocked ? 0x61ff9e : 0xff3048);
      state.exitBeacon.intensity = unlocked ? 4 : 1.25;
      state.exitBeacon.distance = unlocked ? 12 : 7;
    }
  }

  function clearMirrorKeys() {
    state.mirrorKeys.splice(0).forEach((key) => {
      scene.remove(key.group);
      key.group.traverse((object) => {
        object.geometry?.dispose?.();
        object.material?.dispose?.();
      });
    });
  }

  function getMazeKeyPositions() {
    const startCell = worldToCell(state.playerStart);
    const exitCell = worldToCell(state.exit);
    const zombieCells = zombieStarts.map((start) => new THREE.Vector2(start.x, start.z));
    const candidates = state.mazeKeyCandidates.filter((cell) => {
      if (cell.tile !== ".") return false;
      const cellPoint = new THREE.Vector2(cell.x, cell.z);
      if (cellPoint.distanceTo(new THREE.Vector2(startCell.x, startCell.z)) < 2.2) {
        return false;
      }
      if (cellPoint.distanceTo(new THREE.Vector2(exitCell.x, exitCell.z)) < 2.2) {
        return false;
      }
      if (zombieCells.some((zombieCell) => zombieCell.distanceTo(cellPoint) < 1.5)) {
        return false;
      }
      return findPath(startCell, { x: cell.x, z: cell.z }).length > 1;
    });

    const selected = [];
    while (selected.length < state.keysRequired && candidates.length > 0) {
      let bestIndex = 0;
      let bestScore = -Infinity;
      candidates.forEach((cell, index) => {
        const distances = [
          Math.hypot(cell.x - startCell.x, cell.z - startCell.z),
          Math.hypot(cell.x - exitCell.x, cell.z - exitCell.z),
          ...selected.map((chosen) => (
            Math.hypot(cell.x - chosen.x, cell.z - chosen.z)
          )),
        ];
        const score = Math.min(...distances);
        if (score > bestScore) {
          bestScore = score;
          bestIndex = index;
        }
      });
      selected.push(candidates.splice(bestIndex, 1)[0]);
    }

    return selected.map((cell) => cellToWorld(cell.x, cell.z));
  }

  function getForestKeyPositions() {
    const regions = [
      { minX: 3, maxX: 20, minZ: 3, maxZ: 47 },
      { minX: 21, maxX: 40, minZ: 3, maxZ: 47 },
      { minX: 41, maxX: 58, minZ: 3, maxZ: 47 },
    ];
    const selected = [];

    regions.forEach((region, regionIndex) => {
      let best = null;
      let bestScore = -Infinity;
      for (let x = region.minX + 1; x <= region.maxX - 1; x += 2.5) {
        for (
          let z = region.minZ + 1 + regionIndex;
          z <= region.maxZ - 1;
          z += 2.5
        ) {
          const position = new THREE.Vector3(x, 0, z);
          if (!isForestKeyPositionSafe(position, selected)) continue;
          const distances = [
            position.distanceTo(state.playerStart.clone().setY(0)),
            position.distanceTo(state.exit.clone().setY(0)),
            ...selected.map((chosen) => position.distanceTo(chosen)),
          ];
          const score = Math.min(...distances);
          if (score > bestScore) {
            best = position;
            bestScore = score;
          }
        }
      }

      if (!best) {
        const fallback = findOpenForestSpot(
          (region.minX + region.maxX) / 2,
          12 + regionIndex * 14,
          1.4,
          regionIndex * 1.8,
        );
        best = new THREE.Vector3(fallback.x, 0, fallback.z);
      }
      selected.push(best);
    });

    return selected;
  }

  function isForestKeyPositionSafe(position, selected) {
    if (isForestBlocked(position.x, position.z, 1.4)) return false;
    if (position.distanceTo(state.playerStart.clone().setY(0)) < 6) return false;
    if (position.distanceTo(state.exit.clone().setY(0)) < 6) return false;
    if (selected.some((chosen) => position.distanceTo(chosen) < 10)) return false;
    if (cows.some((cow) => position.distanceTo(cow.home.clone().setY(0)) < 3.5)) {
      return false;
    }
    if (worms.some((worm) => position.distanceTo(worm.home.clone().setY(0)) < 3.5)) {
      return false;
    }
    if (state.altars.some((altar) => position.distanceTo(altar.group.position) < 5)) {
      return false;
    }
    return true;
  }

  function setMirrorKeyRenderState(key, visible) {
    key.shard.visible = visible;
    key.ring.visible = visible;
    if (key.halo) key.halo.visible = visible;
    key.glow.intensity = visible ? 2.2 : 0;
  }

  return {
    resetMirrorKeys,
    updateMirrorKeys,
    updateExitInteraction,
    setMirrorKeyVisibility,
    clearMirrorKeys,
  };
}
