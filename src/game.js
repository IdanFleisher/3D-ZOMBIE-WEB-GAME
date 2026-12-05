import * as THREE from "three";
import { audio } from "./audio/audio.js?v=catacombs";
import { createCombatSystem } from "./combat/combat-system.js?v=funhouse";
import { createEffectsSystem } from "./combat/effects.js?v=dead-branch-cleanup";
import { createGameCoordinator } from "./core/game-coordinator.js?v=seeds";
import { createGameState } from "./core/state.js?v=net-gun-fsm";
import { createCowSystem } from "./entities/cows.js";
import { createCrowSystem } from "./entities/crows.js?v=audio";
import { createModelZombieSystem } from "./entities/model-zombies.js?v=catacombs";
import { createWormSystem } from "./entities/worms.js?v=worm-smooth-motion";
import { createZombieSystem } from "./entities/zombies.js?v=legacy-zombie-cleanup";
import { createBloodMoonSystem } from "./features/blood-moon.js?v=funhouse";
import { createMirrorKeySystem } from "./features/mirror-keys.js?v=catacombs";
import { createPlayerController } from "./player/player-controller.js?v=catacombs";
import { createGameUI } from "./ui/game-ui.js?v=debug";
import { createCleaverSystem } from "./weapons/cleaver.js";
import { createLaserSystem } from "./weapons/laser.js";
import { createNetGunSystem } from "./weapons/net-gun.js?v=audio";
import { createPlasmaSystem } from "./weapons/plasma.js";
import { createRPGSystem } from "./weapons/rpg.js?v=funhouse";
import { createForestSystem } from "./world/forest.js?v=forest-perf-1";
import { CATACOMBS_LOOK, createCatacombsSystem } from "./world/catacombs.js?v=debug";
import { FUNHOUSE_LOOK, createFunhouseSystem } from "./world/funhouse.js?v=catacombs";
import { createMazeSystem } from "./world/maze.js?v=catacombs";

const canvas = document.querySelector("#game");
const urlParams = new URLSearchParams(window.location.search);
const THEMES = ["mirror", "forest", "funhouse", "catacombs"];
const initialTheme = THEMES.includes(urlParams.get("theme")) ? urlParams.get("theme") : "mirror";
const autoStart = urlParams.get("play") === "1";
// ?seed=N replays one Catacombs layout (otherwise every game is new).
const urlSeed = urlParams.has("seed") ? Number.parseInt(urlParams.get("seed"), 10) : null;
// ?debug=1 shows developer readouts (the Catacombs seed); the normal interface is unchanged.
const debugMode = urlParams.get("debug") === "1";

const state = createGameState(initialTheme);
const ui = createGameUI({ state, canvas, debug: debugMode });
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

const PLAYER_MAX_HEALTH = 100;
const WEAPON_SOUNDS = {
  laser: "laser",
  plasma: "plasma",
  knife: "cleaver",
  rpg: "rpg",
  net: "net",
};
const HURT_SOUND_INTERVAL = 0.5;
const GROAN_SOUND_INTERVAL = 6;
const CAW_SOUND_INTERVAL = 2.5;
const soundOffset = new THREE.Vector3();
const soundRight = new THREE.Vector3();
const groanSoundTimes = new Map();
let nextHurtSound = 0;
let nextCawSound = 0;

// Stereo pan and 0..1 distance of a world position, seen from the camera.
function getSoundPlacement(position, range) {
  soundOffset.copy(position).sub(camera.position).setY(0);
  const distance = soundOffset.length();
  if (distance < 0.001) return { pan: 0, distance: 0 };
  soundRight.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
  return {
    pan: soundRight.dot(soundOffset.divideScalar(distance)) * 0.8,
    distance: Math.min(1, distance / range),
  };
}

function playPlacedSound(name, position, range) {
  const { pan, distance } = getSoundPlacement(position, range);
  audio.play(name, { pan, vol: 1 - distance * 0.75 });
}

function resetSoundCooldowns() {
  nextHurtSound = 0;
  nextCawSound = 0;
  groanSoundTimes.clear();
}

const AMBIENTS = { mirror: "maze", forest: "forest", funhouse: "funhouse", catacombs: "catacombs" };

const sound = {
  start(theme) {
    resetSoundCooldowns();
    audio.init();
    audio.startAmbient(AMBIENTS[theme]);
  },
  changeWorld(theme) {
    resetSoundCooldowns();
    audio.startAmbient(AMBIENTS[theme]);
  },
  stop: () => audio.stopAmbient(),
  suspend: () => audio.suspend(),
  resume: () => audio.resume(),
  toggleMute: () => audio.toggleMute(),
  healthChanged(health, previous) {
    audio.setHealth(health / PLAYER_MAX_HEALTH);
    if (health < previous && state.time >= nextHurtSound) {
      nextHurtSound = state.time + HURT_SOUND_INTERVAL;
      audio.play("hurt");
    }
  },
};

function onZombieAlert(zombie) {
  if (state.time < (groanSoundTimes.get(zombie) ?? 0)) return;
  groanSoundTimes.set(zombie, state.time + GROAN_SOUND_INTERVAL);
  playPlacedSound("groan", zombie.group.position, 25);
}

function onCrowSwoop(position) {
  if (state.time < nextCawSound) return;
  nextCawSound = state.time + CAW_SOUND_INTERVAL;
  playPlacedSound("caw", position, 30);
}

function onExplosion(position) {
  const { pan, distance } = getSoundPlacement(position, 45);
  audio.explosion({ pan }, distance);
}

function onKeyCollected(collected, required) {
  audio.play("shard");
  if (collected >= required) audio.play("exitUnlocked");
}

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
  addMirrorSource,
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
const funhouse = createFunhouseSystem({
  state,
  scene,
  camera,
  mirrorMaterial,
  interactionPrompt,
  showObjectiveMessage,
  addMirrorSource,
  onShiftWarning: () => audio.play("shiftWarning"),
  onCarouselStarted: (duration, position) => {
    const { pan, distance } = getSoundPlacement(position, 40);
    audio.play("carousel", { duration, pan, vol: 1 - distance * 0.5 });
  },
});
const {
  funhouseSolids,
  funhouseGroundTexture,
  buildFunhouse,
  setFunhouseVisibility: setFunhouseWorldVisibility,
  resetFunhouse,
  updateFunhouse,
  activateFunhouseLever,
  isFunhouseBlocked,
  getFunhouseKeyPositions,
} = funhouse;
const catacombs = createCatacombsSystem({
  state,
  scene,
  camera,
  interactionPrompt,
  showObjectiveMessage,
  showBattery: ui.setBattery,
  onFlashlightToggled: (on) => audio.play("flashlight", { on }),
  onLowBattery: () => audio.play("lowBattery"),
  onCandleSnuffed: (position) => playPlacedSound("candleSnuff", position, 18),
  layoutSeed: Number.isFinite(urlSeed) ? urlSeed : null,
  showLayoutSeed: (seed) => ui.setDebugInfo(seed === null ? "" : `Catacombs seed ${seed}`),
});
const {
  catacombsSolids,
  buildCatacombs,
  resetCatacombs,
  updateCatacombs,
  toggleFlashlight,
  isCatacombsBlocked,
  getCatacombsKeyPositions,
} = catacombs;
// Weapons raycast against the active world's walls.
const worldWalls = [];
function updateWorldWalls() {
  const walls = { funhouse: funhouseSolids, catacombs: catacombsSolids }[state.theme] ?? wallMeshes;
  worldWalls.splice(0, worldWalls.length, ...walls);
}
function setFunhouseVisibility(visible) {
  setFunhouseWorldVisibility(visible);
  updateWorldWalls();
}
function setCatacombsVisibility(visible) {
  catacombs.setCatacombsVisibility(visible);
  updateWorldWalls();
}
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
  onCrowSwoop,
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
  getFunhouseKeyPositions,
  getCatacombsKeyPositions,
  showObjectiveMessage,
  endGame,
  onKeyCollected,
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
  funhouseNavigation: funhouse.navigation,
  catacombsNavigation: catacombs.navigation,
  endGame,
  spawnZombieExplosion,
  spawnBloodPool,
  onZombieAlert,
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
  onAltarActivated: () => audio.play("altar"),
  onBloodMoonChanged: (active) => audio.setBloodMoon(active),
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
  wallMeshes: worldWalls,
  forestTreeColliders,
  getExplosionTargets,
  applyExplosionDamage,
  showDamageSplash,
  endGame,
  onExplosion,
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
  onNetHit: (position) => playPlacedSound("netHit", position, 30),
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
  isFunhouseBlocked,
  isCatacombsBlocked,
  getCeilingHeight: () => (state.theme === "catacombs" ? catacombs.ceilingHeight : Infinity),
  resetPlasmaGun,
  resetCleaver,
  onCameraModeChanged: showCameraMode,
});
combatApi = createCombatSystem({
  state,
  camera,
  crosshair,
  wallMeshes: worldWalls,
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
  onWeaponFired: (weapon) => {
    audio.weapon(WEAPON_SOUNDS[weapon]);
    catacombs.revealPlayer(weapon);
  },
  onCleaverHit: () => audio.play("cleaverHit"),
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
  funhouseGroundTexture,
  funhouseLook: FUNHOUSE_LOOK,
  catacombsLook: CATACOMBS_LOOK,
  ui,
  sound,
  systems: {
    buildMaze,
    setMazeVisibility,
    renderMirrors,
    buildForest,
    updateForestAtmosphere,
    setForestVisibility,
    buildFunhouse,
    setFunhouseVisibility,
    resetFunhouse,
    updateFunhouse,
    activateFunhouseLever,
    buildCatacombs,
    setCatacombsVisibility,
    resetCatacombs,
    updateCatacombs,
    toggleFlashlight,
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
