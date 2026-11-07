import * as THREE from "three";
import { createCombatSystem } from "./combat/combat-system.js?v=net-projectile";
import { createEffectsSystem } from "./combat/effects.js?v=dead-branch-cleanup";
import { createGameCoordinator } from "./core/game-coordinator.js?v=net-projectile";
import { createGameState } from "./core/state.js?v=net-gun-fsm";
import { createCowSystem } from "./entities/cows.js";
import { createCrowSystem } from "./entities/crows.js?v=forest-rpg-stability";
import { createModelZombieSystem } from "./entities/model-zombies.js?v=zombie-netted";
import { createWormSystem } from "./entities/worms.js?v=worm-smooth-motion";
import { createZombieSystem } from "./entities/zombies.js?v=legacy-zombie-cleanup";
import { createBloodMoonSystem } from "./features/blood-moon.js?v=net-gun-fsm";
import { createMirrorKeySystem } from "./features/mirror-keys.js";
import { createPlayerController } from "./player/player-controller.js?v=third-person-look";
import { createGameUI } from "./ui/game-ui.js?v=net-gun-fsm";
import { createCleaverSystem } from "./weapons/cleaver.js";
import { createLaserSystem } from "./weapons/laser.js";
import { createNetGunSystem } from "./weapons/net-gun.js?v=zombie-netted";
import { createPlasmaSystem } from "./weapons/plasma.js";
import { createRPGSystem } from "./weapons/rpg.js?v=forest-rpg-stability";
import { createForestSystem } from "./world/forest.js?v=forest-perf-1";
import { createMazeSystem } from "./world/maze.js?v=mirror-walls";

const canvas = document.querySelector("#game");
const urlParams = new URLSearchParams(window.location.search);
const initialTheme = urlParams.get("theme") === "forest" ? "forest" : "mirror";
const autoStart = urlParams.get("play") === "1";

const state = createGameState(initialTheme);
const ui = createGameUI({ state, canvas });
const {
  crosshair,
  interactionPrompt,
  showObjectiveMessage,
  showDamageSplash,
} = ui;
let coordinator;
let combatApi;

function endGame(title, text) {
  coordinator?.endGame(title, text);
}

function showCameraMode(cameraMode) {
  coordinator?.showCameraMode(cameraMode);
}

function getExplosionTargets() {
  return combatApi?.getExplosionTargets() ?? [];
}

function applyExplosionDamage(target, damage, position) {
  return combatApi?.applyExplosionDamage(target, damage, position) ?? false;
}

function findProjectileHit(start, end) {
  return combatApi?.findProjectileHit(start, end) ?? null;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050707);
scene.fog = new THREE.FogExp2(0x06100f, 0.045);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 100);
camera.rotation.order = "YXZ";
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true;

const loader = new THREE.TextureLoader();
const wallTexture = loader.load("./assets/mirror-wall.png");
wallTexture.colorSpace = THREE.SRGBColorSpace;
wallTexture.wrapS = THREE.RepeatWrapping;
wallTexture.wrapT = THREE.RepeatWrapping;
wallTexture.repeat.set(1, 1);

const wallMaterial = new THREE.MeshStandardMaterial({
  map: wallTexture,
  metalness: 0.45,
  roughness: 0.26,
});

const mirrorMaterial = new THREE.MeshPhysicalMaterial({
  color: 0xb9ffef,
  metalness: 1,
  roughness: 0.08,
  transmission: 0,
  reflectivity: 1,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
});

const floorMaterial = new THREE.MeshStandardMaterial({
  color: 0x17201f,
  roughness: 0.72,
  metalness: 0.16,
});

const ceilingMaterial = new THREE.MeshStandardMaterial({
  color: 0x111818,
  roughness: 0.64,
  metalness: 0.22,
});

const exitMaterial = new THREE.MeshStandardMaterial({
  color: 0x61ff9e,
  emissive: 0x1fd66d,
  emissiveIntensity: 2.3,
});

const {
  wallMeshes,
  environmentMap,
  buildMaze,
  setMazeVisibility,
  renderMirrors,
  cellToWorld,
  worldToCell,
  isWall,
  collidesWithMaze,
  findPath,
} = createMazeSystem({
  state,
  scene,
  renderer,
  camera,
  floorMaterial,
  ceilingMaterial,
  wallMaterial,
  mirrorMaterial,
  exitMaterial,
});
const {
  forestObjects,
  forestTreeColliders,
  forestGroundTexture,
  buildForest,
  updateForestAtmosphere,
  setForestVisibility,
  isForestBlocked,
  findOpenForestSpot,
} = createForestSystem({
  state,
  scene,
  camera,
  floorMaterial,
  textureLoader: loader,
});
const {
  worms,
  buildWorms,
  resetWorms,
  updateWorms,
} = createWormSystem({
  state,
  scene,
  renderer,
  forestObjects,
  findOpenForestSpot,
});
const {
  cows,
  buildCows,
  resetCows,
  updateCows,
} = createCowSystem({
  scene,
  camera,
  forestObjects,
  findOpenForestSpot,
  isForestBlocked,
});
const {
  crows,
  buildCrows,
  resetCrows,
  updateCrows,
} = createCrowSystem({
  state,
  scene,
  camera,
  forestObjects,
  showDamageSplash,
});
const forestAtmosphereUpdaters = {
  updateCrows,
  updateCows,
};
const {
  resetMirrorKeys,
  updateMirrorKeys,
  updateExitInteraction,
  setMirrorKeyVisibility,
} = createMirrorKeySystem({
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
  showObjectiveMessage,
  endGame,
});
const {
  buildEffects,
  addEffect,
  spawnZombieExplosion,
  severTarget,
  spawnBloodPool,
  spawnRPGGoreBurst,
  updateEffects,
  clearEffects,
  setEffectObjectOpacity,
} = createEffectsSystem({
  scene,
  camera,
});
const {
  loadModelZombies,
  resetModelZombies,
  respawnModelZombie,
  updateModelZombies,
  severModelZombie,
  netZombie,
} = createModelZombieSystem({
  state,
  scene,
  camera,
  renderer,
  addEffect,
  setEffectObjectOpacity,
  forestTreeColliders,
  findOpenForestSpot,
  isForestBlocked,
  cellToWorld,
  worldToCell,
  findPath,
  endGame,
  spawnZombieExplosion,
  spawnBloodPool,
});
const {
  updateZombieSpawns,
  spawnReinforcementZombie,
} = createZombieSystem({
  state,
  respawnModelZombie,
});
const {
  buildAltars,
  updateBloodMoonFeature,
  activateNearbyAltar,
  resetBloodMoonFeature,
  endBloodMoon,
  hideInteractionPrompt,
} = createBloodMoonSystem({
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
});
const {
  createPlasmaGun,
  updatePlasmaGun,
  resetPlasmaGun,
  triggerPlasmaRecoil,
  getPlasmaMuzzlePosition,
} = createPlasmaSystem({
  state,
  environmentMap,
});
const {
  getAimDirection,
  getFiringOrigin,
  getWeaponMuzzlePosition,
  drawLaserBeam,
} = createLaserSystem({
  state,
  scene,
  camera,
  getPlasmaMuzzlePosition,
});
const {
  createCleaver,
  updateCleaver,
  resetCleaver,
  triggerCleaverSwing,
  drawCleaverSlash,
} = createCleaverSystem({
  state,
  scene,
  camera,
  environmentMap,
  getMuzzlePosition: getWeaponMuzzlePosition,
});
const {
  createRPG,
  buildRPGPools,
  fireRPG,
  updateRPG,
  updateRPGRockets,
  resetRPG,
  refillRPG,
} = createRPGSystem({
  state,
  scene,
  camera,
  environmentMap,
  wallMeshes,
  forestTreeColliders,
  getExplosionTargets,
  applyExplosionDamage,
  showDamageSplash,
  endGame,
});
const {
  createNetGun,
  buildNetPool,
  fireNet,
  reloadNetGun,
  updateNetGun,
  updateNetProjectiles,
  resetNetGun,
} = createNetGunSystem({
  state,
  scene,
  camera,
  environmentMap,
  getFiringOrigin,
  findProjectileHit,
  netZombie,
});
const {
  createPlayerSprite,
  updatePlayer,
  updatePlayerCamera,
  toggleCameraMode,
  resetWeaponInspection,
  handleKeyDown: handlePlayerKeyDown,
  handleKeyUp: handlePlayerKeyUp,
  handleMouseMove: handlePlayerMouseMove,
  clearMovementInput,
} = createPlayerController({
  state,
  scene,
  camera,
  canvas,
  textureLoader: loader,
  isForestBlocked,
  collidesWithMaze,
  resetPlasmaGun,
  resetCleaver,
  onCameraModeChanged: showCameraMode,
});
combatApi = createCombatSystem({
  state,
  camera,
  crosshair,
  wallMeshes,
  forestTreeColliders,
  cows,
  crows,
  worms,
  updatePlayerCamera,
  getAimDirection,
  getFiringOrigin,
  drawLaserBeam,
  triggerPlasmaRecoil,
  triggerCleaverSwing,
  drawCleaverSlash,
  fireRPG,
  fireNet,
  severModelZombie,
  severTarget,
  spawnZombieExplosion,
  spawnRPGGoreBurst,
  showDamageSplash,
});
const {
  fireWeapon: fireLaser,
  getCurrentWeaponConfig,
  resetExplosionDamage,
} = combatApi;

coordinator = createGameCoordinator({
  state,
  scene,
  camera,
  renderer,
  canvas,
  initialTheme,
  autoStart,
  floorMaterial,
  ceilingMaterial,
  forestGroundTexture,
  ui,
  systems: {
    buildMaze,
    setMazeVisibility,
    renderMirrors,
    buildForest,
    updateForestAtmosphere,
    setForestVisibility,
    buildWorms,
    resetWorms,
    updateWorms,
    buildCows,
    resetCows,
    buildCrows,
    resetCrows,
    forestAtmosphereUpdaters,
    resetMirrorKeys,
    updateMirrorKeys,
    updateExitInteraction,
    setMirrorKeyVisibility,
    buildEffects,
    updateEffects,
    clearEffects,
    loadModelZombies,
    resetModelZombies,
    updateModelZombies,
    updateZombieSpawns,
    buildAltars,
    updateBloodMoonFeature,
    activateNearbyAltar,
    resetBloodMoonFeature,
    endBloodMoon,
    hideInteractionPrompt,
    createPlasmaGun,
    updatePlasmaGun,
    createCleaver,
    updateCleaver,
    createRPG,
    buildRPGPools,
    updateRPG,
    updateRPGRockets,
    resetRPG,
    refillRPG,
    createNetGun,
    buildNetPool,
    reloadNetGun,
    updateNetGun,
    updateNetProjectiles,
    resetNetGun,
    createPlayerSprite,
    updatePlayer,
    updatePlayerCamera,
    toggleCameraMode,
    resetWeaponInspection,
    handlePlayerKeyDown,
    handlePlayerKeyUp,
    handlePlayerMouseMove,
    clearMovementInput,
    fireWeapon: fireLaser,
    getCurrentWeaponConfig,
    resetExplosionDamage,
  },
});

coordinator.initialize();
