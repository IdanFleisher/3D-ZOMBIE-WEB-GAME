export function createZombieSystem({
  state,
  respawnModelZombie,
}) {
  function spawnZombies() {
    hideLegacyZombies();
  }

  function resetZombies() {
    hideLegacyZombies();
  }

  function updateZombieSpawns(dt) {
    const spawnMultiplier = state.theme === "forest"
      ? state.bloodMoon.spawnMultiplier
      : 1;
    state.zombieSpawnTimer -= dt * spawnMultiplier;
    if (state.zombieSpawnTimer > 0) return;
    state.zombieSpawnTimer = state.theme === "forest" && state.bloodMoon.active
      ? 10
      : 23;
    spawnReinforcementZombie();
  }

  function updateZombies() {
    hideLegacyZombies();
  }

  function spawnReinforcementZombie() {
    const activeZombies = state.modelZombies.filter(
      (zombie) => zombie.group.visible,
    ).length;
    const activeLimit = state.maxActiveZombies
      + (state.theme === "forest" && state.bloodMoon.active ? 2 : 0);
    if (activeZombies >= activeLimit) return;

    const inactiveModelZombie = state.modelZombies.find(
      (zombie) => !zombie.group.visible,
    );
    if (inactiveModelZombie) respawnModelZombie(inactiveModelZombie);
  }

  function hideLegacyZombies() {
    state.zombies.forEach((zombie) => {
      zombie.group.visible = false;
    });
  }

  return {
    spawnZombies,
    resetZombies,
    updateZombieSpawns,
    updateZombies,
    spawnReinforcementZombie,
  };
}
