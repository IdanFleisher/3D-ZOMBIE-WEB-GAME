export function createGameUI({ state, canvas, debug = false }) {
  const message = document.querySelector("#message");
  const messageTitle = message.querySelector("h1");
  const messageText = message.querySelector("p");
  const startButton = document.querySelector("#start");
  const crosshair = document.querySelector("#crosshair");
  const weaponSwitch = document.querySelector("#weapon-switch");
  const weaponBar = document.querySelector("#weapon-bar");
  const weaponButtons = document.querySelectorAll(".weapon-button");
  const interactionPrompt = document.querySelector("#interaction-prompt");
  const damageSplash = document.querySelector("#damage-splash");
  const themeButtons = document.querySelectorAll(".theme-option");
  const health = document.querySelector("#health");
  const ammo = document.querySelector("#ammo");
  const ammoLabel = ammo.previousElementSibling;
  const distance = document.querySelector("#distance");
  const sound = document.querySelector("#sound");
  const batteryPanel = document.querySelector("#battery-panel");
  const batteryText = document.querySelector("#battery");
  const batteryFill = document.querySelector("#battery-fill");
  let messageTimeoutId = 0;
  // ?debug=1 only: a small, faint readout in the bottom-right corner (the
  // Catacombs layout seed). Without debug the element is never created.
  let debugInfo = null;
  if (debug) {
    debugInfo = document.createElement("div");
    debugInfo.id = "debug-info";
    debugInfo.hidden = true;
    Object.assign(debugInfo.style, {
      position: "fixed",
      right: "10px",
      bottom: "8px",
      font: "11px/1.2 ui-monospace, Consolas, monospace",
      color: "rgba(255, 255, 255, 0.38)",
      pointerEvents: "none",
      userSelect: "none",
      zIndex: "5",
    });
    document.body.appendChild(debugInfo);
  }

  function updateHud(weapon) {
    health.textContent = String(Math.ceil(state.health));
    ammoLabel.textContent = `${weapon.usesAmmo === false ? "Melee" : "Ammo"} - ${weapon.label}`;
    ammo.textContent = getAmmoText(weapon);
    distance.textContent = `${Math.max(0, state.player.distanceTo(state.exit)).toFixed(0)}m`;
    crosshair.classList.toggle("weapon-laser", state.currentWeapon === "laser");
    crosshair.classList.toggle("weapon-plasma", state.currentWeapon === "plasma");
    crosshair.classList.toggle("weapon-knife", state.currentWeapon === "knife");
    crosshair.classList.toggle("weapon-rpg", state.currentWeapon === "rpg");
    crosshair.classList.toggle("weapon-net", state.currentWeapon === "net");
    weaponBar.classList.toggle("visible", state.running);
    weaponButtons.forEach((button) => {
      button.classList.toggle("selected", button.dataset.weapon === state.currentWeapon);
    });
  }

  function getAmmoText(weapon) {
    if (weapon.usesAmmo === false) return "Ready";
    if (state.currentWeapon === "net" && state.netGunState === "reloading") {
      return "Reloading";
    }
    return String(state[weapon.ammoKey ?? "ammo"]);
  }

  function setDebugInfo(text) {
    if (!debugInfo) return;
    debugInfo.textContent = text ?? "";
    debugInfo.hidden = !text;
  }

  function setMuted(muted) {
    sound.textContent = muted ? "Muted" : "On";
  }

  // Catacombs flashlight battery. null hides the panel (other worlds).
  function setBattery(battery) {
    batteryPanel.hidden = !battery;
    if (!battery) return;
    const percent = Math.ceil(battery.level * 100);
    batteryText.textContent = `${percent}%`;
    batteryFill.style.width = `${percent}%`;
    batteryPanel.classList.toggle("on", battery.on);
    batteryPanel.classList.toggle("low", battery.level <= 0.2);
    batteryPanel.classList.toggle("charging", battery.charging);
  }

  function showWeaponSwitch(weapon) {
    showTransientMessage(weapon.label, state.currentWeapon, 1200);
  }

  function showCameraMode(cameraMode) {
    showTransientMessage(
      cameraMode === "third" ? "Third Person" : "First Person",
      null,
      780,
    );
  }

  function showObjectiveMessage(text) {
    showTransientMessage(text, null, 1400);
  }

  function showDamageSplash() {
    damageSplash.classList.add("active");
    window.setTimeout(() => damageSplash.classList.remove("active"), 180);
  }

  function setThemeSelection(themeName) {
    themeButtons.forEach((button) => {
      button.classList.toggle("selected", button.dataset.theme === themeName);
    });
  }

  function hideMenu() {
    message.classList.add("hidden");
  }

  function showEndMessage(title, text) {
    messageTitle.textContent = title;
    messageText.textContent = text;
    startButton.textContent = "Restart";
    message.classList.remove("hidden");
  }

  function showPauseMessage() {
    messageTitle.textContent = "Paused";
    messageText.textContent = "";
    startButton.textContent = "Continue";
    message.classList.remove("hidden");
  }

  function bindControls({
    onStart,
    onThemeSelected,
    onWeaponSelected,
  }) {
    weaponButtons.forEach((button) => {
      button.addEventListener("click", () => {
        onWeaponSelected(button.dataset.weapon);
        canvas.focus?.();
      });
    });

    themeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        onThemeSelected(button.dataset.theme);
      });
    });

    startButton.addEventListener("click", onStart);
  }

  function showTransientMessage(text, weaponClass, duration) {
    weaponSwitch.textContent = text;
    weaponSwitch.classList.remove("laser", "plasma", "knife", "rpg", "net", "visible");
    if (weaponClass) weaponSwitch.classList.add(weaponClass);
    weaponSwitch.classList.add("visible");
    window.clearTimeout(messageTimeoutId);
    messageTimeoutId = window.setTimeout(() => {
      weaponSwitch.classList.remove("visible");
    }, duration);
  }

  return {
    crosshair,
    interactionPrompt,
    updateHud,
    showWeaponSwitch,
    showCameraMode,
    showObjectiveMessage,
    showDamageSplash,
    setThemeSelection,
    hideMenu,
    showEndMessage,
    showPauseMessage,
    setMuted,
    setBattery,
    setDebugInfo,
    bindControls,
  };
}
