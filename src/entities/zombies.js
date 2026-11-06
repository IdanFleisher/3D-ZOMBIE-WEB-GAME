export function createZombieSystem({
  state,
  respawnModelZombie,
}) {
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

  return {
    updateZombieSpawns,
    spawnReinforcementZombie,
  };
}
