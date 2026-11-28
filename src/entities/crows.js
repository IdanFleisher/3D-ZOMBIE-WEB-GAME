import * as THREE from "three";

const PERCHED_CROW_STARTS = [
  [9, 24, 5.6, 0.52],
  [24, 29, 5.2, 0.46],
  [38, 22, 5.8, 0.5],
];

const FLYING_CROW_COUNT = 7;

export function createCrowSystem({
  state,
  scene,
  camera,
  forestObjects,
  showDamageSplash,
  onCrowSwoop,
}) {
  const crows = [];
  const swoopTarget = new THREE.Vector3();
  const textureLoader = new THREE.TextureLoader();
  const perchedTexture = textureLoader.load("./assets/crow.png");
  const flyingTexture = textureLoader.load("./assets/crow-flying.png");
  perchedTexture.colorSpace = THREE.SRGBColorSpace;
  flyingTexture.colorSpace = THREE.SRGBColorSpace;

  function buildCrows() {
    const perchedMaterial = new THREE.SpriteMaterial({
      map: perchedTexture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });
    const flyingMaterial = new THREE.SpriteMaterial({
      map: flyingTexture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });

    PERCHED_CROW_STARTS.forEach(([x, z, y, scale], index) => {
      const sprite = new THREE.Sprite(perchedMaterial.clone());
      sprite.position.set(x + 0.45, y, z - 0.25);
      sprite.scale.set(scale * 1.45, scale, 1);
      sprite.visible = false;
      scene.add(sprite);
      forestObjects.push(sprite);
      crows.push({
        sprite,
        perched: true,
        phase: index,
        baseY: sprite.position.y,
      });
    });

    for (let index = 0; index < FLYING_CROW_COUNT; index += 1) {
      const sprite = new THREE.Sprite(flyingMaterial.clone());
      sprite.scale.set(1.25, 0.68, 1);
      sprite.visible = false;
      scene.add(sprite);
      forestObjects.push(sprite);
      crows.push({
        sprite,
        perched: false,
        center: new THREE.Vector3(
          12 + index * 7,
          6.6 + (index % 3) * 0.9,
          10 + (index * 9) % 35,
        ),
        radiusX: 4.5 + (index % 3),
        radiusZ: 3.2 + (index % 4) * 0.7,
        speed: 0.35 + index * 0.035,
        phase: index * 1.4,
        attackCooldown: 1.5 + index * 0.45,
        attackTime: 0,
      });
    }
  }

  function resetCrows() {
    crows.forEach((crow, index) => {
      crow.attackCooldown = 1.5 + index * 0.35;
      crow.attackTime = 0;
    });
  }

  function updateCrows(dt, time) {
    crows.forEach((crow) => {
      if (!crow.sprite.visible) return;
      if (crow.perched) {
        crow.sprite.material.rotation = Math.sin(time * 1.3 + crow.phase) * 0.035;
        crow.sprite.position.y = crow.baseY + Math.sin(time * 2.4 + crow.phase) * 0.025;
        crow.sprite.lookAt(camera.position);
        return;
      }

      crow.attackCooldown -= dt * state.bloodMoon.crowCooldownMultiplier;
      if (crow.attackCooldown <= 0 && crow.attackTime <= 0) {
        crow.attackTime = 2.2;
        onCrowSwoop(crow.sprite.position);
        crow.attackCooldown = state.bloodMoon.active
          ? 3.6 + Math.random() * 3
          : 7.5 + Math.random() * 6;
      }

      const angle = time * crow.speed + crow.phase;
      if (crow.attackTime > 0) {
        crow.attackTime -= dt;
        const attackProgress = 1 - crow.attackTime / 2.2;
        const swoop = Math.sin(attackProgress * Math.PI);
        swoopTarget.set(state.player.x, 2.2 + swoop * 2.5, state.player.z);
        crow.sprite.position.lerp(swoopTarget, 0.04 + swoop * 0.07);
        if (crow.sprite.position.distanceTo(state.player) < 1.8) {
          showDamageSplash();
        }
      } else {
        crow.sprite.position.set(
          crow.center.x + Math.cos(angle) * crow.radiusX,
          crow.center.y + Math.sin(angle * 2.1) * 0.45,
          crow.center.z + Math.sin(angle) * crow.radiusZ,
        );
      }

      crow.sprite.scale.y = 0.58 + Math.abs(Math.sin(time * 9 + crow.phase)) * 0.18;
      crow.sprite.material.rotation = Math.sin(time * 4 + crow.phase) * 0.12;
      crow.sprite.lookAt(camera.position);
    });
  }

  return {
    crows,
    buildCrows,
    resetCrows,
    updateCrows,
  };
}
