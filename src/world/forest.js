import * as THREE from "three";
import {
  BLOOD_MOON_BACKGROUND_COLOR,
  BLOOD_MOON_FOG_COLOR,
  FOREST_BACKGROUND_COLOR,
  FOREST_FOG_COLOR,
  FOREST_MAX_X,
  FOREST_MAX_Z,
  FOREST_MIN_X,
  FOREST_MIN_Z,
} from "../core/constants.js";

export function createForestSystem({
  state,
  scene,
  camera,
  floorMaterial,
  textureLoader,
}) {
  const forestObjects = [];
  const forestTreeColliders = [];
  const forestTrees = [];
  const leafMotes = [];
  const clouds = [];
  const bugClusters = [];
  const treeTexture = textureLoader.load("./assets/tree.png");
  treeTexture.colorSpace = THREE.SRGBColorSpace;
  const bugTexture = createBugTexture();
  const forestGroundTexture = createForestGroundTexture();
  const cloudTexture = createCloudTexture();
  const leafTexture = createSoftCircleTexture(
    "rgba(96, 151, 66, 0.82)",
    "rgba(96, 151, 66, 0)",
  );

  function buildForest({
    buildCrows,
    buildWorms,
    buildCows,
    buildAltars,
  }) {
    const treeMaterial = new THREE.SpriteMaterial({
      map: treeTexture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });
    const positions = createForestTreePositions();

    positions.forEach(([x, z, scale], index) => {
      const group = new THREE.Group();
      group.position.set(x, 0, z);

      const tree = new THREE.Sprite(treeMaterial.clone());
      tree.position.set(0, 3.6 * scale, 0);
      tree.scale.set(4.8 * scale, 7.2 * scale, 1);
      group.add(tree);

      const glow = new THREE.PointLight(0x6e32a8, 0.38, 9);
      glow.position.set(0, 3.2, 0);
      group.add(glow);

      group.visible = false;
      group.rotation.y = index * 0.41;
      scene.add(group);
      forestObjects.push(group);
      forestTrees.push({
        group,
        sprite: tree,
        baseY: tree.position.y,
        phase: index * 0.37,
      });
      forestTreeColliders.push({ position: group.position, radius: 1.0 * scale });
    });

    buildLeafMotes();
    buildGrass();
    buildCrows();
    buildClouds();
    buildWorms();
    buildCows();
    buildBugInfestations();
    buildAltars();
  }

  function updateForestAtmosphere(dt, time, {
    updateCrows,
    updateCows,
  }) {
    if (state.theme !== "forest") return;
    const moonIntensity = state.bloodMoon.intensity;
    scene.background.copy(FOREST_BACKGROUND_COLOR).lerp(
      BLOOD_MOON_BACKGROUND_COLOR,
      moonIntensity,
    );
    scene.fog.color.copy(FOREST_FOG_COLOR).lerp(BLOOD_MOON_FOG_COLOR, moonIntensity);
    scene.fog.density = THREE.MathUtils.lerp(0.026, 0.043, moonIntensity);
    floorMaterial.color.setRGB(
      THREE.MathUtils.lerp(0.106, 0.19, moonIntensity),
      THREE.MathUtils.lerp(0.231, 0.025, moonIntensity),
      THREE.MathUtils.lerp(0.125, 0.035, moonIntensity),
    );

    forestTrees.forEach((tree) => {
      tree.sprite.material.rotation = 0;
      tree.sprite.position.x = 0;
      tree.sprite.position.y = tree.baseY;
    });

    leafMotes.forEach((leaf) => {
      leaf.sprite.position.x = leaf.base.x + Math.sin(time * 1.4 + leaf.phase) * 0.16;
      leaf.sprite.position.y = leaf.base.y + Math.sin(time * 1.1 + leaf.phase) * 0.05;
      leaf.sprite.position.z = leaf.base.z + Math.cos(time * 1.2 + leaf.phase) * 0.12;
      leaf.sprite.material.opacity = 0.45 + Math.sin(time * 1.8 + leaf.phase) * 0.18;
    });

    updateCrows(dt, time);

    clouds.forEach((cloud) => {
      cloud.sprite.position.x += cloud.speed * dt;
      cloud.sprite.position.y += Math.sin(time * 0.35 + cloud.phase) * 0.002;
      if (cloud.sprite.position.x > FOREST_MAX_X + 10) {
        cloud.sprite.position.x = FOREST_MIN_X - 10;
      }
      cloud.sprite.lookAt(camera.position);
    });

    updateCows(dt, time);

    bugClusters.forEach((cluster) => {
      cluster.group.children.forEach((bug, index) => {
        bug.position.x += Math.sin(time * 1.7 + cluster.phase + index) * 0.0008;
        bug.position.y += Math.cos(time * 1.3 + cluster.phase + index * 0.7) * 0.0006;
        bug.material.opacity = 0.72 + Math.sin(time * 3.8 + cluster.phase + index) * 0.2;
        bug.material.rotation = Math.sin(time * 2.6 + index) * 0.12;
      });
    });
  }

  function setForestVisibility(visible) {
    forestObjects.forEach((object) => {
      object.visible = visible;
    });
  }

  function isForestBlocked(x, z, radius) {
    if (x < FOREST_MIN_X + radius || x > FOREST_MAX_X - radius) return true;
    if (z < FOREST_MIN_Z + radius || z > FOREST_MAX_Z - radius) return true;
    return forestTreeColliders.some((tree) => {
      const dx = x - tree.position.x;
      const dz = z - tree.position.z;
      const collisionRadius = tree.radius + radius;
      if (Math.abs(dx) > collisionRadius || Math.abs(dz) > collisionRadius) {
        return false;
      }
      return dx * dx + dz * dz < collisionRadius * collisionRadius;
    });
  }

  function findOpenForestSpot(preferredX, preferredZ, radius, phase = 0) {
    if (!isForestBlocked(preferredX, preferredZ, radius)) {
      return { x: preferredX, z: preferredZ };
    }
    for (let i = 0; i < 18; i += 1) {
      const distance = 2 + i * 0.9;
      const angle = phase + i * 1.7;
      const x = THREE.MathUtils.clamp(
        preferredX + Math.cos(angle) * distance,
        FOREST_MIN_X + radius,
        FOREST_MAX_X - radius,
      );
      const z = THREE.MathUtils.clamp(
        preferredZ + Math.sin(angle) * distance,
        FOREST_MIN_Z + radius,
        FOREST_MAX_Z - radius,
      );
      if (!isForestBlocked(x, z, radius)) return { x, z };
    }
    return { x: preferredX, z: preferredZ };
  }

  function buildGrass() {
    const material = new THREE.MeshBasicMaterial({
      color: 0x3f7a35,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const geometry = new THREE.PlaneGeometry(0.028, 0.34);
    geometry.translate(0, 0.17, 0);
    const bladeCount = 5200;
    const dummy = new THREE.Object3D();
    const grassField = new THREE.InstancedMesh(geometry, material, bladeCount);
    grassField.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    for (let i = 0; i < bladeCount; i += 1) {
      const x = 1.5 + Math.random() * (FOREST_MAX_X - 3);
      const z = 1.5 + Math.random() * (FOREST_MAX_Z - 3);
      const height = 0.65 + Math.random() * 1.25;
      dummy.position.set(x, 0.025, z);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.28,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.8,
      );
      dummy.scale.set(0.75 + Math.random() * 0.9, height, 1);
      dummy.updateMatrix();
      grassField.setMatrixAt(i, dummy.matrix);
    }
    grassField.visible = false;
    scene.add(grassField);
    forestObjects.push(grassField);
  }

  function buildLeafMotes() {
    const material = new THREE.SpriteMaterial({
      map: leafTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    forestTrees.forEach((tree, index) => {
      if (index % 2 !== 0) return;
      for (let i = 0; i < 5; i += 1) {
        const leaf = new THREE.Sprite(material.clone());
        const radius = 1.2 + Math.random() * 1.9;
        leaf.position.set(
          (Math.random() - 0.5) * radius,
          5.0 + Math.random() * 2.0,
          (Math.random() - 0.5) * radius,
        );
        leaf.scale.setScalar(0.13 + Math.random() * 0.18);
        leaf.visible = false;
        tree.group.add(leaf);
        forestObjects.push(leaf);
        leafMotes.push({
          sprite: leaf,
          base: leaf.position.clone(),
          phase: index * 0.4 + i,
        });
      }
    });
  }

  function buildBugInfestations() {
    const material = new THREE.SpriteMaterial({
      map: bugTexture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });
    forestTrees.forEach((tree, treeIndex) => {
      if ((treeIndex * 17) % 5 !== 0) return;
      const cluster = new THREE.Group();
      const bugCount = 18 + (treeIndex % 5) * 4;
      for (let i = 0; i < bugCount; i += 1) {
        const bug = new THREE.Sprite(material.clone());
        const trunkSide = i < bugCount * 0.45;
        const spread = trunkSide ? 0.65 : 1.9;
        bug.position.set(
          (Math.random() - 0.5) * spread,
          trunkSide ? 1.2 + Math.random() * 2.4 : 3.4 + Math.random() * 2.4,
          0.09 + Math.random() * 0.06,
        );
        bug.scale.setScalar(
          trunkSide ? 0.12 + Math.random() * 0.08 : 0.09 + Math.random() * 0.06,
        );
        cluster.add(bug);
      }
      tree.group.add(cluster);
      bugClusters.push({ group: cluster, phase: treeIndex * 0.31 });
    });
  }

  function buildClouds() {
    const material = new THREE.SpriteMaterial({
      map: cloudTexture,
      color: 0xd7b7ff,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    for (let i = 0; i < 9; i += 1) {
      const cloud = new THREE.Sprite(material.clone());
      cloud.position.set(4 + i * 8, 14 + (i % 3) * 1.2, 8 + (i * 11) % 40);
      cloud.scale.set(9 + (i % 4) * 3, 2.4 + (i % 2), 1);
      cloud.visible = false;
      scene.add(cloud);
      forestObjects.push(cloud);
      clouds.push({ sprite: cloud, speed: 0.25 + i * 0.03, phase: i * 0.7 });
    }
  }

  return {
    forestObjects,
    forestTreeColliders,
    forestGroundTexture,
    buildForest,
    updateForestAtmosphere,
    setForestVisibility,
    isForestBlocked,
    findOpenForestSpot,
  };
}

function createForestTreePositions() {
  const positions = [
    [4, 13, 1.0], [9, 24, 1.2], [5, 38, 0.95],
    [15, 8, 1.15], [17, 18, 0.9], [14, 33, 1.05], [18, 46, 1.2],
    [25, 5, 1.0], [27, 14, 1.25], [24, 29, 0.95], [29, 41, 1.1],
    [36, 9, 1.15], [38, 22, 1.0], [35, 35, 1.25], [40, 47, 0.9],
    [48, 6, 0.95], [51, 18, 1.18], [47, 31, 1.05], [53, 42, 1.15],
    [58, 13, 1.05], [57, 28, 0.9], [60, 45, 1.0],
    [11, 4, 0.85], [32, 2, 0.9], [43, 3, 0.8],
  ];
  for (let x = 3; x <= 59; x += 7) {
    for (let z = 4; z <= 47; z += 7) {
      if (Math.hypot(x - 5, z - 5) < 7 || Math.hypot(x - 55, z - 45) < 6) continue;
      positions.push([
        x + Math.sin(x * 1.7 + z) * 2.1,
        z + Math.cos(z * 1.3 + x) * 2.1,
        0.72 + ((x * 13 + z * 7) % 35) / 100,
      ]);
    }
  }
  return positions;
}

function createSoftCircleTexture(innerColor, outerColor) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 30);
  gradient.addColorStop(0, innerColor);
  gradient.addColorStop(0.35, innerColor);
  gradient.addColorStop(1, outerColor);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createBugTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, 96, 96);
  context.translate(48, 48);

  const glow = context.createRadialGradient(0, 0, 2, 0, 0, 38);
  glow.addColorStop(0, "rgba(255, 0, 34, 0.38)");
  glow.addColorStop(1, "rgba(255, 0, 34, 0)");
  context.fillStyle = glow;
  context.beginPath();
  context.arc(0, 0, 38, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "rgba(5, 5, 6, 0.96)";
  context.beginPath();
  context.ellipse(0, 2, 18, 23, 0, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.ellipse(0, -19, 11, 10, 0, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = "rgba(3, 3, 4, 0.95)";
  context.lineWidth = 4;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 3; i += 1) {
      const y = -8 + i * 10;
      context.beginPath();
      context.moveTo(side * 10, y);
      context.lineTo(side * (23 + i * 2), y - 5 + i * 3);
      context.stroke();
    }
  }

  context.fillStyle = "rgba(255, 18, 36, 0.95)";
  context.beginPath();
  context.arc(-4, -21, 3.2, 0, Math.PI * 2);
  context.arc(4, -21, 3.2, 0, Math.PI * 2);
  context.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createForestGroundTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  context.fillStyle = "#16361e";
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2200; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const size = 1 + Math.random() * 5;
    context.fillStyle = i % 4 === 0
      ? "rgba(88, 118, 44, 0.38)"
      : "rgba(19, 65, 28, 0.46)";
    context.fillRect(x, y, size, size);
  }
  for (let i = 0; i < 140; i += 1) {
    context.save();
    context.translate(Math.random() * 512, Math.random() * 512);
    context.rotate(Math.random() * Math.PI);
    context.fillStyle = i % 3 === 0
      ? "rgba(83, 46, 24, 0.42)"
      : "rgba(45, 87, 31, 0.34)";
    context.beginPath();
    context.ellipse(
      0,
      0,
      4 + Math.random() * 12,
      1.5 + Math.random() * 4,
      0,
      0,
      Math.PI * 2,
    );
    context.fill();
    context.restore();
  }
  for (let i = 0; i < 1800; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const length = 5 + Math.random() * 15;
    context.save();
    context.translate(x, y);
    context.rotate(-0.55 + Math.random() * 1.1);
    context.strokeStyle = i % 4 === 0
      ? "rgba(97, 151, 60, 0.38)"
      : "rgba(52, 119, 43, 0.32)";
    context.lineWidth = 0.6 + Math.random() * 1.1;
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(0, -length);
    context.stroke();
    context.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(12, 10);
  return texture;
}

function createCloudTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, 512, 256);
  for (let i = 0; i < 18; i += 1) {
    const x = 80 + Math.random() * 340;
    const y = 78 + Math.random() * 82;
    const radius = 34 + Math.random() * 64;
    const gradient = context.createRadialGradient(x, y, 4, x, y, radius);
    gradient.addColorStop(0, "rgba(231, 211, 255, 0.52)");
    gradient.addColorStop(0.55, "rgba(181, 132, 230, 0.22)");
    gradient.addColorStop(1, "rgba(95, 45, 133, 0)");
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
