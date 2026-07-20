import * as THREE from "three";
import {
  LASER_HIT_RADIUS,
  WEAPON_CONFIG,
} from "../core/constants.js";

const RPG_GORE_WINDOW_MS = 80;
const RPG_MAX_GORE_BURSTS_PER_WINDOW = 2;
const RPG_MAX_ZOMBIE_SPLASHES_PER_WINDOW = 1;

export function createCombatSystem({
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
  severModelZombie,
  severTarget,
  spawnZombieExplosion,
  spawnRPGGoreBurst,
  showDamageSplash,
}) {
  const rpgEffectDirection = new THREE.Vector3();
  let rpgGoreWindowTime = 0;
  let rpgGoreBurstsInWindow = 0;
  let rpgZombieSplashesInWindow = 0;

  function fireWeapon() {
    if (state.isInspecting || state.inspectionProgress > 0.001) {
      state.isInspecting = false;
      return;
    }

    const weapon = getCurrentWeaponConfig();
    const consumesAmmo = weapon.usesAmmo !== false;
    const availableAmmo = weapon.usesRpgAmmo ? state.rpgAmmo : state.ammo;
    const now = performance.now();
    if (
      !state.running
      || (consumesAmmo && availableAmmo <= 0)
      || now - state.lastShot < weapon.cooldown
    ) {
      return;
    }

    updatePlayerCamera();

    const direction = getAimDirection();
    if (weapon.projectile) {
      if (!fireRPG(direction)) return;
      state.lastShot = now;
      flashCrosshair();
      return;
    }

    state.lastShot = now;
    if (consumesAmmo) state.ammo -= 1;
    const rayOrigin = camera.position.clone();
    const origin = getFiringOrigin();
    const hit = findWeaponHit(rayOrigin, direction, weapon);

    flashCrosshair();

    if (weapon.melee) {
      triggerCleaverSwing();
      drawCleaverSlash(
        direction,
        hit?.distance ?? weapon.range,
        origin,
        rayOrigin,
      );
    } else {
      if (state.currentWeapon === "plasma") triggerPlasmaRecoil();
      drawLaserBeam(
        direction,
        hit?.distance ?? weapon.range,
        weapon,
        origin,
        rayOrigin,
      );
    }

    if (hit) resolveHit(hit, weapon, direction);
  }

  function getCurrentWeaponConfig() {
    return WEAPON_CONFIG[state.currentWeapon] ?? WEAPON_CONFIG.laser;
  }

  function getExplosionTargets() {
    return [
      ...state.zombies
        .filter((zombie) => zombie.group.visible)
        .map((zombie) => ({
          type: "zombie",
          owner: zombie,
          object: zombie.sprite,
          position: zombie.group.position.clone().setY(1.35),
          maxHealth: 80,
          impactRadius: 0.95,
        })),
      ...state.modelZombies
        .filter((zombie) => zombie.group.visible)
        .map((zombie) => ({
          type: "modelZombie",
          owner: zombie,
          object: zombie.targetObject,
          position: zombie.group.position.clone().setY(1.35),
          maxHealth: 105,
          impactRadius: 1.05,
        })),
      ...crows
        .filter((crow) => crow.sprite.visible)
        .map((crow) => ({
          type: "crow",
          owner: crow,
          object: crow.sprite,
          position: crow.sprite.position.clone(),
          maxHealth: 32,
          impactRadius: crow.perched ? 0.62 : 0.82,
        })),
      ...cows
        .filter((cow) => cow.sprite.visible)
        .map((cow) => ({
          type: "cow",
          owner: cow,
          object: cow.sprite,
          position: cow.sprite.position.clone(),
          maxHealth: 95,
          impactRadius: 1.35,
        })),
      ...worms
        .filter((worm) => worm.group.visible)
        .map((worm) => ({
          type: "worm",
          owner: worm,
          object: worm.group,
          position: worm.group.position.clone().setY(0.75),
          maxHealth: 75,
          impactRadius: 1.25,
        })),
    ];
  }

  function applyExplosionDamage(target, damage, explosionPosition) {
    const owner = target.owner;
    owner.rpgHealth = owner.rpgHealth ?? target.maxHealth;
    owner.rpgHealth -= damage;
    if (owner.rpgHealth > 0) {
      owner.hurtFlash = Math.max(owner.hurtFlash ?? 0, 0.12);
      return false;
    }

    owner.rpgHealth = target.maxHealth;
    triggerRPGFatalEffects(target, explosionPosition);
    if (
      target.type === "zombie"
      || target.type === "modelZombie"
      || target.type === "worm"
    ) {
      owner.hurtFlash = 0.12;
      owner.group.visible = false;
    } else {
      target.object.visible = false;
      if (target.type === "crow") {
        owner.attackTime = 0;
        owner.attackCooldown = Number.POSITIVE_INFINITY;
      } else if (target.type === "cow") {
        owner.grazeTimer = Number.POSITIVE_INFINITY;
        owner.walkTimer = Number.POSITIVE_INFINITY;
      }
    }
    return true;
  }

  function triggerRPGFatalEffects(target, explosionPosition) {
    const now = performance.now();
    if (now - rpgGoreWindowTime > RPG_GORE_WINDOW_MS) {
      rpgGoreWindowTime = now;
      rpgGoreBurstsInWindow = 0;
      rpgZombieSplashesInWindow = 0;
    }

    rpgEffectDirection.copy(target.position).sub(explosionPosition);
    if (rpgEffectDirection.lengthSq() < 0.0001) {
      rpgEffectDirection.set(Math.random() - 0.5, 0.2, Math.random() - 0.5);
    }
    rpgEffectDirection.normalize();

    if (rpgGoreBurstsInWindow < RPG_MAX_GORE_BURSTS_PER_WINDOW) {
      spawnRPGGoreBurst(target.position, explosionPosition, target.type);
      rpgGoreBurstsInWindow += 1;
    }

    if (
      target.type === "zombie"
      && rpgZombieSplashesInWindow < RPG_MAX_ZOMBIE_SPLASHES_PER_WINDOW
    ) {
      spawnZombieExplosion(target.position);
      rpgZombieSplashesInWindow += 1;
    }
  }

  function resetExplosionDamage() {
    [
      ...state.zombies,
      ...state.modelZombies,
      ...crows,
      ...cows,
      ...worms,
    ].forEach((owner) => {
      delete owner.rpgHealth;
    });
  }

  function flashCrosshair() {
    crosshair.classList.add("laser-fired");
    window.setTimeout(() => crosshair.classList.remove("laser-fired"), 90);
  }

  function findWeaponHit(origin, direction, weapon) {
    const targets = collectTargets(weapon.radiusScale, weapon.melee);
    if (weapon.melee) {
      return findKnifeHit(targets, direction, weapon);
    }

    const raycaster = new THREE.Raycaster(origin, direction, 0, weapon.range);
    raycaster.camera = camera;
    const intersections = raycaster.intersectObjects(
      targets.map((target) => target.targetObject),
      false,
    );
    if (
      intersections.length > 0
      && hasLineOfSight(origin, direction, intersections[0].distance)
    ) {
      const target = targets.find(
        (entry) => entry.targetObject === intersections[0].object,
      );
      return {
        targetObject: intersections[0].object,
        targetType: target.targetType,
        distance: intersections[0].distance,
      };
    }

    let best = null;
    for (const target of targets) {
      const toTarget = target.aimPosition.clone().sub(origin);
      const projectedDistance = toTarget.dot(direction);
      if (projectedDistance <= 0 || projectedDistance > weapon.range) continue;

      const closestPoint = origin
        .clone()
        .add(direction.clone().multiplyScalar(projectedDistance));
      const missDistance = closestPoint.distanceTo(target.aimPosition);
      if (
        missDistance > target.radius
        || !hasLineOfSight(origin, direction, projectedDistance)
      ) {
        continue;
      }
      if (!best || missDistance < best.missDistance) {
        best = {
          targetObject: target.targetObject,
          targetType: target.targetType,
          distance: projectedDistance,
          missDistance,
        };
      }
    }
    return best;
  }

  function collectTargets(radiusScale, knifeActive) {
    const visibleZombies = state.zombies.filter(
      (zombie) => zombie.group.visible,
    );
    const visibleModelZombies = state.modelZombies.filter(
      (zombie) => zombie.group.visible,
    );
    const activeCrows = knifeActive
      ? []
      : crows.filter((crow) => crow.sprite.visible);
    const activeCows = cows.filter((cow) => cow.sprite.visible);
    const targets = [
      ...visibleZombies.map((zombie) => ({
        targetObject: zombie.sprite,
        targetType: "zombie",
        owner: zombie,
        radius: LASER_HIT_RADIUS * radiusScale,
        aimPosition: zombie.group.position.clone().setY(1.5),
      })),
      ...visibleModelZombies.map((zombie) => ({
        targetObject: zombie.targetObject,
        targetType: "modelZombie",
        owner: zombie,
        radius: 0.9 * radiusScale,
        aimPosition: zombie.group.position.clone().setY(1.45),
      })),
      ...activeCrows.map((crow) => ({
        targetObject: crow.sprite,
        targetType: "crow",
        owner: crow,
        radius: (crow.perched ? 0.55 : 0.85) * radiusScale,
        aimPosition: crow.sprite.position.clone(),
      })),
      ...activeCows.map((cow) => ({
        targetObject: cow.sprite,
        targetType: "cow",
        owner: cow,
        radius: 1.35 * radiusScale,
        aimPosition: cow.sprite.position.clone(),
      })),
    ];

    targets.forEach((target) => {
      target.targetObject.userData.laserTargetType = target.targetType;
      target.targetObject.userData.laserOwner = target.owner;
    });
    return targets;
  }

  function findKnifeHit(targets, direction, weapon) {
    const swingDirection = direction.clone();
    swingDirection.y = 0;
    if (swingDirection.lengthSq() < 0.001) {
      swingDirection.set(
        -Math.sin(state.yaw),
        0,
        -Math.cos(state.yaw),
      );
    }
    swingDirection.normalize();

    let best = null;
    for (const target of targets) {
      const toTarget = target.aimPosition.clone().sub(state.player);
      toTarget.y = 0;
      const distance = toTarget.length();
      if (
        distance < 0.001
        || distance > weapon.range + target.radius * 0.55
      ) {
        continue;
      }

      const facing = toTarget.clone().normalize().dot(swingDirection);
      if (facing < 0.2) continue;
      if (
        !hasLineOfSight(
          state.player,
          swingDirection,
          Math.max(0.4, distance),
        )
      ) {
        continue;
      }

      const score = distance - facing * 0.8;
      if (!best || score < best.score) {
        best = {
          targetObject: target.targetObject,
          targetType: target.targetType,
          distance: Math.max(0.6, distance),
          score,
        };
      }
    }
    return best;
  }

  function hasLineOfSight(origin, direction, targetDistance) {
    if (state.theme === "forest") {
      return !forestTreeColliders.some((tree) => {
        const treePosition = tree.position.clone().setY(origin.y);
        const toTree = treePosition.clone().sub(origin);
        const projectedDistance = toTree.dot(direction);
        if (
          projectedDistance <= 0.2
          || projectedDistance >= targetDistance
        ) {
          return false;
        }
        const closestPoint = origin
          .clone()
          .add(direction.clone().multiplyScalar(projectedDistance));
        return closestPoint.distanceTo(treePosition) < tree.radius * 0.72;
      });
    }

    const wallRaycaster = new THREE.Raycaster(
      origin,
      direction,
      0.15,
      targetDistance,
    );
    return wallRaycaster.intersectObjects(wallMeshes, false).length === 0;
  }

  function resolveHit(hit, weapon, direction) {
    const hitPosition = getTargetPosition(hit);
    hitPosition.y = Math.max(0.55, hitPosition.y);

    if (weapon.melee && hit.targetType === "modelZombie") {
      severModelZombie(hit, hitPosition, direction);
    } else if (
      weapon.melee
      && ["zombie", "cow"].includes(hit.targetType)
    ) {
      severTarget(hit, hitPosition, direction);
    } else {
      spawnZombieExplosion(hitPosition);
    }

    if (
      hit.targetType === "zombie"
      || hit.targetType === "modelZombie"
    ) {
      const owner = hit.targetObject.userData.laserOwner;
      owner.hurtFlash = 0.12;
      owner.group.visible = false;
    } else {
      hit.targetObject.visible = false;
      if (hit.targetType === "crow") {
        const owner = hit.targetObject.userData.laserOwner;
        owner.attackTime = 0;
        owner.attackCooldown = Number.POSITIVE_INFINITY;
      }
    }
    showDamageSplash();
  }

  function getTargetPosition(hit) {
    if (
      hit.targetType === "zombie"
      || hit.targetType === "modelZombie"
    ) {
      return hit.targetObject.userData.laserOwner.group.position
        .clone()
        .setY(1.25);
    }
    return hit.targetObject.position.clone();
  }

  return {
    fireWeapon,
    getCurrentWeaponConfig,
    getTargetPosition,
    getExplosionTargets,
    applyExplosionDamage,
    resetExplosionDamage,
  };
}
