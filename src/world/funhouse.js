import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PLAYER_RADIUS, WALL_HEIGHT } from "../core/constants.js";
import { createGridMap } from "./maze.js?v=funhouse";
import { HALL, createHall } from "./funhouse-hall.js?v=funhouse";
import {
  FACE_MOUTH,
  createCheckerTexture,
  createFaceTexture,
  createGlowTexture,
  createGroundTexture,
  createPlankTexture,
  createSignTexture,
  createStripeTexture,
  createTeethTexture,
} from "./funhouse-textures.js?v=funhouse";

// ---------- tuning ----------
export const FUNHOUSE_TUNING = {
  shiftInterval: 60, // seconds between Hall of Mirrors shifts
  shiftWarning: 2, // music box slows and bulbs flicker for this long first
  shiftBlackout: 1, // lights out while the walls move
  shiftMoves: [3, 4], // walls moved per shift (min, max)
  carouselDuration: 15, // seconds the carousel runs and lures zombies
  carouselCooldown: 45, // seconds after it stops before the lever works again
  lureIgnoreDistance: 3, // zombies this close to the player keep chasing
  mirrorSpawnChance: 0.35, // chance a reinforcement steps out of a mirror
  mirrorSpawnCooldown: 40, // minimum seconds between mirror spawns
};

const CELL = 2.5;
const COLS = 25;
const ROWS = 21;
const MAX_X = (COLS - 1) * CELL;
const MAX_Z = (ROWS - 1) * CELL;
const DECOR_LAYER = 1;
const ZOMBIE_RADIUS = 0.5;
const SHIFT_CLEARANCE = 0.6;
const LEVER_RADIUS = 2.3;
const LURE_RADIUS = 5.6;
const EXIT_CELL = { x: 22, z: 18 };

const CAROUSEL = { x: 10, z: 40, radius: 4.5 };
const LEVER = { x: 16, z: 40.5 };
const BIG_TOP = { x: 47.5, z: 10, radius: 6.5 };
const GATE = { x: 55, z: 46.6, width: 9, height: 9 };
const SHARD_SITES = {
  hall: { x: HALL.shard.x * CELL, z: HALL.shard.z * CELL },
  carousel: { radius: 2.2, angle: Math.PI / 8 },
  bigTop: { x: 51.5, z: 10 },
};
const TENTS = [
  { x: 25, z: 42.5, radius: 2.4, colors: ["#5d1a6b", "#e6c26a"] },
  { x: 40, z: 41, radius: 2.1, colors: ["#1f5a63", "#e8dcc0"] },
  { x: 49, z: 27, radius: 2.2, colors: ["#8a1c22", "#1b1b2a"] },
  { x: 7.5, z: 26, radius: 2.0, colors: ["#2f6b2a", "#e3b23c"] },
];
const BOOTHS = [
  { cells: [[1, 7], [1, 8]], facing: [1, 0], sign: "RING TOSS", colors: ["#a3122a", "#efe2c2"] },
  { cells: [[1, 10], [1, 11]], facing: [1, 0], sign: "DUCK POND", colors: ["#1d4f8a", "#efe2c2"] },
  { cells: [[6, 1], [7, 1]], facing: [0, 1], sign: "STRONGMAN", colors: ["#d9861c", "#3a1020"] },
  { cells: [[23, 11], [23, 12]], facing: [-1, 0], sign: "FORTUNES", colors: ["#5a1f7a", "#e9cf6d"] },
];
const POLES = [
  [7.5, 10.5], [17, 14], [26, 14.5], [34, 14.5], [39.5, 3.5], [44, 21],
  [53, 37], [47, 44], [17, 34.5], [17.5, 46], [31, 40], [3.5, 40],
];
const STRINGS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [3, 5], [5, 6], [6, 7],
  [1, 8], [8, 9], [8, 10], [10, 7], [9, 11],
];
const FAIR_LIGHTS = [
  { x: 12, z: 12, color: 0xff7a3d },
  { x: 30, z: 12, color: 0xff4fa0 },
  { x: 49, z: 38, color: 0xffc04d },
  { x: 24, z: 38, color: 0x9f6bff },
];
const SPAWN_POINTS = [
  [5, 45], [30, 46], [57, 20], [57, 5], [30, 3], [3, 33], [22, 8], [45, 31],
];
const START_POSITIONS = [[22.5, 25], [45, 43], [52, 22], [35, 6]];
const BULB_PALETTE = [0xff3048, 0xffb43a, 0x5cff7a, 0x4fa8ff, 0xff5fd2, 0xfff1c9];
const HEMISPHERE = { sky: 0xa684e0, ground: 0x2a1018, intensity: 1.0 };
const MOONLIGHT = { color: 0xc2b0ff, intensity: 0.6 };

export const FUNHOUSE_LOOK = {
  background: 0x2b0b20,
  fog: 0x2a0c22,
  fogDensity: 0.03,
  floor: 0xb08a72,
  ceiling: 0x1a0d18,
  hemisphere: HEMISPHERE,
  sun: MOONLIGHT,
};

export function createFunhouseSystem({
  state,
  scene,
  camera,
  mirrorMaterial,
  interactionPrompt,
  showObjectiveMessage,
  addMirrorSource,
  onShiftWarning,
  onCarouselStarted,
}) {
  const root = new THREE.Group();
  root.name = "funhouse";
  root.visible = false;
  scene.add(root);
  // Everything outside the Hall of Mirrors. Hidden while the camera is deep
  // inside the hall, where none of it can be seen.
  const outside = new THREE.Group();
  outside.name = "funhouse-outside";
  root.add(outside);

  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill("."));
  const map = createGridMap(grid, CELL, { blocked: "#o", solid: "#" });
  const circles = [];
  const segments = [];
  const funhouseSolids = [];
  const funhouseGroundTexture = createGroundTexture();
  const glowTexture = createGlowTexture();
  const facadeMaterial = new THREE.MeshStandardMaterial({
    map: createPlankTexture("#6b1631", "#d9a53a"),
    roughness: 0.85,
  });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x1b0d16, roughness: 0.9 });
  const hall = createHall({
    grid,
    map,
    cellSize: CELL,
    group: root,
    mirrorMaterial,
    facadeMaterial,
  });
  const proxyMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

  const fairLights = [];
  const hallLights = [];
  let carouselLight;
  let bigTopLight;
  let worldLights = null;
  let bulbs;
  let carousel;
  let lever;
  let gate;
  let ferrisWheel;
  let hallSolids = [];

  const shift = { phase: "idle", timer: FUNHOUSE_TUNING.shiftInterval, elapsed: 0, count: 0, lastMoves: [] };
  const carouselState = { running: false, remaining: 0, cooldown: 0, angle: 0, speed: 0 };
  const mirrorReservations = [];
  let navVersion = 0;
  let pathRecomputes = 0;
  let safetyCorrections = 0;
  let leverUsed = false;
  let promptShown = false;
  let nextMirrorSpawn = 0;
  let lightLevel = 1;
  let flickerClock = 0;
  let mouthOpen = 0;

  // ---------- build ----------

  function buildFunhouse(lights) {
    worldLights = lights;
    camera.layers.enable(DECOR_LAYER);
    buildGrid();
    hallSolids = hall.build().solids;
    buildHallShell();
    buildCarousel();
    buildLever();
    buildBigTop();
    buildTents();
    buildBooths();
    buildGate();
    buildFence();
    buildFerrisWheel();
    buildBulbs();
    buildLights();
    // In reflections the mirror walls show as dark smoky glass.
    addMirrorSource("funhouse", hall.mirrorMeshes, isCameraNearHall, new THREE.MeshStandardMaterial({
      color: 0x4a3c58,
      emissive: 0x0d0814,
      metalness: 0.5,
      roughness: 0.3,
    }));
    root.updateMatrixWorld(true);
  }

  function buildGrid() {
    for (let x = 0; x < COLS; x += 1) {
      grid[0][x] = "#";
      grid[ROWS - 1][x] = "#";
    }
    for (let z = 0; z < ROWS; z += 1) {
      grid[z][0] = "#";
      grid[z][COLS - 1] = "#";
    }
    // Behind the gate face.
    for (let x = 20; x <= 23; x += 1) grid[19][x] = "#";
    BOOTHS.forEach((booth) => booth.cells.forEach(([x, z]) => {
      grid[z][x] = "#";
    }));

    circles.push({ x: CAROUSEL.x, z: CAROUSEL.z, radius: 0.9 });
    circles.push({ x: LEVER.x, z: LEVER.z, radius: 0.3 });
    circles.push({ x: BIG_TOP.x, z: BIG_TOP.z, radius: 0.3 });
    circles.push({ x: SHARD_SITES.bigTop.x, z: SHARD_SITES.bigTop.z, radius: 0.55 });
    TENTS.forEach((tent) => circles.push({ x: tent.x, z: tent.z, radius: tent.radius + 0.1 }));
    POLES.forEach(([x, z]) => circles.push({ x, z, radius: 0.22 }));
    bigTopWallPoints().forEach((point, index, points) => {
      if (index === 0) return;
      segments.push({ a: points[index - 1], b: point, radius: 0.15 });
    });
    rasterizeObstacles();
  }

  // Cells a zombie should not walk through: anything a round obstacle covers.
  function rasterizeObstacles() {
    for (let z = 1; z < ROWS - 1; z += 1) {
      for (let x = 1; x < COLS - 1; x += 1) {
        if (grid[z][x] !== "." || hall.isInHall(x, z)) continue;
        const cx = x * CELL;
        const cz = z * CELL;
        const covered = circles.some((circle) => (
          circle.radius > 0.5 && Math.hypot(cx - circle.x, cz - circle.z) < circle.radius + CELL * 0.55
        )) || segments.some((segment) => (
          distanceToSegment(cx, cz, segment.a, segment.b) < CELL * 0.6
        ));
        if (covered) grid[z][x] = "o";
      }
    }
    // The carousel platform is walkable; only its centre column blocks.
    const center = map.worldToCell(CAROUSEL);
    for (let z = center.z - 2; z <= center.z + 2; z += 1) {
      for (let x = center.x - 2; x <= center.x + 2; x += 1) {
        if (grid[z][x] === "o") grid[z][x] = ".";
      }
    }
    grid[center.z][center.x] = "o";
  }

  function bigTopWallPoints() {
    const gap = Math.PI / 4;
    const start = -Math.PI / 2 + gap / 2;
    const length = Math.PI * 2 - gap;
    const points = [];
    for (let index = 0; index <= 14; index += 1) {
      const theta = start + (length * index) / 14;
      points.push({
        x: BIG_TOP.x + Math.sin(theta) * BIG_TOP.radius,
        z: BIG_TOP.z + Math.cos(theta) * BIG_TOP.radius,
      });
    }
    return points;
  }

  function addSolid(mesh) {
    mesh.visible = false;
    root.add(mesh);
    funhouseSolids.push(mesh);
    return mesh;
  }

  function decor(object) {
    object.traverse((child) => child.layers.set(DECOR_LAYER));
    outside.add(object);
    return object;
  }

  function buildHallShell() {
    const minX = HALL.minX * CELL - CELL / 2;
    const maxX = HALL.maxX * CELL + CELL / 2;
    const minZ = HALL.minZ * CELL - CELL / 2;
    const maxZ = HALL.maxZ * CELL + CELL / 2;
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const centerX = (minX + maxX) / 2;
    const centerZ = (minZ + maxZ) / 2;

    // Inside: checker floor and a low ceiling, both seen in the mirrors.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(width - CELL, depth - CELL),
      new THREE.MeshStandardMaterial({
        map: createCheckerTexture(),
        roughness: 0.4,
        metalness: 0.1,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(centerX, -0.01, centerZ);
    root.add(floor);

    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshStandardMaterial({ color: 0x241020, roughness: 0.9 }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(centerX, WALL_HEIGHT - 0.01, centerZ);
    root.add(ceiling);
    funhouseSolids.push(ceiling, ...hallSolids);

    // Outside: roof, sign and a bulb-lit door arch.
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0, 1, 2.6, 4, 1), roofMaterial);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set((width / 2 + 0.6) / Math.SQRT1_2, 1, (depth / 2 + 0.6) / Math.SQRT1_2);
    roof.position.set(centerX, WALL_HEIGHT + 1.3, centerZ);
    decor(roof);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 2.2),
      new THREE.MeshStandardMaterial({
        map: createSignTexture("HALL OF MIRRORS"),
        emissive: 0xffffff,
        roughness: 0.8,
      }),
    );
    sign.material.emissiveMap = sign.material.map;
    sign.material.emissiveIntensity = 0.35;
    // Faces south, toward the fairground.
    sign.rotation.y = Math.PI;
    sign.position.set(HALL.door.x * CELL, WALL_HEIGHT + 1.35, minZ - 0.35);
    decor(sign);
    const signPosts = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.25, 0.25), facadeMaterial);
    signPosts.position.set(HALL.door.x * CELL, WALL_HEIGHT + 0.2, minZ - 0.3);
    decor(signPosts);
  }

  function buildCarousel() {
    const group = new THREE.Group();
    group.position.set(CAROUSEL.x, 0, CAROUSEL.z);
    const rotor = new THREE.Group();
    group.add(rotor);

    const stripe = createStripeTexture("#9c1630", "#e8d7a8", 16);
    stripe.wrapS = THREE.RepeatWrapping;
    stripe.repeat.set(3, 1);
    const plank = createPlankTexture("#3b1a14", "#7a5422");
    plank.wrapS = THREE.RepeatWrapping;
    plank.wrapT = THREE.RepeatWrapping;
    plank.repeat.set(3, 3);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(CAROUSEL.radius, CAROUSEL.radius + 0.1, 0.35, 40),
      [
        new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.8 }),
        new THREE.MeshStandardMaterial({ map: plank, roughness: 0.9 }),
        roofMaterial,
      ],
    );
    base.position.y = 0.175;
    rotor.add(base);

    const gold = new THREE.MeshStandardMaterial({ color: 0xb8892f, metalness: 0.75, roughness: 0.35 });
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.75, 3.6, 16),
      new THREE.MeshStandardMaterial({ color: 0x5a1838, metalness: 0.5, roughness: 0.4 }),
    );
    column.position.y = 1.8;
    rotor.add(column);

    const canopyTexture = createStripeTexture("#7a1838", "#efd9a0", 24);
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(CAROUSEL.radius + 0.5, 1.8, 24, 1, true),
      new THREE.MeshStandardMaterial({ map: canopyTexture, side: THREE.DoubleSide, roughness: 0.85 }),
    );
    canopy.position.y = 4.5;
    rotor.add(canopy);
    const valanceTexture = createStripeTexture("#7a1838", "#efd9a0", 24, { scallop: true });
    const valance = new THREE.Mesh(
      new THREE.CylinderGeometry(CAROUSEL.radius + 0.5, CAROUSEL.radius + 0.5, 0.55, 24, 1, true),
      new THREE.MeshStandardMaterial({
        map: valanceTexture,
        side: THREE.DoubleSide,
        alphaTest: 0.5,
        roughness: 0.85,
      }),
    );
    valance.position.y = 3.35;
    rotor.add(valance);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), gold);
    finial.position.y = 5.5;
    rotor.add(finial);

    const horseGeometry = createHorseGeometry();
    const horseMaterials = [0xe8e0d0, 0x1d1418, 0xc9a24a].map((color) => (
      new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 })
    ));
    const pole = new THREE.CylinderGeometry(0.035, 0.035, 3.1, 6);
    const horses = [];
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * Math.PI * 2;
      const horse = new THREE.Group();
      horse.position.set(Math.cos(angle) * 3.3, 0, Math.sin(angle) * 3.3);
      horse.rotation.y = -angle;
      const body = new THREE.Mesh(horseGeometry, horseMaterials[index % 3]);
      body.position.y = 1.1;
      horse.add(body);
      const rod = new THREE.Mesh(pole, gold);
      rod.position.y = 1.9;
      horse.add(rod);
      rotor.add(horse);
      horses.push({ group: horse, body, phase: index * 0.9 });
    }

    const bulbGeometry = new THREE.SphereGeometry(0.08, 6, 4);
    const bulbMesh = new THREE.InstancedMesh(
      bulbGeometry,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      28,
    );
    const dummy = new THREE.Object3D();
    for (let index = 0; index < 28; index += 1) {
      const angle = (index / 28) * Math.PI * 2;
      dummy.position.set(
        Math.cos(angle) * (CAROUSEL.radius + 0.55),
        3.1,
        Math.sin(angle) * (CAROUSEL.radius + 0.55),
      );
      dummy.updateMatrix();
      bulbMesh.setMatrixAt(index, dummy.matrix);
      bulbMesh.setColorAt(index, new THREE.Color(0x221a12));
    }
    rotor.add(bulbMesh);

    decor(group);
    addSolid(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.6, 12), proxyMaterial))
      .position.set(CAROUSEL.x, 1.8, CAROUSEL.z);
    carousel = { group, rotor, horses, bulbMesh, tempColor: new THREE.Color() };
  }

  function buildLever() {
    const group = new THREE.Group();
    group.position.set(LEVER.x, 0, LEVER.z);
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3436, metalness: 0.7, roughness: 0.45 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.0, 0.35), facadeMaterial);
    box.position.y = 0.5;
    group.add(box);
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.95, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.8, 8), metal);
    arm.position.y = 0.4;
    pivot.add(arm);
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x8a0f1e, roughness: 0.4 }),
    );
    knob.position.y = 0.82;
    pivot.add(knob);
    group.add(pivot);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x5cff7a }),
    );
    lamp.position.set(0, 1.08, 0.18);
    group.add(lamp);
    group.rotation.y = Math.PI / 2;
    decor(group);
    lever = { group, pivot, lamp };
  }

  function buildBigTop() {
    const group = new THREE.Group();
    group.position.set(BIG_TOP.x, 0, BIG_TOP.z);
    const gap = Math.PI / 4;
    const thetaStart = -Math.PI / 2 + gap / 2;
    const thetaLength = Math.PI * 2 - gap;
    const wallTexture = createStripeTexture("#a0172b", "#eadbb5", 12);
    wallTexture.wrapS = THREE.RepeatWrapping;
    wallTexture.repeat.set(3, 1);
    const wallGeometry = new THREE.CylinderGeometry(
      BIG_TOP.radius, BIG_TOP.radius, WALL_HEIGHT, 14, 1, true, thetaStart, thetaLength,
    );
    const wall = new THREE.Mesh(
      wallGeometry,
      new THREE.MeshStandardMaterial({ map: wallTexture, side: THREE.DoubleSide, roughness: 0.9 }),
    );
    wall.position.y = WALL_HEIGHT / 2;
    group.add(wall);
    const roofTexture = createStripeTexture("#a0172b", "#eadbb5", 32);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(BIG_TOP.radius + 0.5, 4.6, 16, 1, true),
      new THREE.MeshStandardMaterial({ map: roofTexture, side: THREE.DoubleSide, roughness: 0.9 }),
    );
    roof.position.y = WALL_HEIGHT + 2.3;
    group.add(roof);
    const valance = new THREE.Mesh(
      new THREE.CylinderGeometry(BIG_TOP.radius + 0.52, BIG_TOP.radius + 0.52, 0.6, 16, 1, true),
      new THREE.MeshStandardMaterial({
        map: createStripeTexture("#a0172b", "#eadbb5", 32, { scallop: true }),
        side: THREE.DoubleSide,
        alphaTest: 0.5,
      }),
    );
    valance.position.y = WALL_HEIGHT - 0.1;
    group.add(valance);
    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 8.4, 8), poleMaterial);
    pole.position.y = 4.2;
    group.add(pole);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x8a1020, side: THREE.DoubleSide }),
    );
    flag.position.set(0.6, 8.2, 0);
    group.add(flag);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.16, 6, 32),
      new THREE.MeshStandardMaterial({ color: 0x7a0f1d, roughness: 0.7 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.12;
    group.add(ring);
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.55, 0.55, 16),
      new THREE.MeshStandardMaterial({ map: createStripeTexture("#1c3f8a", "#e9d8a6", 10) }),
    );
    drum.position.set(SHARD_SITES.bigTop.x - BIG_TOP.x, 0.275, SHARD_SITES.bigTop.z - BIG_TOP.z);
    group.add(drum);
    decor(group);

    const proxy = addSolid(new THREE.Mesh(wallGeometry, proxyMaterial));
    proxy.position.set(BIG_TOP.x, WALL_HEIGHT / 2, BIG_TOP.z);
  }

  function buildTents() {
    TENTS.forEach((tent) => {
      const group = new THREE.Group();
      group.position.set(tent.x, 0, tent.z);
      const texture = createStripeTexture(tent.colors[0], tent.colors[1], 10);
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(tent.radius, tent.radius, 2.2, 14, 1, true),
        new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.9 }),
      );
      wall.position.y = 1.1;
      group.add(wall);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(tent.radius + 0.35, 2.1, 14, 1, true),
        new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.9 }),
      );
      roof.position.y = 3.25;
      group.add(roof);
      const flap = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 1.8),
        new THREE.MeshBasicMaterial({ color: 0x050204 }),
      );
      flap.position.set(0, 0.9, tent.radius + 0.01);
      group.add(flap);
      group.rotation.y = Math.atan2(30 - tent.x, 25 - tent.z);
      decor(group);
      addSolid(new THREE.Mesh(new THREE.CylinderGeometry(tent.radius, tent.radius, 2.2, 10), proxyMaterial))
        .position.set(tent.x, 1.1, tent.z);
    });
  }

  function buildBooths() {
    const counterMaterial = new THREE.MeshStandardMaterial({
      map: createPlankTexture("#4a1d12", "#c4902f"),
      roughness: 0.85,
    });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x120709, roughness: 1 });
    const prizeColors = [0xd8304a, 0x3b7bd8, 0xe8c040, 0x5ac46a, 0xc85ad8];
    BOOTHS.forEach((booth) => {
      const [first, second] = booth.cells.map(([x, z]) => map.cellToWorld(x, z));
      const center = first.clone().add(second).multiplyScalar(0.5);
      const along = Math.abs(second.x - first.x) > 0 ? "x" : "z";
      const length = CELL * 2;
      const group = new THREE.Group();
      group.position.copy(center);
      // Local frame: +z faces the fairground, x runs along the booth.
      group.rotation.y = Math.atan2(booth.facing[0], booth.facing[1]);
      const back = new THREE.Mesh(new THREE.BoxGeometry(length, 2.9, 0.2), counterMaterial);
      back.position.set(0, 1.45, -CELL / 2 + 0.15);
      group.add(back);
      [-1, 1].forEach((side) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.9, CELL - 0.2), counterMaterial);
        wall.position.set(side * (length / 2 - 0.08), 1.45, 0);
        group.add(wall);
      });
      const counter = new THREE.Mesh(new THREE.BoxGeometry(length - 0.3, 1.05, 0.5), counterMaterial);
      counter.position.set(0, 0.525, CELL / 2 - 0.3);
      group.add(counter);
      const inside = new THREE.Mesh(new THREE.PlaneGeometry(length - 0.3, 2.6), darkMaterial);
      inside.position.set(0, 1.35, -CELL / 2 + 0.26);
      group.add(inside);
      const awning = new THREE.Mesh(
        new THREE.PlaneGeometry(length + 0.2, 1.3),
        new THREE.MeshStandardMaterial({
          map: createStripeTexture(booth.colors[0], booth.colors[1], 10, { scallop: true }),
          side: THREE.DoubleSide,
          alphaTest: 0.5,
        }),
      );
      awning.rotation.x = -0.9;
      awning.position.set(0, 2.75, CELL / 2 - 0.05);
      group.add(awning);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(length, 0.85),
        new THREE.MeshStandardMaterial({
          map: createSignTexture(booth.sign, { background: "#1d0a10", color: booth.colors[1] }),
          roughness: 0.8,
        }),
      );
      sign.material.emissiveMap = sign.material.map;
      sign.material.emissive = new THREE.Color(0xffffff);
      sign.material.emissiveIntensity = 0.25;
      sign.position.set(0, 3.35, -CELL / 2 + 0.3);
      group.add(sign);
      for (let index = 0; index < 7; index += 1) {
        const prize = new THREE.Mesh(
          index % 2 ? new THREE.SphereGeometry(0.16, 8, 6) : new THREE.BoxGeometry(0.22, 0.3, 0.2),
          new THREE.MeshStandardMaterial({ color: prizeColors[index % prizeColors.length], roughness: 0.7 }),
        );
        prize.position.set(-length / 2 + 0.6 + index * 0.62, 1.55 + (index % 3) * 0.42, -CELL / 2 + 0.45);
        group.add(prize);
      }
      decor(group);
      const proxy = addSolid(new THREE.Mesh(
        new THREE.BoxGeometry(along === "x" ? length : CELL, 2.9, along === "x" ? CELL : length),
        proxyMaterial,
      ));
      proxy.position.set(center.x, 1.45, center.z);
    });
  }

  function buildGate() {
    const group = new THREE.Group();
    group.position.set(GATE.x, 0, GATE.z);
    group.rotation.y = Math.PI;
    const faceTexture = createFaceTexture();
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(GATE.width, GATE.height),
      new THREE.MeshStandardMaterial({
        map: faceTexture,
        emissiveMap: faceTexture,
        emissive: 0xffffff,
        emissiveIntensity: 0.22,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        roughness: 0.85,
      }),
    );
    face.position.y = GATE.height / 2;
    group.add(face);

    const mouthWidth = (FACE_MOUTH.right - FACE_MOUTH.left) * GATE.width + 0.4;
    const mouthHeight = FACE_MOUTH.top * GATE.height;
    const jawHeight = mouthHeight / 2 + 0.15;
    const makeJaw = (down) => {
      const jaw = new THREE.Mesh(
        new THREE.PlaneGeometry(mouthWidth, jawHeight),
        new THREE.MeshStandardMaterial({
          map: createTeethTexture(down),
          emissive: 0x220308,
          side: THREE.DoubleSide,
        }),
      );
      group.add(jaw);
      return jaw;
    };
    const upperJaw = makeJaw(true);
    const lowerJaw = makeJaw(false);
    const tunnel = new THREE.Mesh(
      new THREE.BoxGeometry(mouthWidth, mouthHeight, 1.6),
      new THREE.MeshBasicMaterial({ color: 0x050104, side: THREE.BackSide }),
    );
    tunnel.position.set(0, mouthHeight / 2, -0.9);
    group.add(tunnel);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(mouthWidth - 0.2, mouthHeight - 0.2),
      new THREE.MeshBasicMaterial({ color: 0x050104 }),
    );
    glow.position.set(0, mouthHeight / 2, -1.6);
    group.add(glow);
    [-1, 1].forEach((side) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, GATE.height + 0.8, 0.55), facadeMaterial);
      post.position.set(side * (GATE.width / 2 + 0.2), (GATE.height + 0.8) / 2, 0.1);
      group.add(post);
    });
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 1.05),
      new THREE.MeshStandardMaterial({
        map: createSignTexture("WAY OUT", { background: "#12060a", color: "#ff4f6a" }),
        roughness: 0.8,
        side: THREE.DoubleSide,
      }),
    );
    sign.material.emissiveMap = sign.material.map;
    sign.material.emissive = new THREE.Color(0xffffff);
    sign.material.emissiveIntensity = 0.45;
    sign.position.set(0, GATE.height + 0.75, 0.05);
    group.add(sign);
    decor(group);
    addSolid(new THREE.Mesh(new THREE.BoxGeometry(GATE.width, GATE.height, 0.3), proxyMaterial))
      .position.set(GATE.x, GATE.height / 2, GATE.z);
    gate = { upperJaw, lowerJaw, glow, mouthHeight, jawHeight };
    updateGate(0);
  }

  function buildFence() {
    const material = new THREE.MeshStandardMaterial({ color: 0x17120f, metalness: 0.6, roughness: 0.6 });
    const edges = [
      [CELL / 2, CELL / 2, MAX_X - CELL / 2, CELL / 2],
      [MAX_X - CELL / 2, CELL / 2, MAX_X - CELL / 2, MAX_Z - CELL / 2],
      [MAX_X - CELL / 2, MAX_Z - CELL / 2, CELL / 2, MAX_Z - CELL / 2],
      [CELL / 2, MAX_Z - CELL / 2, CELL / 2, CELL / 2],
    ];
    const postGeometry = new THREE.BoxGeometry(0.12, 2.2, 0.12);
    const total = edges.reduce((sum, [ax, az, bx, bz]) => sum + Math.ceil(Math.hypot(bx - ax, bz - az) / 1.25), 0);
    const posts = new THREE.InstancedMesh(postGeometry, material, total);
    const dummy = new THREE.Object3D();
    let index = 0;
    edges.forEach(([ax, az, bx, bz]) => {
      const length = Math.hypot(bx - ax, bz - az);
      const count = Math.ceil(length / 1.25);
      for (let step = 0; step < count; step += 1) {
        const t = step / count;
        dummy.position.set(ax + (bx - ax) * t, 1.1 + (step % 2) * 0.15, az + (bz - az) * t);
        dummy.updateMatrix();
        posts.setMatrixAt(index, dummy.matrix);
        index += 1;
      }
      [0.6, 1.8].forEach((height) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, 0.07), material);
        rail.position.set((ax + bx) / 2, height, (az + bz) / 2);
        rail.rotation.y = -Math.atan2(bz - az, bx - ax);
        decor(rail);
      });
    });
    decor(posts);
  }

  function buildFerrisWheel() {
    const material = new THREE.MeshBasicMaterial({ color: 0x10050c, fog: false });
    const group = new THREE.Group();
    group.position.set(36, 0, 76);
    const hubHeight = 19;
    [-1, 1].forEach((side) => {
      [-1, 1].forEach((lean) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 21, 0.5), material);
        leg.position.set(lean * 4.6, hubHeight / 2, side * 1.6);
        leg.rotation.z = lean * 0.24;
        group.add(leg);
      });
    });
    const wheel = new THREE.Group();
    wheel.position.y = hubHeight;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(15, 0.22, 6, 64), material);
    wheel.add(rim);
    const innerRim = new THREE.Mesh(new THREE.TorusGeometry(12.5, 0.12, 6, 64), material);
    wheel.add(innerRim);
    for (let index = 0; index < 16; index += 1) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 15, 0.14), material);
      spoke.rotation.z = (index / 16) * Math.PI * 2;
      spoke.position.set(Math.sin(-spoke.rotation.z) * 7.5, Math.cos(spoke.rotation.z) * 7.5, 0);
      wheel.add(spoke);
    }
    const cars = [];
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2;
      const car = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.2), material);
      car.position.set(Math.cos(angle) * 15, Math.sin(angle) * 15 - 1, 0);
      wheel.add(car);
      cars.push(car);
    }
    group.add(wheel);
    group.rotation.y = 0.35;
    decor(group);
    ferrisWheel = { wheel, cars };
  }

  // One instanced mesh for every bulb string, plus additive halos.
  function buildBulbs() {
    const positions = [];
    const strings = [];
    const addString = (points, colorOffset = 0) => {
      strings.push({ start: positions.length, count: points.length, darkUntil: 0, nextCheck: 0 });
      points.forEach((point, index) => {
        positions.push({ point, color: BULB_PALETTE[(index + colorOffset) % BULB_PALETTE.length] });
      });
    };
    STRINGS.forEach(([a, b], index) => {
      const [ax, az] = POLES[a];
      const [bx, bz] = POLES[b];
      const length = Math.hypot(bx - ax, bz - az);
      const count = Math.max(4, Math.round(length / 0.9));
      const points = [];
      for (let step = 1; step < count; step += 1) {
        const t = step / count;
        points.push(new THREE.Vector3(
          ax + (bx - ax) * t,
          5.1 - Math.sin(t * Math.PI) * Math.min(1.6, length * 0.08),
          az + (bz - az) * t,
        ));
      }
      addString(points, index);
    });
    // Around the Hall of Mirrors sign and door.
    const doorX = HALL.door.x * CELL;
    const doorZ = HALL.minZ * CELL - CELL / 2 - 0.42;
    const sign = [];
    for (let step = 0; step <= 22; step += 1) {
      sign.push(new THREE.Vector3(doorX - 5.5 + step * 0.5, WALL_HEIGHT + 2.5, doorZ));
      sign.push(new THREE.Vector3(doorX - 5.5 + step * 0.5, WALL_HEIGHT + 0.22, doorZ));
    }
    addString(sign);
    // Around the gate face.
    const face = [];
    for (let step = 0; step < 34; step += 1) {
      const angle = (step / 34) * Math.PI * 2;
      const y = GATE.height * 0.52 + Math.sin(angle) * GATE.height * 0.5;
      if (y < 3.6) continue;
      face.push(new THREE.Vector3(GATE.x + Math.cos(angle) * GATE.width * 0.49, y, GATE.z - 0.12));
    }
    addString(face, 2);

    const count = positions.length;
    const mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.075, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      count,
    );
    const dummy = new THREE.Object3D();
    const haloPositions = new Float32Array(count * 3);
    const haloColors = new Float32Array(count * 3);
    const baseColors = [];
    positions.forEach(({ point, color }, index) => {
      dummy.position.copy(point);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      const base = new THREE.Color(color);
      baseColors.push(base);
      mesh.setColorAt(index, base);
      point.toArray(haloPositions, index * 3);
      base.toArray(haloColors, index * 3);
    });
    const haloGeometry = new THREE.BufferGeometry();
    haloGeometry.setAttribute("position", new THREE.BufferAttribute(haloPositions, 3));
    haloGeometry.setAttribute("color", new THREE.BufferAttribute(haloColors, 3));
    const halos = new THREE.Points(haloGeometry, new THREE.PointsMaterial({
      size: 0.85,
      map: glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    decor(mesh);
    decor(halos);

    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x2a1a14, roughness: 0.8 });
    const poleGeometry = new THREE.CylinderGeometry(0.08, 0.11, 5.3, 6);
    POLES.forEach(([x, z]) => {
      const pole = new THREE.Mesh(poleGeometry, poleMaterial);
      pole.position.set(x, 2.65, z);
      decor(pole);
    });

    bulbs = {
      mesh,
      halos,
      strings,
      baseColors,
      // Some bulbs are loose in their sockets and always flicker.
      loose: baseColors.map(() => Math.random() < 0.09),
      lit: baseColors.map(() => 1),
      tempColor: new THREE.Color(),
    };
  }

  function buildLights() {
    FAIR_LIGHTS.forEach(({ x, z, color }) => {
      const light = new THREE.PointLight(color, 26, 22, 1.5);
      light.position.set(x, 4.6, z);
      light.userData.base = 26;
      root.add(light);
      fairLights.push(light);
    });
    [[25, 0xff4fc8], [35, 0x47e0ff]].forEach(([x, color]) => {
      const light = new THREE.PointLight(color, 9, 14, 1.5);
      light.position.set(x, WALL_HEIGHT - 0.4, 25);
      light.userData.base = 9;
      root.add(light);
      hallLights.push(light);
    });
    carouselLight = new THREE.PointLight(0xffc27a, 0, 13, 1.5);
    carouselLight.position.set(CAROUSEL.x, 3.0, CAROUSEL.z);
    root.add(carouselLight);
    bigTopLight = new THREE.PointLight(0xff5a3a, 7, 11, 1.6);
    bigTopLight.position.set(BIG_TOP.x, 3.0, BIG_TOP.z);
    root.add(bigTopLight);
  }

  // ---------- collision and navigation ----------

  function isFunhouseBlocked(x, z, radius) {
    if (map.collides(x, z, radius)) return true;
    for (const circle of circles) {
      const reach = circle.radius + radius;
      const dx = x - circle.x;
      const dz = z - circle.z;
      if (Math.abs(dx) < reach && Math.abs(dz) < reach && dx * dx + dz * dz < reach * reach) return true;
    }
    return segments.some((segment) => distanceToSegment(x, z, segment.a, segment.b) < segment.radius + radius);
  }

  function isNavBlocked(x, z, radius) {
    return [
      [x - radius, z - radius],
      [x + radius, z - radius],
      [x - radius, z + radius],
      [x + radius, z + radius],
    ].some(([px, pz]) => map.isWall(Math.round(px / CELL), Math.round(pz / CELL)));
  }

  function isLineClear(from, to, radius = 0.4) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.5);
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      if (isNavBlocked(from.x + dx * t, from.z + dz * t, radius)) return false;
    }
    return true;
  }

  function nearestOpenCell(cell) {
    if (!map.isWall(cell.x, cell.z)) return cell;
    for (let ring = 1; ring <= 4; ring += 1) {
      let best = null;
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          if (map.isWall(cell.x + dx, cell.z + dz)) continue;
          const distance = dx * dx + dz * dz;
          if (!best || distance < best.distance) best = { x: cell.x + dx, z: cell.z + dz, distance };
        }
      }
      if (best) return { x: best.x, z: best.z };
    }
    return cell;
  }

  function getStartPosition(index) {
    const [x, z] = START_POSITIONS[index % START_POSITIONS.length];
    return { x, z };
  }

  function getZombieGoal(zombie) {
    const goal = zombie.funhouseGoal ?? (zombie.funhouseGoal = { position: new THREE.Vector3(), lured: false });
    const toPlayer = Math.hypot(
      state.player.x - zombie.group.position.x,
      state.player.z - zombie.group.position.z,
    );
    goal.lured = carouselState.running && toPlayer > FUNHOUSE_TUNING.lureIgnoreDistance;
    if (goal.lured) {
      const angle = state.modelZombies.indexOf(zombie) * (Math.PI / 3) + 0.4;
      goal.position.set(
        CAROUSEL.x + Math.cos(angle) * LURE_RADIUS,
        0,
        CAROUSEL.z + Math.sin(angle) * LURE_RADIUS,
      );
    } else {
      goal.position.set(state.player.x, 0, state.player.z);
    }
    return goal;
  }

  // Paths are cached per zombie and recomputed when the zombie or its goal
  // changes cell, or the grid changes (navVersion bumps on every shift).
  function getNextWaypoint(zombie, goal) {
    const position = zombie.group.position;
    const start = map.worldToCell(position);
    const target = nearestOpenCell(map.worldToCell(goal));
    const cache = zombie.funhousePath ?? (zombie.funhousePath = { version: -1, start: null, goal: null, path: [] });
    if (
      cache.version !== navVersion
      || !sameCell(cache.start, start)
      || !sameCell(cache.goal, target)
    ) {
      cache.path = map.findPath(start, target);
      cache.version = navVersion;
      cache.start = start;
      cache.goal = target;
      pathRecomputes += 1;
    }
    const { path } = cache;
    if (!sameCell(path[path.length - 1], target)) return null;
    if (isLineClear(position, goal)) return { point: goal, final: true };
    // Head for the furthest path cell in plain sight, so open ground is
    // crossed in straight lines rather than grid steps.
    for (let index = Math.min(path.length - 1, 6); index >= 1; index -= 1) {
      const point = map.cellToWorld(path[index].x, path[index].z);
      if (index === 1 || isLineClear(position, point)) return { point, final: false };
    }
    return { point: goal, final: true };
  }

  function isPlayerInHall() {
    const cell = map.worldToCell(state.player);
    return hall.isInterior(cell.x, cell.z);
  }

  // From inside the hall the outside shows only through the door, and only
  // from the cells lined up with it.
  function updateOutsideVisibility() {
    const cell = map.worldToCell(camera.position);
    const deepInside = hall.isInterior(cell.x, cell.z)
      && !(Math.abs(cell.x - HALL.door.x) <= 1 && cell.z <= HALL.entry.z + 1);
    outside.visible = !deepInside;
  }

  function isCameraNearHall() {
    const { x, z } = camera.position;
    return x > HALL.minX * CELL - CELL / 2 - 1
      && x < HALL.maxX * CELL + CELL / 2 + 1
      && z > HALL.minZ * CELL - CELL / 2 - 1
      && z < HALL.maxZ * CELL + CELL / 2 + 1;
  }

  function chooseSpawn(force = false) {
    const mirrorAllowed = force || (
      isPlayerInHall()
      && shift.phase === "idle"
      && state.time >= nextMirrorSpawn
      && Math.random() < FUNHOUSE_TUNING.mirrorSpawnChance
    );
    const mirror = mirrorAllowed ? pickMirrorFace() : null;
    if (mirror) {
      nextMirrorSpawn = state.time + FUNHOUSE_TUNING.mirrorSpawnCooldown;
      mirrorReservations.push({ cells: [mirror.wallCell, mirror.freeCell], until: state.time + 4 });
      return { x: mirror.exit.x, z: mirror.exit.z, mirror };
    }
    const far = SPAWN_POINTS.filter(([x, z]) => Math.hypot(x - state.player.x, z - state.player.z) > 18);
    const [x, z] = (far.length ? far : SPAWN_POINTS)[Math.floor(Math.random() * (far.length || SPAWN_POINTS.length))];
    return { x, z, mirror: null };
  }

  function pickMirrorFace() {
    const zombieCells = state.modelZombies
      .filter((zombie) => zombie.group.visible)
      .map((zombie) => zombie.group.position);
    const faces = hall.getMirrorFaces().filter(({ free }) => {
      const point = map.cellToWorld(free.x, free.z);
      const distance = Math.hypot(point.x - state.player.x, point.z - state.player.z);
      if (distance < 4 || distance > 14) return false;
      if (isReserved(free) || sameCell(free, HALL.entry) || sameCell(free, HALL.shard)) return false;
      return zombieCells.every((position) => position.distanceTo(point) > 2.5);
    });
    if (!faces.length) return null;
    const { wall, free } = faces[Math.floor(Math.random() * faces.length)];
    const wallPoint = map.cellToWorld(wall.x, wall.z);
    const exit = map.cellToWorld(free.x, free.z);
    const normal = exit.clone().sub(wallPoint).normalize();
    return {
      wallCell: wall,
      freeCell: free,
      face: wallPoint.clone().addScaledVector(normal, CELL / 2),
      inside: wallPoint.clone().addScaledVector(normal, CELL / 2 - 0.8),
      normal,
      exit,
    };
  }

  function isReserved(cell) {
    return mirrorReservations.some((reservation) => (
      reservation.until > state.time && reservation.cells.some((reserved) => sameCell(reserved, cell))
    ));
  }

  // ---------- shift ----------

  function reservedCells() {
    const reserved = new Set();
    const reserve = (cell) => reserved.add(`${cell.x},${cell.z}`);
    reserveCircle(reserve, state.player, PLAYER_RADIUS + SHIFT_CLEARANCE);
    reserveCircle(reserve, camera.position, 0.3 + SHIFT_CLEARANCE);
    state.modelZombies.forEach((zombie) => {
      if (!zombie.group.visible) return;
      reserveCircle(reserve, zombie.group.position, ZOMBIE_RADIUS + SHIFT_CLEARANCE);
      reserve(map.worldToCell(zombie.group.position));
      const next = zombie.funhousePath?.path?.[1];
      if (next) reserve(next);
    });
    state.mirrorKeys.forEach((key) => {
      if (!key.collected) reserve(map.worldToCell(key.group.position));
    });
    reserve(HALL.door);
    reserve(HALL.entry);
    mirrorReservations.forEach((reservation) => {
      if (reservation.until > state.time) reservation.cells.forEach(reserve);
    });
    return reserved;
  }

  function reserveCircle(reserve, position, radius) {
    const minX = Math.floor((position.x - radius) / CELL - 0.5);
    const maxX = Math.ceil((position.x + radius) / CELL + 0.5);
    const minZ = Math.floor((position.z - radius) / CELL - 0.5);
    const maxZ = Math.ceil((position.z + radius) / CELL + 0.5);
    for (let z = minZ; z <= maxZ; z += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const closestX = THREE.MathUtils.clamp(position.x, x * CELL - CELL / 2, x * CELL + CELL / 2);
        const closestZ = THREE.MathUtils.clamp(position.z, z * CELL - CELL / 2, z * CELL + CELL / 2);
        if (Math.hypot(position.x - closestX, position.z - closestZ) < radius) reserve({ x, z });
      }
    }
  }

  function getShiftGoals() {
    const goals = [nearestOpenCell(EXIT_CELL), HALL.door];
    state.mirrorKeys.forEach((key) => {
      if (!key.collected) goals.push(nearestOpenCell(map.worldToCell(key.group.position)));
    });
    return goals;
  }

  function planShift() {
    const [min, max] = FUNHOUSE_TUNING.shiftMoves;
    return hall.planShift({
      reserved: reservedCells(),
      start: nearestOpenCell(map.worldToCell(state.player)),
      goals: getShiftGoals(),
      count: min + Math.floor(Math.random() * (max - min + 1)),
    });
  }

  function beginShift() {
    shift.lastMoves = planShift();
    hall.beginShift(shift.lastMoves);
    navVersion += 1;
  }

  function finishShift() {
    hall.finishShift();
    navVersion += 1;
    shift.count += 1;
    ensureNobodyInWalls();
  }

  // Safety net: the planner never targets an occupied cell, so this should
  // never move anyone. It is counted so tests can assert that.
  function ensureNobodyInWalls() {
    if (map.collides(state.player.x, state.player.z, PLAYER_RADIUS)) {
      const cell = nearestOpenCell(map.worldToCell(state.player));
      const point = map.cellToWorld(cell.x, cell.z);
      state.player.set(point.x, state.player.y, point.z);
      safetyCorrections += 1;
    }
    state.modelZombies.forEach((zombie) => {
      if (!zombie.group.visible || zombie.status === "emerging") return;
      const cell = map.worldToCell(zombie.group.position);
      if (grid[cell.z][cell.x] !== "#") return;
      const open = nearestOpenCell(cell);
      const point = map.cellToWorld(open.x, open.z);
      zombie.group.position.set(point.x, 0, point.z);
      zombie.cell = open;
      safetyCorrections += 1;
    });
  }

  function updateShift(dt) {
    const { shiftWarning, shiftBlackout, shiftInterval } = FUNHOUSE_TUNING;
    if (shift.phase === "idle") {
      shift.timer -= dt;
      if (shift.timer <= shiftWarning) {
        shift.phase = "warning";
        shift.elapsed = 0;
        onShiftWarning();
      }
    } else if (shift.phase === "warning") {
      shift.timer -= dt;
      shift.elapsed += dt;
      if (shift.timer <= 0) {
        shift.phase = "blackout";
        shift.elapsed = 0;
        beginShift();
      }
    } else if (shift.phase === "blackout") {
      shift.elapsed += dt;
      hall.updateShift(Math.min(1, shift.elapsed / (shiftBlackout * 0.85)));
      if (shift.elapsed >= shiftBlackout) {
        finishShift();
        shift.phase = "idle";
        shift.timer = shiftInterval;
      }
    }
  }

  // ---------- carousel ----------

  function activateFunhouseLever() {
    if (!state.running || state.paused || state.theme !== "funhouse") return false;
    if (!isNearLever() || carouselState.running || carouselState.cooldown > 0) return false;
    carouselState.running = true;
    carouselState.remaining = FUNHOUSE_TUNING.carouselDuration;
    leverUsed = true;
    hidePrompt();
    showObjectiveMessage("The carousel is playing");
    onCarouselStarted(FUNHOUSE_TUNING.carouselDuration, new THREE.Vector3(CAROUSEL.x, 1.5, CAROUSEL.z));
    return true;
  }

  function isNearLever() {
    return Math.hypot(state.player.x - LEVER.x, state.player.z - LEVER.z) < LEVER_RADIUS;
  }

  function updateCarousel(dt, time) {
    if (carouselState.running) {
      carouselState.remaining -= dt;
      if (carouselState.remaining <= 0) {
        carouselState.running = false;
        carouselState.remaining = 0;
        carouselState.cooldown = FUNHOUSE_TUNING.carouselCooldown;
      }
    } else {
      carouselState.cooldown = Math.max(0, carouselState.cooldown - dt);
    }
    const targetSpeed = carouselState.running ? 0.75 : 0;
    carouselState.speed = THREE.MathUtils.lerp(carouselState.speed, targetSpeed, 1 - Math.exp(-dt * 1.4));
    if (carouselState.speed < 0.002) carouselState.speed = 0;
    carouselState.angle += carouselState.speed * dt;
    carousel.rotor.rotation.y = -carouselState.angle;
    const motion = carouselState.speed / 0.75;
    carousel.horses.forEach((horse) => {
      horse.body.position.y = 1.1 + Math.sin(carouselState.angle * 4 + horse.phase) * 0.22 * motion;
    });

    const on = carouselState.running ? lightLevel : 0;
    carouselLight.intensity = 9 * on * (0.85 + Math.sin(time * 9) * 0.15);
    for (let index = 0; index < 28; index += 1) {
      const chase = carouselState.running && (index + Math.floor(time * 8)) % 3 !== 0;
      carousel.tempColor.setHex(chase ? BULB_PALETTE[index % 6] : 0x231a12)
        .multiplyScalar(chase ? on : 1);
      carousel.bulbMesh.setColorAt(index, carousel.tempColor);
    }
    carousel.bulbMesh.instanceColor.needsUpdate = true;

    const ready = !carouselState.running && carouselState.cooldown <= 0;
    lever.pivot.rotation.z = THREE.MathUtils.lerp(lever.pivot.rotation.z, ready ? -0.55 : 0.55, 1 - Math.exp(-dt * 8));
    lever.lamp.material.color.setHex(ready ? 0x5cff7a : carouselState.running ? 0xffb43a : 0xff3048);

    // The carousel shard rides the platform.
    const key = state.mirrorKeys.find((candidate) => candidate.site === "carousel");
    if (key) {
      const angle = SHARD_SITES.carousel.angle + carouselState.angle;
      key.group.position.x = CAROUSEL.x + Math.cos(angle) * SHARD_SITES.carousel.radius;
      key.group.position.z = CAROUSEL.z + Math.sin(angle) * SHARD_SITES.carousel.radius;
    }
  }

  function updatePrompt() {
    const show = !leverUsed && isNearLever() && !carouselState.running && carouselState.cooldown <= 0;
    if (show && !promptShown) {
      interactionPrompt.textContent = "E - Start the carousel";
      interactionPrompt.classList.add("visible");
      promptShown = true;
    } else if (!show && promptShown) {
      hidePrompt();
    }
  }

  function hidePrompt() {
    if (!promptShown) return;
    interactionPrompt.classList.remove("visible");
    promptShown = false;
  }

  // ---------- atmosphere ----------

  function updateLightLevel(time) {
    if (shift.phase === "warning") {
      // Strobing that gets worse as the blackout nears.
      const progress = shift.elapsed / FUNHOUSE_TUNING.shiftWarning;
      const flicker = Math.sin(time * 31) + Math.sin(time * 57.3) > 0.6 - progress * 1.4;
      lightLevel = flicker ? 0.12 : 1 - progress * 0.35;
    } else if (shift.phase === "blackout") {
      lightLevel = 0.03;
    } else {
      lightLevel = 1;
    }
    if (worldLights) {
      worldLights.hemisphere.intensity = HEMISPHERE.intensity * Math.max(lightLevel, 0.08);
      worldLights.sun.intensity = MOONLIGHT.intensity * Math.max(lightLevel, 0.08);
    }
    fairLights.forEach((light, index) => {
      light.intensity = light.userData.base * lightLevel * (0.88 + Math.sin(time * 2.3 + index * 1.7) * 0.12);
    });
    hallLights.forEach((light, index) => {
      light.intensity = light.userData.base * lightLevel * (0.8 + Math.sin(time * 1.3 + index * 2) * 0.2);
    });
    const tentFlicker = Math.sin(time * 13) * Math.sin(time * 7.7) > 0.85 ? 0.3 : 1;
    bigTopLight.intensity = 7 * lightLevel * tentFlicker;
  }

  function updateBulbs(time) {
    if (time < flickerClock) return;
    flickerClock = time + 1 / 24;
    bulbs.strings.forEach((string) => {
      if (time >= string.nextCheck) {
        string.nextCheck = time + 1;
        if (time >= string.darkUntil && Math.random() < 0.035) {
          string.darkUntil = time + 1.5 + Math.random() * 4;
        }
      }
      const dark = time < string.darkUntil;
      for (let index = string.start; index < string.start + string.count; index += 1) {
        let brightness = dark ? 0.04 : 1;
        if (bulbs.loose[index] && Math.random() < 0.35) brightness = Math.random() < 0.5 ? 0.06 : 0.5;
        brightness *= lightLevel;
        bulbs.tempColor.copy(bulbs.baseColors[index]).multiplyScalar(brightness);
        bulbs.mesh.setColorAt(index, bulbs.tempColor);
        bulbs.tempColor.toArray(bulbs.halos.geometry.attributes.color.array, index * 3);
      }
    });
    bulbs.mesh.instanceColor.needsUpdate = true;
    bulbs.halos.geometry.attributes.color.needsUpdate = true;
  }

  function updateGate(dt) {
    mouthOpen = THREE.MathUtils.lerp(mouthOpen, state.exitUnlocked ? 1 : 0, 1 - Math.exp(-dt * 2.2));
    if (Math.abs(mouthOpen - (state.exitUnlocked ? 1 : 0)) < 0.001) mouthOpen = state.exitUnlocked ? 1 : 0;
    const { upperJaw, lowerJaw, glow, mouthHeight, jawHeight } = gate;
    upperJaw.position.set(0, mouthHeight - jawHeight / 2 + mouthOpen * (jawHeight + 0.2), -0.08);
    lowerJaw.position.set(0, jawHeight / 2 - mouthOpen * (jawHeight + 0.1), -0.08);
    glow.material.color.setRGB(0.02 + mouthOpen * 0.2, 0.01 + mouthOpen * 0.95, 0.02 + mouthOpen * 0.45);
  }

  function updateFunhouse(dt, time) {
    if (state.theme !== "funhouse") return;
    updateShift(dt);
    updateLightLevel(time);
    updateBulbs(time);
    updateCarousel(dt, time);
    updatePrompt();
    updateGate(dt);
    updateOutsideVisibility();
    ferrisWheel.wheel.rotation.z += dt * 0.03;
    ferrisWheel.cars.forEach((car) => {
      car.rotation.z = -ferrisWheel.wheel.rotation.z;
    });
    for (let index = mirrorReservations.length - 1; index >= 0; index -= 1) {
      if (mirrorReservations[index].until <= state.time) mirrorReservations.splice(index, 1);
    }
  }

  function resetFunhouse() {
    hall.reset();
    navVersion += 1;
    Object.assign(shift, { phase: "idle", timer: FUNHOUSE_TUNING.shiftInterval, elapsed: 0, lastMoves: [] });
    Object.assign(carouselState, { running: false, remaining: 0, cooldown: 0, angle: 0, speed: 0 });
    mirrorReservations.length = 0;
    nextMirrorSpawn = 0;
    leverUsed = false;
    lightLevel = 1;
    hidePrompt();
    if (gate) {
      mouthOpen = 0;
      updateGate(0);
    }
    if (carousel) {
      carousel.rotor.rotation.y = 0;
      updateCarousel(0, 0);
    }
  }

  function setFunhouseVisibility(visible) {
    root.visible = visible;
    outside.visible = true;
    if (!visible) hidePrompt();
  }

  function getFunhouseKeyPositions() {
    const hallShard = new THREE.Vector3(SHARD_SITES.hall.x, 0, SHARD_SITES.hall.z);
    hallShard.site = "hall";
    const { radius, angle } = SHARD_SITES.carousel;
    const carouselShard = new THREE.Vector3(
      CAROUSEL.x + Math.cos(angle) * radius,
      0,
      CAROUSEL.z + Math.sin(angle) * radius,
    );
    carouselShard.site = "carousel";
    const bigTopShard = new THREE.Vector3(SHARD_SITES.bigTop.x, 0, SHARD_SITES.bigTop.z);
    bigTopShard.site = "bigTop";
    return [hallShard, carouselShard, bigTopShard];
  }

  const navigation = {
    worldToCell: map.worldToCell,
    getStartPosition,
    chooseSpawn,
    getZombieGoal,
    getNextWaypoint,
  };

  return {
    funhouseSolids,
    funhouseGroundTexture,
    navigation,
    buildFunhouse,
    setFunhouseVisibility,
    resetFunhouse,
    updateFunhouse,
    activateFunhouseLever,
    isFunhouseBlocked,
    getFunhouseKeyPositions,
    // For tests and tuning.
    debug: {
      grid,
      map,
      hall,
      HALL,
      CAROUSEL,
      LEVER,
      EXIT_CELL,
      shift,
      carousel: carouselState,
      getNavVersion: () => navVersion,
      getPathRecomputes: () => pathRecomputes,
      getSafetyCorrections: () => safetyCorrections,
      getLightLevel: () => lightLevel,
      getMouthOpen: () => mouthOpen,
      getShiftGoals,
      nearestOpenCell,
      isLineClear,
      isPlayerInHall,
      chooseSpawn,
      shiftNow() {
        beginShift();
        const moves = shift.lastMoves;
        hall.updateShift(1);
        finishShift();
        return moves;
      },
      triggerShift() {
        shift.phase = "idle";
        shift.timer = FUNHOUSE_TUNING.shiftWarning + 0.01;
      },
    },
  };
}

function sameCell(a, b) {
  return Boolean(a && b && a.x === b.x && a.z === b.z);
}

function distanceToSegment(x, z, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared ? THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / lengthSquared, 0, 1) : 0;
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

// A carousel horse from a few boxes, merged into one mesh.
function createHorseGeometry() {
  const part = (width, height, depth, x, y, z, rotationX = 0) => {
    const geometry = new THREE.BoxGeometry(width, height, depth);
    geometry.rotateX(rotationX);
    geometry.translate(x, y, z);
    return geometry;
  };
  return mergeGeometries([
    part(0.34, 0.42, 1.05, 0, 0, 0),
    part(0.2, 0.55, 0.26, 0, 0.36, 0.45, -0.5),
    part(0.22, 0.24, 0.48, 0, 0.62, 0.66, 0.25),
    part(0.08, 0.55, 0.08, -0.11, -0.38, 0.4, -0.7),
    part(0.08, 0.55, 0.08, 0.11, -0.38, 0.38, -0.4),
    part(0.08, 0.55, 0.08, -0.11, -0.38, -0.4, 0.6),
    part(0.08, 0.55, 0.08, 0.11, -0.38, -0.42, 0.3),
    part(0.06, 0.45, 0.06, 0, 0.05, -0.6, 0.9),
    part(0.36, 0.06, 0.4, 0, 0.24, -0.05),
  ]);
}
