import * as THREE from "three";

const BLOOD_DROPLET_COUNT = 96;
const RPG_GORE_CHUNK_COUNT = 28;
const RPG_BLOOD_SPECK_COUNT = 48;
const RPG_MAX_CHUNKS_PER_BURST = 4;
const RPG_MAX_BLOOD_SPECKS_PER_BURST = 5;

export function createEffectsSystem({
  scene,
  camera,
}) {
  const activeEffects = [];
  const bloodPools = [];
  const bloodDropletPool = [];
  const rpgGorePool = [];
  const rpgBloodSpeckPool = [];
  const bloodBurstTexture = createBloodBurstTexture();
  const bloodPoolTexture = createBloodPoolTexture();
  const blastDirection = new THREE.Vector3();
  const randomDirection = new THREE.Vector3();

  function buildEffects() {
    const geometry = new THREE.SphereGeometry(1, 6, 4);
    for (let index = 0; index < BLOOD_DROPLET_COUNT; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: index % 3 === 0 ? 0x35080c : 0xb91024,
        transparent: true,
        opacity: 0.95,
      });
      const droplet = new THREE.Mesh(geometry, material);
      droplet.visible = false;
      droplet.userData.pooledEffect = true;
      droplet.userData.poolType = "blood-droplet";
      droplet.velocity = new THREE.Vector3();
      scene.add(droplet);
      bloodDropletPool.push(droplet);
    }

    const goreGeometry = new THREE.DodecahedronGeometry(1, 0);
    for (let index = 0; index < RPG_GORE_CHUNK_COUNT; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: index % 3 === 0 ? 0x5a1f12 : 0x2f120d,
        transparent: true,
        opacity: 1,
      });
      const chunk = new THREE.Mesh(goreGeometry, material);
      chunk.visible = false;
      chunk.userData.pooledEffect = true;
      chunk.userData.poolType = "rpg-gore";
      chunk.velocity = new THREE.Vector3();
      chunk.spin = new THREE.Vector3();
      scene.add(chunk);
      rpgGorePool.push(chunk);
    }

    const bloodSpeckGeometry = new THREE.BoxGeometry(1, 1, 1);
    for (let index = 0; index < RPG_BLOOD_SPECK_COUNT; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: index % 4 === 0 ? 0x3d0208 : 0xa60718,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const speck = new THREE.Mesh(bloodSpeckGeometry, material);
      speck.visible = false;
      speck.userData.pooledEffect = true;
      speck.userData.poolType = "rpg-blood-speck";
      speck.velocity = new THREE.Vector3();
      scene.add(speck);
      rpgBloodSpeckPool.push(speck);
    }
  }

  function addEffect(effect) {
    activeEffects.push(effect);
  }

  function spawnZombieExplosion(position) {
    const splashMaterial = new THREE.SpriteMaterial({
      map: bloodBurstTexture,
      color: 0xff3042,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const splash = new THREE.Sprite(splashMaterial);
    splash.position.copy(position);
    splash.scale.set(1.8, 1.8, 1);
    scene.add(splash);
    addEffect({
      object: splash,
      age: 0,
      life: 0.32,
      type: "splash",
    });
    spawnBloodPool(position);

    for (let index = 0; index < 30; index += 1) {
      const droplet = acquireBloodDroplet();
      if (!droplet) break;
      const radius = 0.035 + Math.random() * 0.055;
      droplet.scale.setScalar(radius);
      droplet.position.copy(position);
      droplet.velocity.set(
        (Math.random() - 0.5) * 6.5,
        Math.random() * 3.6 + 0.4,
        (Math.random() - 0.5) * 6.5,
      );
      addEffect({
        object: droplet,
        age: 0,
        life: 0.75 + Math.random() * 0.45,
        type: "droplet",
        pooled: true,
      });
    }
  }

  function severTarget(hit, position, direction) {
    const target = hit.targetObject;
    const owner = target.userData.laserOwner;
    const worldPosition = getTargetPosition(hit);
    const baseScale = target.scale.clone();
    const typeScale = hit.targetType === "worm" ? 0.72 : 1;
    const upperLift = hit.targetType === "worm" ? 0.26 : 0.68;
    const lowerLift = hit.targetType === "worm" ? -0.12 : -0.32;
    const map = target.material.map;
    const tint = target.material.color?.getHex() ?? 0xffffff;
    const upperMaterial = createCroppedSpriteMaterial(map, tint, 0.5);
    const lowerMaterial = createCroppedSpriteMaterial(map, tint, 0);
    const upper = new THREE.Sprite(upperMaterial);
    const lower = new THREE.Sprite(lowerMaterial);
    upper.userData.disposeMapSource = upperMaterial.map.source;
    lower.userData.disposeMapSource = lowerMaterial.map.source;

    upper.position.copy(worldPosition).add(new THREE.Vector3(0, upperLift, 0));
    lower.position.copy(worldPosition).add(new THREE.Vector3(0, lowerLift, 0));
    upper.scale.set(baseScale.x * typeScale, baseScale.y * 0.52 * typeScale, 1);
    lower.scale.set(baseScale.x * typeScale, baseScale.y * 0.52 * typeScale, 1);
    upper.material.rotation = -0.45 + Math.random() * 0.9;
    lower.material.rotation = -0.12 + Math.random() * 0.24;
    upper.velocity = direction.clone().multiplyScalar(1.8).add(
      new THREE.Vector3(
        (Math.random() - 0.5) * 1.5,
        2.4 + Math.random() * 1.3,
        (Math.random() - 0.5) * 1.5,
      ),
    );

    scene.add(lower, upper);
    addEffect({
      object: lower,
      age: 0,
      life: 10,
      type: "severed-lower",
    });
    addEffect({
      object: upper,
      age: 0,
      life: 3.8,
      type: "severed-upper",
    });

    spawnZombieExplosion(position);
    spawnBloodPool(position, 1.75);
    if (hit.targetType === "cow") {
      owner.grazeTimer = Number.POSITIVE_INFINITY;
      owner.walkTimer = Number.POSITIVE_INFINITY;
    }
  }

  function spawnBloodPool(position, scaleMultiplier = 1) {
    const material = new THREE.MeshBasicMaterial({
      map: bloodPoolTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    pool.rotation.x = -Math.PI / 2;
    pool.rotation.z = Math.random() * Math.PI * 2;
    pool.position.set(position.x, 0.018, position.z);
    const size = 1.2 + Math.random() * 0.75;
    pool.scale.set(
      size * 1.35 * scaleMultiplier,
      size * scaleMultiplier,
      1,
    );
    scene.add(pool);
    bloodPools.push(pool);
  }

  function spawnRPGGoreBurst(position, blastCenter, targetType = "zombie") {
    blastDirection.copy(position).sub(blastCenter);
    blastDirection.y = 0;
    if (blastDirection.lengthSq() < 0.0001) {
      blastDirection.set(
        Math.random() - 0.5,
        0,
        Math.random() - 0.5,
      );
    }
    blastDirection.normalize();

    const chunkCount = targetType === "crow"
      ? 2
      : 3 + Math.floor(Math.random() * (RPG_MAX_CHUNKS_PER_BURST - 2));
    const speckCount = targetType === "crow"
      ? 3
      : RPG_MAX_BLOOD_SPECKS_PER_BURST;

    for (let index = 0; index < chunkCount; index += 1) {
      const chunk = acquireRPGGoreChunk();
      if (!chunk) break;
      randomDirection.set(
        blastDirection.x + (Math.random() - 0.5) * 0.9,
        0.65 + Math.random() * 0.85,
        blastDirection.z + (Math.random() - 0.5) * 0.9,
      ).normalize();
      chunk.position.copy(position);
      chunk.position.y = Math.max(0.35, position.y + (Math.random() - 0.5) * 0.55);
      chunk.scale.setScalar(0.08 + Math.random() * 0.08);
      chunk.material.color.setHex(index % 3 === 0 ? 0x6b2118 : 0x2f120d);
      chunk.material.opacity = 1;
      chunk.velocity.copy(randomDirection).multiplyScalar(2.8 + Math.random() * 2.4);
      chunk.spin.set(
        (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 8,
      );
      addEffect({
        object: chunk,
        age: 0,
        life: 1.0 + Math.random() * 0.45,
        type: "rpg-gore",
        pooled: true,
      });
    }

    for (let index = 0; index < speckCount; index += 1) {
      const speck = acquireRPGBloodSpeck();
      if (!speck) break;
      randomDirection.set(
        blastDirection.x + (Math.random() - 0.5) * 1.5,
        0.25 + Math.random() * 0.9,
        blastDirection.z + (Math.random() - 0.5) * 1.5,
      ).normalize();
      speck.position.copy(position);
      speck.position.y = Math.max(0.28, position.y + Math.random() * 0.45);
      speck.scale.setScalar(0.035 + Math.random() * 0.035);
      speck.material.color.setHex(index % 4 === 0 ? 0x3d0208 : 0xb70819);
      speck.material.opacity = 0.95;
      speck.velocity.copy(randomDirection).multiplyScalar(3.5 + Math.random() * 3.2);
      addEffect({
        object: speck,
        age: 0,
        life: 0.38 + Math.random() * 0.22,
        type: "rpg-blood-speck",
        pooled: true,
      });
    }

    spawnBloodPool(position, targetType === "crow" ? 0.7 : 1.25);
  }

  function updateEffects(dt) {
    for (let index = activeEffects.length - 1; index >= 0; index -= 1) {
      const effect = activeEffects[index];
      effect.age += dt;
      const progress = effect.age / effect.life;

      if (effect.type === "severed-upper") {
        effect.object.velocity.y -= 7.5 * dt;
        effect.object.position.addScaledVector(effect.object.velocity, dt);
        effect.object.material.rotation += dt * 4.8;
        effect.object.lookAt(camera.position);
        if (effect.object.position.y < 0.28) {
          effect.object.position.y = 0.28;
          effect.object.velocity.multiplyScalar(0.22);
        }
        effect.object.material.opacity = Math.max(
          0,
          1 - Math.max(0, progress - 0.72) / 0.28,
        );
      } else if (effect.type === "severed-lower") {
        effect.object.lookAt(camera.position);
        effect.object.material.opacity = Math.max(
          0,
          1 - Math.max(0, progress - 0.82) / 0.18,
        );
      } else if (effect.type === "model-severed-upper") {
        effect.object.userData.velocity.y -= 7.5 * dt;
        effect.object.position.addScaledVector(
          effect.object.userData.velocity,
          dt,
        );
        effect.object.rotation.x += effect.object.userData.spin.x * dt;
        effect.object.rotation.y += effect.object.userData.spin.y * dt;
        effect.object.rotation.z += effect.object.userData.spin.z * dt;
        if (effect.object.position.y < 0.08) {
          effect.object.position.y = 0.08;
          effect.object.userData.velocity.multiplyScalar(0.2);
        }
        setEffectObjectOpacity(
          effect.object,
          Math.max(0, 1 - Math.max(0, progress - 0.48) / 0.52),
        );
      } else if (effect.type === "model-severed-lower") {
        const collapse = Math.min(1, effect.age / 0.7);
        effect.object.rotation.x = collapse
          * 1.18
          * effect.object.userData.fallDirection;
        effect.object.position.y = Math.max(-0.42, -collapse * 0.42);
        setEffectObjectOpacity(
          effect.object,
          Math.max(0, 1 - Math.max(0, progress - 0.5) / 0.5),
        );
      } else if (effect.type === "droplet") {
        effect.object.velocity.y -= 7.5 * dt;
        effect.object.position.addScaledVector(effect.object.velocity, dt);
        effect.object.rotation.x += dt * 10;
        effect.object.rotation.y += dt * 7;
        if (effect.object.position.y < 0.08) {
          effect.object.position.y = 0.08;
          effect.object.velocity.multiplyScalar(0.18);
        }
        effect.object.material.opacity = 1 - progress;
      } else if (effect.type === "rpg-gore") {
        effect.object.velocity.y -= 6.8 * dt;
        effect.object.position.addScaledVector(effect.object.velocity, dt);
        effect.object.rotation.x += effect.object.spin.x * dt;
        effect.object.rotation.y += effect.object.spin.y * dt;
        effect.object.rotation.z += effect.object.spin.z * dt;
        if (effect.object.position.y < 0.08) {
          effect.object.position.y = 0.08;
          effect.object.velocity.multiplyScalar(0.2);
          effect.object.spin.multiplyScalar(0.35);
        }
        effect.object.material.opacity = Math.max(
          0,
          1 - Math.max(0, progress - 0.58) / 0.42,
        );
      } else if (effect.type === "rpg-blood-speck") {
        effect.object.velocity.y -= 8.5 * dt;
        effect.object.position.addScaledVector(effect.object.velocity, dt);
        effect.object.rotation.x += dt * 9;
        effect.object.rotation.y += dt * 7;
        effect.object.material.opacity = Math.max(0, 1 - progress);
      } else {
        effect.object.lookAt(camera.position);
        effect.object.scale.setScalar(1.2 + progress * 2.8);
        effect.object.material.opacity = 0.9 * (1 - progress);
      }

      if (effect.age < effect.life) continue;
      if (effect.pooled) {
        releasePooledEffect(effect);
      } else {
        scene.remove(effect.object);
        disposeEffectObject(effect.object);
      }
      activeEffects.splice(index, 1);
    }
  }

  function clearEffects() {
    activeEffects.splice(0).forEach((effect) => {
      if (effect.pooled) {
        releasePooledEffect(effect);
      } else {
        scene.remove(effect.object);
        disposeEffectObject(effect.object);
      }
    });
    bloodPools.splice(0).forEach((pool) => {
      scene.remove(pool);
      pool.geometry.dispose();
      pool.material.dispose();
    });
  }

  function acquireBloodDroplet() {
    const droplet = bloodDropletPool.find((entry) => !entry.visible);
    if (!droplet) return null;
    droplet.visible = true;
    droplet.material.opacity = 0.95;
    droplet.rotation.set(0, 0, 0);
    return droplet;
  }

  function acquireRPGGoreChunk() {
    const chunk = rpgGorePool.find((entry) => !entry.visible);
    if (!chunk) return null;
    chunk.visible = true;
    chunk.material.opacity = 1;
    chunk.rotation.set(0, 0, 0);
    return chunk;
  }

  function acquireRPGBloodSpeck() {
    const speck = rpgBloodSpeckPool.find((entry) => !entry.visible);
    if (!speck) return null;
    speck.visible = true;
    speck.material.opacity = 1;
    speck.rotation.set(0, 0, 0);
    return speck;
  }

  function releasePooledEffect(effect) {
    const object = effect.object;
    object.visible = false;
    if (object.userData.poolType === "blood-droplet") {
      object.material.opacity = 0.95;
      object.velocity.set(0, 0, 0);
      return;
    }
    if (
      object.userData.poolType === "rpg-gore"
      || object.userData.poolType === "rpg-blood-speck"
    ) {
      object.material.opacity = 1;
      object.velocity.set(0, 0, 0);
      object.spin?.set?.(0, 0, 0);
      return;
    }
    const pair = object.userData.severPair;
    if (pair) pair.activeHalves = Math.max(0, pair.activeHalves - 1);
    setEffectObjectOpacity(object, 1);
  }

  function setEffectObjectOpacity(object, opacity) {
    const materials = object.userData.effectMaterials ?? [];
    materials.forEach((material) => {
      material.transparent = true;
      material.opacity = opacity;
    });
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

  function createCroppedSpriteMaterial(map, color, offsetY) {
    const croppedMap = map.clone();
    croppedMap.repeat.set(1, 0.5);
    croppedMap.offset.set(0, offsetY);
    croppedMap.needsUpdate = true;
    return new THREE.SpriteMaterial({
      map: croppedMap,
      color,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });
  }

  function disposeEffectObject(object) {
    if (object.userData.effectMaterials) {
      object.userData.effectMaterials.forEach((material) => material.dispose());
      object.traverse((child) => {
        if (child.userData.disposeGeometry) child.geometry?.dispose();
      });
      return;
    }
    object.geometry?.dispose();
    disposeEffectMaterial(object);
  }

  function disposeEffectMaterial(object) {
    if (!object.material) return;
    if (
      object.material.map
      && object.userData.disposeMapSource
      && object.material.map.source === object.userData.disposeMapSource
    ) {
      object.material.map.dispose();
    }
    object.material.dispose();
  }

  function createBloodBurstTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, 256, 256);
    context.translate(128, 128);
    for (let index = 0; index < 46; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const distance = 12 + Math.random() * 72;
      const radius = 5 + Math.random() * 18;
      context.beginPath();
      context.fillStyle = index % 4 === 0
        ? "rgba(80, 0, 10, 0.78)"
        : "rgba(180, 5, 24, 0.76)";
      context.ellipse(
        Math.cos(angle) * distance,
        Math.sin(angle) * distance,
        radius * (1.2 + Math.random()),
        radius * (0.45 + Math.random() * 0.8),
        angle,
        0,
        Math.PI * 2,
      );
      context.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function createBloodPoolTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, 256, 256);
    context.translate(128, 128);
    for (let index = 0; index < 32; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Math.random() * 48;
      const radius = 18 + Math.random() * 34;
      context.beginPath();
      context.fillStyle = index % 5 === 0
        ? "rgba(65, 0, 7, 0.82)"
        : "rgba(126, 2, 15, 0.74)";
      context.ellipse(
        Math.cos(angle) * distance,
        Math.sin(angle) * distance,
        radius * (1.1 + Math.random()),
        radius * (0.5 + Math.random() * 0.85),
        angle,
        0,
        Math.PI * 2,
      );
      context.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  return {
    buildEffects,
    addEffect,
    spawnZombieExplosion,
    severTarget,
    spawnBloodPool,
    spawnRPGGoreBurst,
    updateEffects,
    clearEffects,
    setEffectObjectOpacity,
  };
}
