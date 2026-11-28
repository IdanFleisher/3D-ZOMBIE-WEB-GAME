import * as THREE from "three";

const ROCKET_SPEED = 28;
const ROCKET_LIFETIME = 3.2;
const BLAST_RADIUS = 7.0;
const INNER_KILL_RADIUS = 3.6;
const MAX_DAMAGE = 260;
const RELOAD_DURATION = 1.65;
const SMOKE_POOL_SIZE = 42;
const EXPLOSION_POOL_SIZE = 36;
const LIGHT_POOL_SIZE = 2;
const ROCKET_POOL_SIZE = 4;
const TRAIL_INTERVAL = 0.065;
const EXPLOSION_RING_PARTICLES = 20;
const EXPLOSION_EXTRA_PARTICLES = 8;
const EXPLOSION_SMOKE_PARTICLES = 8;
const FOREST_TREE_CHECK_MARGIN = ROCKET_SPEED * (1 / 30) + 2.2;
const GROUND_IMPACT_Y = 0.12;
const FORWARD_AXIS = new THREE.Vector3(0, 0, -1);

export function createRPGSystem({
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
  onExplosion,
}) {
  const activeRockets = [];
  const particles = [];
  const smokePool = [];
  const explosionPool = [];
  const lightPool = [];
  const rocketPool = [];
  const wallRaycaster = new THREE.Raycaster();
  const previousPosition = new THREE.Vector3();
  const nextPosition = new THREE.Vector3();
  const movement = new THREE.Vector3();
  const impactPosition = new THREE.Vector3();
  const segmentCenter = new THREE.Vector3();
  const closestPoint = new THREE.Vector3();
  const targetPosition = new THREE.Vector3();
  const treePosition = new THREE.Vector3();
  const toTree = new THREE.Vector3();
  const tailDirection = new THREE.Vector3();
  const particleVelocity = new THREE.Vector3();
  const particleDirection = new THREE.Vector3();
  const rocketDirection = new THREE.Vector3();
  const blastDelta = new THREE.Vector3();
  let heldRPG;
  let loadedRocket;

  function createRPG() {
    heldRPG = new THREE.Group();
    heldRPG.name = "held-rpg";

    const oliveMaterial = new THREE.MeshStandardMaterial({
      color: 0x3b4d32,
      metalness: 0.3,
      roughness: 0.6,
      envMap: environmentMap,
    });
    const darkMetalMaterial = new THREE.MeshStandardMaterial({
      color: 0x171b16,
      metalness: 0.48,
      roughness: 0.5,
      envMap: environmentMap,
    });
    const gripMaterial = new THREE.MeshStandardMaterial({
      color: 0x090b09,
      metalness: 0.08,
      roughness: 0.82,
    });

    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.16, 1.55, 20, 1, true),
      oliveMaterial,
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.z = -0.48;
    heldRPG.add(tube);

    const frontRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.145, 0.022, 8, 24),
      darkMetalMaterial,
    );
    frontRim.position.z = -1.26;
    heldRPG.add(frontRim);

    const rearRim = frontRim.clone();
    rearRim.position.z = 0.3;
    rearRim.scale.setScalar(1.08);
    heldRPG.add(rearRim);

    const shoulderRest = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.2, 0.18),
      oliveMaterial,
    );
    shoulderRest.position.set(0, 0.02, 0.38);
    shoulderRest.rotation.x = -0.12;
    heldRPG.add(shoulderRest);

    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.42, 0.18),
      gripMaterial,
    );
    grip.position.set(0.04, -0.28, -0.18);
    grip.rotation.x = -0.2;
    heldRPG.add(grip);

    const triggerGuard = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.012, 6, 16, Math.PI),
      darkMetalMaterial,
    );
    triggerGuard.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    triggerGuard.position.set(0.04, -0.12, -0.22);
    heldRPG.add(triggerGuard);

    addIronSight(heldRPG, -0.18, oliveMaterial, darkMetalMaterial);
    addIronSight(heldRPG, -0.92, oliveMaterial, darkMetalMaterial);

    loadedRocket = createRocketMesh(true);
    loadedRocket.position.set(0, 0, -1.03);
    loadedRocket.scale.setScalar(0.92);
    heldRPG.add(loadedRocket);

    heldRPG.position.set(0.53, -0.42, -0.88);
    heldRPG.rotation.set(-0.08, -0.17, -0.055);
    heldRPG.visible = false;
    return heldRPG;
  }

  function buildRPGPools() {
    if (smokePool.length > 0) return;
    const smokeGeometry = new THREE.IcosahedronGeometry(0.08, 0);
    for (let index = 0; index < SMOKE_POOL_SIZE; index += 1) {
      const particle = new THREE.Mesh(
        smokeGeometry,
        new THREE.MeshBasicMaterial({
          color: index % 4 === 0 ? 0xff6a20 : 0x73736f,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.NormalBlending,
        }),
      );
      particle.visible = false;
      scene.add(particle);
      smokePool.push(particle);
    }

    const explosionGeometry = new THREE.IcosahedronGeometry(0.11, 0);
    for (let index = 0; index < EXPLOSION_POOL_SIZE; index += 1) {
      const particle = new THREE.Mesh(
        explosionGeometry,
        new THREE.MeshBasicMaterial({
          color: index % 3 === 0 ? 0xffd35a : 0xff461f,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      particle.visible = false;
      scene.add(particle);
      explosionPool.push(particle);
    }

    for (let index = 0; index < LIGHT_POOL_SIZE; index += 1) {
      const light = new THREE.PointLight(0xff6a28, 0, 12, 2);
      light.visible = false;
      scene.add(light);
      lightPool.push({ light, age: 0, life: 0.28, active: false });
    }

    for (let index = 0; index < ROCKET_POOL_SIZE; index += 1) {
      const group = createRocketMesh(false);
      group.visible = false;
      scene.add(group);
      rocketPool.push({
        group,
        velocity: new THREE.Vector3(),
        age: 0,
        smokeTimer: 0,
        active: false,
      });
    }
  }

  function fireRPG(direction) {
    if (
      !heldRPG
      || !state.rpgLoaded
      || state.rpgAmmo <= 0
      || state.rpgReloadTimer > 0
    ) {
      return false;
    }

    const rocket = acquireRocket();
    if (!rocket) return false;

    state.rpgLoaded = false;
    state.rpgAmmo -= 1;
    state.rpgReloadTimer = RELOAD_DURATION;
    loadedRocket.visible = false;

    rocketDirection.copy(direction).normalize();
    rocket.velocity.copy(rocketDirection).multiplyScalar(ROCKET_SPEED);
    rocket.age = 0;
    rocket.smokeTimer = 0;
    getMuzzleWorldPosition(rocket.group.position);
    rocket.group.quaternion.setFromUnitVectors(
      FORWARD_AXIS,
      rocketDirection,
    );
    rocket.group.visible = true;
    activeRockets.push(rocket);
    return true;
  }

  function updateRPG(dt) {
    if (!heldRPG) return;
    heldRPG.visible = (
      state.running
      && state.currentWeapon === "rpg"
      && state.cameraMode === "first"
    );
    loadedRocket.visible = state.rpgLoaded && state.rpgAmmo > 0;

    if (state.rpgReloadTimer > 0) {
      state.rpgReloadTimer = Math.max(0, state.rpgReloadTimer - dt);
      if (state.rpgReloadTimer === 0 && state.rpgAmmo > 0) {
        state.rpgLoaded = true;
      }
    } else if (state.rpgAmmo > 0 && !state.rpgLoaded) {
      state.rpgLoaded = true;
    }
  }

  function updateRPGRockets(dt) {
    for (let index = activeRockets.length - 1; index >= 0; index -= 1) {
      const rocket = activeRockets[index];
      rocket.age += dt;
      rocket.smokeTimer -= dt;
      previousPosition.copy(rocket.group.position);
      movement.copy(rocket.velocity).multiplyScalar(dt);
      nextPosition.copy(previousPosition).add(movement);

      const hitImpact = findImpact(previousPosition, nextPosition, impactPosition);
      if (hitImpact || rocket.age >= ROCKET_LIFETIME) {
        detonateRPG(hitImpact ? impactPosition : nextPosition);
        releaseRocket(rocket);
        activeRockets.splice(index, 1);
        continue;
      }

      rocket.group.position.copy(nextPosition);
      rocket.group.rotation.z += dt * 4;
      if (rocket.smokeTimer <= 0) {
        spawnRocketTrail(rocket);
        rocket.smokeTimer = TRAIL_INTERVAL;
      }
    }

    updateParticles(dt);
    updateExplosionLights(dt);
  }

  function resetRPG() {
    activeRockets.splice(0).forEach(releaseRocket);
    particles.splice(0).forEach(releaseParticle);
    lightPool.forEach((entry) => {
      entry.active = false;
      entry.light.visible = false;
      entry.light.intensity = 0;
    });
    state.rpgAmmo = 3;
    state.rpgLoaded = true;
    state.rpgReloadTimer = 0;
    if (loadedRocket) loadedRocket.visible = true;
    if (heldRPG) heldRPG.visible = false;
  }

  function refillRPG() {
    state.rpgAmmo = 3;
    state.rpgLoaded = true;
    state.rpgReloadTimer = 0;
    if (loadedRocket) loadedRocket.visible = true;
  }

  function getMuzzleWorldPosition(target = new THREE.Vector3()) {
    if (!heldRPG) return camera.position.clone();
    heldRPG.updateMatrixWorld(true);
    return target.set(0, 0, -1.34).applyMatrix4(heldRPG.matrixWorld);
  }

  function findImpact(start, end, target) {
    movement.copy(end).sub(start);
    const distance = movement.length();
    if (distance <= 0.0001) return false;
    const direction = movement.normalize();

    if (findEnemyImpact(start, direction, distance, target)) return true;
    if (findGroundImpact(start, end, target)) return true;

    if (state.theme !== "forest") {
      wallRaycaster.set(start, direction);
      wallRaycaster.near = 0;
      wallRaycaster.far = distance + 0.1;
      const hit = wallRaycaster.intersectObjects(wallMeshes, false)[0];
      if (!hit?.point) return false;
      target.copy(hit.point);
      return true;
    }

    segmentCenter.copy(start).add(end).multiplyScalar(0.5);
    for (const tree of forestTreeColliders) {
      treePosition.copy(tree.position).setY(start.y);
      const broadRadius = tree.radius + FOREST_TREE_CHECK_MARGIN;
      const broadDx = Math.abs(treePosition.x - segmentCenter.x);
      const broadDz = Math.abs(treePosition.z - segmentCenter.z);
      if (broadDx > broadRadius || broadDz > broadRadius) continue;

      toTree.copy(treePosition).sub(start);
      const projected = THREE.MathUtils.clamp(toTree.dot(direction), 0, distance);
      closestPoint.copy(start).addScaledVector(direction, projected);
      const hitRadius = tree.radius * 0.78 + 0.16;
      if (closestPoint.distanceToSquared(treePosition) <= hitRadius * hitRadius) {
        target.copy(closestPoint);
        return true;
      }
    }
    return false;
  }

  function findEnemyImpact(start, direction, distance, target) {
    const targets = getExplosionTargets();
    for (const enemy of targets) {
      targetPosition.copy(enemy.position);
      toTree.copy(targetPosition).sub(start);
      const projected = THREE.MathUtils.clamp(toTree.dot(direction), 0, distance);
      closestPoint.copy(start).addScaledVector(direction, projected);
      const radius = enemy.impactRadius ?? 0.9;
      if (closestPoint.distanceToSquared(targetPosition) <= radius * radius) {
        target.copy(closestPoint);
        return true;
      }
    }
    return false;
  }

  function findGroundImpact(start, end, target) {
    if (start.y <= GROUND_IMPACT_Y) {
      target.copy(start);
      return true;
    }
    if (end.y > GROUND_IMPACT_Y || start.y === end.y) return false;
    const t = (start.y - GROUND_IMPACT_Y) / (start.y - end.y);
    target.lerpVectors(start, end, THREE.MathUtils.clamp(t, 0, 1));
    target.y = GROUND_IMPACT_Y;
    return true;
  }

  function detonateRPG(position) {
    onExplosion(position);
    spawnExplosionParticles(position);
    activateExplosionLight(position);

    const targets = getExplosionTargets();
    targets.forEach((target) => {
      const distance = getHorizontalDistance(target.position, position);
      if (distance > BLAST_RADIUS) return;
      const damage = distance <= INNER_KILL_RADIUS
        ? target.maxHealth + 1
        : MAX_DAMAGE * (1 - distance / BLAST_RADIUS);
      applyExplosionDamage(target, damage, position);
    });

    const playerDistance = getHorizontalDistance(state.player, position);
    if (playerDistance <= BLAST_RADIUS) {
      const damage = 92 * (1 - playerDistance / BLAST_RADIUS);
      state.health = Math.max(0, state.health - damage);
      showDamageSplash();
      if (state.health <= 0) {
        endGame("Caught in the Blast", "The RPG explosion was too close.");
      }
    }
  }

  function spawnRocketTrail(rocket) {
    tailDirection.copy(rocket.velocity).normalize().negate();
    for (let index = 0; index < 1; index += 1) {
      const particle = acquireParticle(smokePool);
      if (!particle) return;
      particle.position.copy(rocket.group.position).addScaledVector(tailDirection, 0.24);
      particle.position.x += (Math.random() - 0.5) * 0.08;
      particle.position.y += (Math.random() - 0.5) * 0.08;
      particle.position.z += (Math.random() - 0.5) * 0.08;
      particle.scale.setScalar(index === 0 ? 0.55 : 0.8);
      particle.material.color.setHex(index === 0 ? 0xff6a20 : 0x73736f);
      particle.material.opacity = index === 0 ? 0.82 : 0.42;
      particleVelocity.copy(tailDirection).multiplyScalar(0.7);
      particleVelocity.x += (Math.random() - 0.5) * 0.45;
      particleVelocity.y += 0.15 + Math.random() * 0.25;
      particleVelocity.z += (Math.random() - 0.5) * 0.45;
      particles.push({
        object: particle,
        velocity: particleVelocity.clone(),
        age: 0,
        life: index === 0 ? 0.24 : 0.8,
        expansion: index === 0 ? 2.2 : 1.45,
      });
    }
  }

  function spawnExplosionParticles(position) {
    const ringParticleCount = state.theme === "forest"
      ? 10
      : EXPLOSION_RING_PARTICLES;
    const extraParticleCount = state.theme === "forest"
      ? 4
      : EXPLOSION_EXTRA_PARTICLES;
    const smokeParticleCount = state.theme === "forest"
      ? 3
      : EXPLOSION_SMOKE_PARTICLES;
    const totalExplosionParticles = ringParticleCount + extraParticleCount;
    for (let index = 0; index < totalExplosionParticles; index += 1) {
      const particle = acquireParticle(explosionPool);
      if (!particle) break;
      const ringAngle = (index / ringParticleCount) * Math.PI * 2;
      if (index < ringParticleCount) {
        particleDirection.set(
          Math.cos(ringAngle),
          (Math.random() - 0.3) * 0.24,
          Math.sin(ringAngle),
        ).normalize();
      } else {
        particleDirection.set(
          Math.random() - 0.5,
          Math.random() * 0.8 - 0.1,
          Math.random() - 0.5,
        ).normalize();
      }
      particle.position.copy(position);
      particle.scale.setScalar(0.65 + Math.random() * 0.9);
      particle.material.color.setHex(index % 4 === 0 ? 0xffd35a : 0xff461f);
      particle.material.opacity = 0.95;
      particles.push({
        object: particle,
        velocity: particleDirection.clone().multiplyScalar(4.5 + Math.random() * 8),
        age: 0,
        life: 0.45 + Math.random() * 0.35,
        expansion: 2.4 + Math.random() * 2.8,
      });
    }

    for (let index = 0; index < smokeParticleCount; index += 1) {
      const smoke = acquireParticle(smokePool);
      if (!smoke) break;
      smoke.position.copy(position);
      smoke.scale.setScalar(1.2 + Math.random() * 1.2);
      smoke.material.color.setHex(0x3e3d39);
      smoke.material.opacity = 0.55;
      particles.push({
        object: smoke,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 3,
          1.2 + Math.random() * 2.8,
          (Math.random() - 0.5) * 3,
        ),
        age: 0,
        life: 1.1 + Math.random() * 0.7,
        expansion: 1.15,
      });
    }
  }

  function updateParticles(dt) {
    for (let index = particles.length - 1; index >= 0; index -= 1) {
      const particle = particles[index];
      particle.age += dt;
      const progress = particle.age / particle.life;
      particle.object.position.addScaledVector(particle.velocity, dt);
      particle.velocity.y += 0.22 * dt;
      particle.object.scale.multiplyScalar(1 + particle.expansion * dt);
      particle.object.material.opacity = Math.max(0, 1 - progress);
      if (progress >= 1) {
        releaseParticle(particle);
        particles.splice(index, 1);
      }
    }
  }

  function activateExplosionLight(position) {
    if (state.theme === "forest") return;
    const entry = lightPool.find((candidate) => !candidate.active) ?? lightPool[0];
    entry.active = true;
    entry.age = 0;
    entry.light.position.copy(position);
    entry.light.intensity = 7;
    entry.light.visible = true;
  }

  function updateExplosionLights(dt) {
    lightPool.forEach((entry) => {
      if (!entry.active) return;
      entry.age += dt;
      const progress = entry.age / entry.life;
      entry.light.intensity = 7 * Math.max(0, 1 - progress);
      if (progress >= 1) {
        entry.active = false;
        entry.light.visible = false;
      }
    });
  }

  function createRocketMesh(loaded) {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0x59634b,
      metalness: 0.42,
      roughness: 0.38,
      envMap: environmentMap,
    });
    const warheadMaterial = new THREE.MeshStandardMaterial({
      color: loaded ? 0x77734c : 0x665f39,
      metalness: 0.34,
      roughness: 0.44,
      envMap: environmentMap,
    });
    const exhaustMaterial = new THREE.MeshStandardMaterial({
      color: 0x171a16,
      metalness: 0.55,
      roughness: 0.4,
    });

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.09, 0.42, 14),
      bodyMaterial,
    );
    body.rotation.x = Math.PI / 2;
    body.position.z = 0.03;
    group.add(body);

    const warhead = new THREE.Mesh(
      new THREE.ConeGeometry(0.115, 0.3, 18),
      warheadMaterial,
    );
    warhead.rotation.x = -Math.PI / 2;
    warhead.position.z = -0.32;
    group.add(warhead);

    const exhaust = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.08, 0.12, 12),
      exhaustMaterial,
    );
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.z = 0.3;
    group.add(exhaust);

    for (let index = 0; index < 4; index += 1) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 0.13, 0.16),
        bodyMaterial,
      );
      fin.position.z = 0.22;
      fin.rotation.z = index * Math.PI / 2;
      group.add(fin);
    }
    return group;
  }

  function addIronSight(group, z, oliveMaterial, darkMetalMaterial) {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.04, 0.12),
      oliveMaterial,
    );
    base.position.set(0, 0.17, z);
    group.add(base);

    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.12, 0.025),
      darkMetalMaterial,
    );
    post.position.set(0, 0.24, z);
    group.add(post);
  }

  function acquireParticle(pool) {
    const particle = pool.find((entry) => !entry.visible);
    if (!particle) return null;
    particle.visible = true;
    return particle;
  }

  function releaseParticle(particle) {
    particle.object.visible = false;
    particle.object.material.opacity = 0;
    particle.object.scale.setScalar(1);
  }

  function acquireRocket() {
    const rocket = rocketPool.find((entry) => !entry.active);
    if (!rocket) return null;
    rocket.active = true;
    rocket.group.visible = true;
    return rocket;
  }

  function releaseRocket(rocket) {
    rocket.active = false;
    rocket.age = 0;
    rocket.smokeTimer = 0;
    rocket.velocity.set(0, 0, 0);
    rocket.group.visible = false;
  }

  function getHorizontalDistance(a, b) {
    blastDelta.copy(a).sub(b);
    blastDelta.y = 0;
    return blastDelta.length();
  }

  function disposeObject(root) {
    root.traverse((object) => {
      object.geometry?.dispose?.();
      if (Array.isArray(object.material)) {
        object.material.forEach((material) => material.dispose?.());
      } else {
        object.material?.dispose?.();
      }
    });
  }

  return {
    createRPG,
    buildRPGPools,
    fireRPG,
    updateRPG,
    updateRPGRockets,
    resetRPG,
    refillRPG,
    getMuzzleWorldPosition,
  };
}
