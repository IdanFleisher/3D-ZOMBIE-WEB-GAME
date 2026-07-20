import * as THREE from "three";

const COW_STARTS = [
  [8, 17, 0.95, 0, 0x7a4a2d],
  [18, 39, 1.05, 1.3, 0x44403a],
  [30, 10, 0.9, 2.1, 0x8b5633],
  [43, 37, 1.0, 3.2, 0x3f3b35],
  [54, 24, 0.85, 4.4, 0x9a6138],
  [36, 45, 0.92, 5.1, 0x49443d],
];

export function createCowSystem({
  scene,
  camera,
  forestObjects,
  findOpenForestSpot,
  isForestBlocked,
}) {
  const cows = [];
  const turnAxis = new THREE.Vector3(0, 1, 0);
  const textureLoader = new THREE.TextureLoader();
  const cowTexture = textureLoader.load("./assets/cow.png");
  cowTexture.colorSpace = THREE.SRGBColorSpace;

  function buildCows() {
    const material = new THREE.SpriteMaterial({
      map: cowTexture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });

    COW_STARTS.forEach(([x, z, scale, phase, color], index) => {
      const sprite = new THREE.Sprite(material.clone());
      const spot = findOpenForestSpot(x, z, 1.25, phase);
      sprite.material.color.setHex(color);
      sprite.position.set(spot.x, 1.0, spot.z);
      sprite.scale.set(3.3 * scale, 2.05 * scale, 1);
      sprite.visible = false;
      scene.add(sprite);
      forestObjects.push(sprite);
      cows.push({
        sprite,
        baseScale: new THREE.Vector3(3.3 * scale, 2.05 * scale, 1),
        home: new THREE.Vector3(spot.x, 1.0, spot.z),
        direction: new THREE.Vector3(Math.cos(phase), 0, Math.sin(phase)).normalize(),
        phase,
        speed: 0.32 + index * 0.025,
        grazeTimer: 2.5 + (index % 3) * 1.2,
        walkTimer: 3.0 + (index % 4) * 0.8,
      });
    });
  }

  function resetCows() {
    cows.forEach((cow) => {
      cow.sprite.position.copy(cow.home);
      cow.sprite.scale.copy(cow.baseScale);
      cow.grazeTimer = 1.5 + Math.random() * 3.5;
      cow.walkTimer = 2.6 + Math.random() * 4.5;
    });
  }

  function updateCows(dt, time) {
    cows.forEach((cow) => {
      if (!cow.sprite.visible) return;
      cow.grazeTimer -= dt;
      const grazing = cow.grazeTimer > 0;
      if (!grazing) {
        cow.walkTimer -= dt;
        const nextX = cow.sprite.position.x + cow.direction.x * cow.speed * dt;
        const nextZ = cow.sprite.position.z + cow.direction.z * cow.speed * dt;
        if (isForestBlocked(nextX, nextZ, 1.15) || cow.walkTimer <= 0) {
          const turn = 1.2 + Math.random() * 2.3;
          cow.direction.applyAxisAngle(turnAxis, turn).normalize();
          cow.walkTimer = 2.4 + Math.random() * 4.2;
          cow.grazeTimer = Math.random() < 0.42 ? 1.6 + Math.random() * 3.2 : 0;
        } else {
          cow.sprite.position.x = nextX;
          cow.sprite.position.z = nextZ;
        }
      } else if (cow.grazeTimer <= dt) {
        cow.walkTimer = 2.6 + Math.random() * 4.5;
      }
      cow.sprite.position.y = 1.0
        + Math.sin(time * 2.1 + cow.phase) * (grazing ? 0.025 : 0.055);
      cow.sprite.scale.y = cow.baseScale.y * (grazing ? 0.94 : 1.0)
        + Math.sin(time * 4.2 + cow.phase) * 0.035;
      cow.sprite.material.rotation = Math.sin(time * 1.8 + cow.phase)
        * (grazing ? 0.015 : 0.045);
      cow.sprite.lookAt(camera.position);
    });
  }

  return {
    cows,
    buildCows,
    resetCows,
    updateCows,
  };
}
