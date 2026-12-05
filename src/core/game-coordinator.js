import * as THREE from "three";

const MAZE_HEMISPHERE = { sky: 0xa9fff2, ground: 0x101413, intensity: 1.25 };
const MAZE_SUN = { color: 0xdffefa, intensity: 1.2 };

export function createGameCoordinator({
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
  funhouseLook,
  catacombsLook,
  ui,
  sound,
  systems,
}) {
  let heldKnife;
  let heldPlasmaGun;
  let heldRPG;
  let heldNetGun;
  let ceilingMesh;
  let hemisphere;
  let sun;
  let lastHealth = state.health;
  const clock = new THREE.Clock();

  function initialize() {
    buildWorld();
    systems.buildEffects();
    resetGame();
    applyTheme(initialTheme);
    bindInput();

    if (autoStart) {
      state.running = true;
      state.paused = false;
      ui.hideMenu();
      systems.setMirrorKeyVisibility(true);
      updateHud();
    }

    renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), 0.04);
      if (state.running && !state.paused) update(dt);
      render();
    });
  }

  function buildWorld() {
    hemisphere = new THREE.HemisphereLight(
      MAZE_HEMISPHERE.sky,
      MAZE_HEMISPHERE.ground,
      MAZE_HEMISPHERE.intensity,
    );
    scene.add(hemisphere);

    sun = new THREE.DirectionalLight(MAZE_SUN.color, MAZE_SUN.intensity);
    sun.position.set(-6, 10, 4);
    sun.castShadow = true;
    scene.add(sun);

    ({ ceilingMesh } = systems.buildMaze());
    systems.loadModelZombies();
    systems.createPlayerSprite();
    heldKnife = systems.createCleaver();
    camera.add(heldKnife);
    heldPlasmaGun = systems.createPlasmaGun();
    camera.add(heldPlasmaGun);
    heldRPG = systems.createRPG();
    camera.add(heldRPG);
    heldNetGun = systems.createNetGun();
    camera.add(heldNetGun);
    systems.buildRPGPools();
    systems.buildNetPool();
    systems.buildForest({
      buildCrows: systems.buildCrows,
      buildWorms: systems.buildWorms,
      buildCows: systems.buildCows,
      buildAltars: systems.buildAltars,
    });
    systems.buildFunhouse({ hemisphere, sun });
    systems.buildCatacombs();
  }

  function getThemeLook(themeName) {
    if (themeName === "funhouse") {
      return {
        ...funhouseLook,
        floorMap: funhouseGroundTexture,
        roughness: 0.95,
        ceilingEmissive: 0x000000,
        ceilingVisible: false,
      };
    }
    if (themeName === "catacombs") {
      // The Catacombs bring their own floor and ceiling.
      return {
        ...catacombsLook,
        floorMap: null,
        roughness: 1,
        ceilingEmissive: 0x000000,
        ceilingVisible: false,
      };
    }
    const forest = themeName === "forest";
    return {
      background: forest ? 0x4a2468 : 0x050707,
      fog: forest ? 0x3f255f : 0x06100f,
      fogDensity: forest ? 0.026 : 0.045,
      floor: forest ? 0x1b3b20 : 0x17201f,
      floorMap: forest ? forestGroundTexture : null,
      roughness: forest ? 0.9 : 0.72,
      ceiling: forest ? 0x5e347b : 0x111818,
      ceilingEmissive: forest ? 0x1b0a2e : 0x000000,
      ceilingVisible: !forest,
      hemisphere: MAZE_HEMISPHERE,
      sun: MAZE_SUN,
    };
  }

  function applyTheme(themeName) {
    const themeChanged = state.theme !== themeName;
    if (state.theme === "forest" && themeName !== "forest") {
      systems.endBloodMoon(true);
    }
    state.theme = themeName;
    const forest = themeName === "forest";
    const look = getThemeLook(themeName);
    if (themeChanged) {
      systems.resetFunhouse();
      systems.resetCatacombs();
      systems.resetBloodMoonFeature();
      systems.resetModelZombies();
      systems.resetMirrorKeys();
    }

    scene.background = new THREE.Color(look.background);
    scene.fog.color.setHex(look.fog);
    scene.fog.density = look.fogDensity;
    floorMaterial.color.setHex(look.floor);
    floorMaterial.map = look.floorMap;
    floorMaterial.roughness = look.roughness;
    floorMaterial.needsUpdate = true;
    ceilingMaterial.color.setHex(look.ceiling);
    ceilingMaterial.emissive?.setHex?.(look.ceilingEmissive);
    if (ceilingMesh) ceilingMesh.visible = look.ceilingVisible;
    hemisphere.color.setHex(look.hemisphere.sky);
    hemisphere.groundColor.setHex(look.hemisphere.ground);
    hemisphere.intensity = look.hemisphere.intensity;
    sun.color.setHex(look.sun.color);
    sun.intensity = look.sun.intensity;
    // No shadow pass for a sun that is off (the Catacombs).
    sun.castShadow = look.sun.intensity > 0;

    systems.setMazeVisibility(themeName === "mirror");
    systems.setForestVisibility(forest);
    systems.setFunhouseVisibility(themeName === "funhouse");
    systems.setCatacombsVisibility(themeName === "catacombs");
    if (!forest) systems.hideInteractionPrompt();
    ui.setThemeSelection(themeName);
  }

  function resetGame() {
    state.health = 100;
    state.ammo = 8;
    state.running = false;
    state.paused = false;
    state.zombieSpawnTimer = 23;
    state.time = 0;
    state.isInspecting = false;
    state.inspectionProgress = 0;
    state.inspectionSpin = 0;
    state.yaw = Math.PI;
    state.pitch = 0;
    state.player.copy(state.playerStart);
    systems.resetWeaponInspection();
    systems.resetFunhouse();
    systems.resetCatacombs({ newLayout: true });
    systems.resetBloodMoonFeature();
    systems.resetModelZombies();
    systems.resetCrows();
    systems.resetCows();
    systems.resetWorms();
    systems.resetRPG();
    systems.resetNetGun();
    systems.resetExplosionDamage();
    systems.resetMirrorKeys();
    systems.clearEffects();
    systems.updatePlayerCamera();
    updateHud();
    lastHealth = state.health;
    sound.healthChanged(state.health, state.health);
  }

  function startGame() {
    state.running = true;
    state.paused = false;
    ui.hideMenu();
    systems.setMirrorKeyVisibility(true);
    updateHud();
    canvas.requestPointerLock?.();
  }

  function pauseGame() {
    if (!state.running || state.paused) return;
    state.paused = true;
    state.isInspecting = false;
    systems.clearMovementInput();
    systems.resetWeaponInspection();
    if (document.pointerLockElement === canvas) document.exitPointerLock?.();
    sound.suspend();
    ui.showPauseMessage();
    updateHud();
  }

  function resumeGame() {
    if (!state.running || !state.paused) return;
    state.paused = false;
    ui.hideMenu();
    systems.clearMovementInput();
    sound.resume();
    updateHud();
    canvas.requestPointerLock?.();
  }

  function selectTheme(themeName) {
    if (themeName === state.theme) return;
    if (!state.running) {
      applyTheme(themeName);
      return;
    }

    resetGame();
    applyTheme(themeName);
    sound.changeWorld(themeName);
    state.running = true;
    state.paused = true;
    systems.setMirrorKeyVisibility(true);
    systems.clearMovementInput();
    ui.showPauseMessage();
    updateHud();
  }

  function switchWeapon(weaponName) {
    if (!state.weapons.includes(weaponName)) return;
    if (state.currentWeapon === weaponName) {
      ui.showWeaponSwitch(systems.getCurrentWeaponConfig());
      return;
    }
    systems.resetWeaponInspection();
    state.currentWeapon = weaponName;
    state.lastShot = 0;
    updateHud();
    ui.showWeaponSwitch(systems.getCurrentWeaponConfig());
  }

  function showCameraMode(cameraMode) {
    updateHud();
    ui.showCameraMode(cameraMode);
  }

  function update(dt) {
    state.time += dt;
    systems.updatePlayer(dt);
    systems.updatePlayerCamera();
    systems.updateCleaver(dt, clock.elapsedTime);
    systems.updatePlasmaGun(dt);
    systems.updateRPG(dt);
    systems.updateRPGRockets(dt);
    systems.updateNetGun(dt);
    systems.updateNetProjectiles(dt);
    systems.updateWorms(dt);
    systems.updateMirrorKeys(dt, clock.elapsedTime);
    systems.updateBloodMoonFeature(dt, clock.elapsedTime);
    systems.updateFunhouse(dt, clock.elapsedTime);
    systems.updateCatacombs(dt, clock.elapsedTime);
    systems.updateForestAtmosphere(
      dt,
      clock.elapsedTime,
      systems.forestAtmosphereUpdaters,
    );
    systems.updateZombieSpawns(dt);
    systems.updateModelZombies(dt);
    systems.updateEffects(dt);
    updateHud();
    systems.updateExitInteraction(dt);
    if (state.health !== lastHealth) {
      sound.healthChanged(state.health, lastHealth);
      lastHealth = state.health;
    }
  }

  function endGame(title, text) {
    sound.stop();
    state.running = false;
    state.paused = false;
    state.isInspecting = false;
    state.inspectionProgress = 0;
    state.inspectionSpin = 0;
    document.exitPointerLock?.();
    if (state.playerSprite) state.playerSprite.visible = false;
    if (heldKnife) heldKnife.visible = false;
    if (heldPlasmaGun) heldPlasmaGun.visible = false;
    if (heldRPG) heldRPG.visible = false;
    if (heldNetGun) heldNetGun.visible = false;
    systems.endBloodMoon(true);
    systems.hideInteractionPrompt();
    systems.setMirrorKeyVisibility(false);
    ui.showEndMessage(title, text);
    updateHud();
  }

  function updateHud() {
    ui.updateHud(systems.getCurrentWeaponConfig());
  }

  function render() {
    systems.renderMirrors();
    renderer.render(scene, camera);
  }

  function bindInput() {
    window.addEventListener("resize", () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape") {
        if (state.paused) {
          resumeGame();
        } else {
          pauseGame();
        }
        return;
      }
      if (event.code === "KeyM" && !event.repeat) {
        ui.setMuted(sound.toggleMute());
        return;
      }
      if (state.paused) return;
      if (systems.handlePlayerKeyDown(event)) return;
      if (
        event.code === "Digit1"
        || event.code === "Numpad1"
        || event.key === "1"
      ) {
        switchWeapon("laser");
      }
      if (
        (
          event.code === "Digit2"
          || event.code === "Numpad2"
          || event.key === "2"
        )
        && state.weapons.includes("plasma")
      ) {
        switchWeapon("plasma");
      }
      if (
        (
          event.code === "Digit3"
          || event.code === "Numpad3"
          || event.key === "3"
        )
        && state.weapons.includes("knife")
      ) {
        switchWeapon("knife");
      }
      if (
        (
          event.code === "Digit4"
          || event.code === "Numpad4"
          || event.key === "4"
        )
        && state.weapons.includes("rpg")
      ) {
        switchWeapon("rpg");
      }
      if (
        (
          event.code === "Digit5"
          || event.code === "Numpad5"
          || event.key === "5"
        )
        && state.weapons.includes("net")
      ) {
        switchWeapon("net");
      }
      if (event.code === "KeyR" && state.running) {
        if (state.currentWeapon === "rpg") {
          systems.refillRPG();
        } else if (state.currentWeapon === "net") {
          systems.reloadNetGun();
        } else {
          state.ammo = 8;
        }
      }
      if (event.code === "KeyV") {
        systems.toggleCameraMode();
      }
      if (event.code === "KeyE" && !event.repeat) {
        systems.activateNearbyAltar();
        systems.activateFunhouseLever();
      }
      if (event.code === "KeyF" && !event.repeat) {
        systems.toggleFlashlight();
      }
    });

    window.addEventListener("keyup", systems.handlePlayerKeyUp);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        sound.suspend();
      } else if (state.running && !state.paused) {
        sound.resume();
      }
    });
    window.addEventListener("blur", systems.clearMovementInput);
    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement !== canvas) {
        systems.clearMovementInput();
        if (state.running && !state.paused) pauseGame();
      }
    });
    window.addEventListener("mousemove", (event) => {
      if (!state.paused) systems.handlePlayerMouseMove(event);
    });
    window.addEventListener("mousedown", (event) => {
      if (state.paused) return;
      if (event.button === 0) systems.fireWeapon();
    });

    ui.bindControls({
      onWeaponSelected: switchWeapon,
      onThemeSelected: selectTheme,
      onStart: () => {
        if (state.paused) {
          resumeGame();
          return;
        }
        resetGame();
        applyTheme(state.theme);
        startGame();
        sound.start(state.theme);
      },
    });
  }

  return {
    initialize,
    endGame,
    showCameraMode,
  };
}
