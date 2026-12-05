import * as THREE from "three";
import {
  CELL,
  MAZE,
  WALL_HEIGHT,
  mirrorCells,
} from "../core/constants.js";

// Grid map shared by every grid world: one character per cell, cell (x, z)
// centred at (x * cellSize, z * cellSize). `blocked` tiles stop paths,
// `solid` tiles stop movement.
export function createGridMap(grid, cellSize, {
  blocked = "#",
  solid = blocked,
} = {}) {
  const rows = grid.length;
  const cols = grid[0].length;
  const directions = [
    { x: 1, z: 0 },
    { x: -1, z: 0 },
    { x: 0, z: 1 },
    { x: 0, z: -1 },
  ];

  function cellToWorld(x, z) {
    return new THREE.Vector3(x * cellSize, 0, z * cellSize);
  }

  function worldToCell(position) {
    return {
      x: THREE.MathUtils.clamp(Math.round(position.x / cellSize), 0, cols - 1),
      z: THREE.MathUtils.clamp(Math.round(position.z / cellSize), 0, rows - 1),
    };
  }

  function isWall(x, z) {
    return z < 0 || z >= rows || x < 0 || x >= cols || blocked.includes(grid[z][x]);
  }

  function isSolid(x, z) {
    return z < 0 || z >= rows || x < 0 || x >= cols || solid.includes(grid[z][x]);
  }

  function collides(x, z, radius) {
    const checks = [
      [x - radius, z - radius],
      [x + radius, z - radius],
      [x - radius, z + radius],
      [x + radius, z + radius],
    ];
    return checks.some(([px, pz]) => (
      isSolid(Math.round(px / cellSize), Math.round(pz / cellSize))
    ));
  }

  function findPath(start, goal) {
    const key = (cell) => `${cell.x},${cell.z}`;
    const queue = [start];
    const cameFrom = new Map([[key(start), null]]);

    while (queue.length) {
      const current = queue.shift();
      if (current.x === goal.x && current.z === goal.z) break;
      for (const direction of directions) {
        const next = {
          x: current.x + direction.x,
          z: current.z + direction.z,
        };
        const nextKey = key(next);
        if (isWall(next.x, next.z) || cameFrom.has(nextKey)) continue;
        cameFrom.set(nextKey, current);
        queue.push(next);
      }
    }

    const path = [];
    let current = goal;
    while (current && cameFrom.has(key(current))) {
      path.unshift(current);
      current = cameFrom.get(key(current));
    }
    return path.length ? path : [start];
  }

  return {
    rows,
    cols,
    cellSize,
    cellToWorld,
    worldToCell,
    isWall,
    isSolid,
    collides,
    findPath,
  };
}

// Path following on a grid map, shared by the grid worlds. Each zombie keeps
// its path in zombie[cacheKey]; it is recomputed when the zombie or its goal
// changes cell, or when getVersion() changes (the world's grid changed).
export function createGridNavigator(map, { cacheKey, getVersion = () => 0 }) {
  const { cellSize } = map;
  let recomputes = 0;

  function isNavBlocked(x, z, radius) {
    return [
      [x - radius, z - radius],
      [x + radius, z - radius],
      [x - radius, z + radius],
      [x + radius, z + radius],
    ].some(([px, pz]) => map.isWall(Math.round(px / cellSize), Math.round(pz / cellSize)));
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

  // The next point to walk toward, or null when the goal is unreachable.
  function getNextWaypoint(zombie, goal) {
    const position = zombie.group.position;
    const start = map.worldToCell(position);
    const target = nearestOpenCell(map.worldToCell(goal));
    const version = getVersion();
    const cache = zombie[cacheKey] ?? (zombie[cacheKey] = { version: -1, start: null, goal: null, path: [] });
    if (
      cache.version !== version
      || !sameCell(cache.start, start)
      || !sameCell(cache.goal, target)
    ) {
      cache.path = map.findPath(start, target);
      cache.version = version;
      cache.start = start;
      cache.goal = target;
      recomputes += 1;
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

  return {
    isLineClear,
    nearestOpenCell,
    getNextWaypoint,
    getRecomputes: () => recomputes,
  };
}

function sameCell(a, b) {
  return Boolean(a && b && a.x === b.x && a.z === b.z);
}

export function createMazeSystem({
  state,
  scene,
  renderer,
  camera,
  floorMaterial,
  ceilingMaterial,
  wallMaterial,
  mirrorMaterial,
  exitMaterial,
}) {
  const grid = MAZE.map((row) => row.split(""));
  const {
    rows,
    cols,
    cellToWorld,
    worldToCell,
    isWall,
    collides: collidesWithMaze,
    findPath,
  } = createGridMap(grid, CELL);
  const wallMeshes = [];
  const mirrorMeshes = [];
  const fluorescentLights = [];
  const cubeRenderTarget = new THREE.WebGLCubeRenderTarget(256);
  const cubeCamera = new THREE.CubeCamera(0.1, 80, cubeRenderTarget);
  let mirrorCaptureNeeded = true;
  // Mirror sets per theme: the maze's own walls, plus any registered by other
  // grid worlds. All share this one cube camera and its env map.
  const mirrorSources = {
    mirror: { meshes: mirrorMeshes, isActive: () => true },
  };

  mirrorMaterial.envMap = cubeRenderTarget.texture;
  mirrorMaterial.needsUpdate = true;
  scene.add(cubeCamera);

  function buildMaze() {
    state.mazeKeyCandidates.length = 0;

    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(cols * CELL, rows * CELL),
      floorMaterial,
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(
      (cols * CELL) / 2 - CELL / 2,
      -0.03,
      (rows * CELL) / 2 - CELL / 2,
    );
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const ceilingMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(cols * CELL, rows * CELL),
      ceilingMaterial,
    );
    ceilingMesh.rotation.x = Math.PI / 2;
    ceilingMesh.position.set(
      (cols * CELL) / 2 - CELL / 2,
      WALL_HEIGHT,
      (rows * CELL) / 2 - CELL / 2,
    );
    scene.add(ceilingMesh);

    const wallGeometry = new THREE.BoxGeometry(CELL, WALL_HEIGHT, CELL);
    for (let z = 0; z < rows; z += 1) {
      for (let x = 0; x < cols; x += 1) {
        const tile = grid[z][x];
        const position = cellToWorld(x, z);
        if (tile !== "#") {
          state.mazeKeyCandidates.push({ x, z, tile });
        }
        if (tile === "#") {
          const material = mirrorCells.has(`${x},${z}`) ? mirrorMaterial : wallMaterial;
          const wall = new THREE.Mesh(wallGeometry, material);
          wall.position.set(position.x, WALL_HEIGHT / 2, position.z);
          wall.castShadow = true;
          wall.receiveShadow = true;
          wall.userData.isMirrorWall = material === mirrorMaterial;
          wallMeshes.push(wall);
          if (material === mirrorMaterial) mirrorMeshes.push(wall);
          scene.add(wall);
        }
        if (tile === "S") {
          state.player.copy(position).setY(1.45);
          state.playerStart.copy(state.player);
        }
        if (tile === "E") {
          state.exit.copy(position);
          const marker = new THREE.Mesh(
            new THREE.CylinderGeometry(1.1, 1.1, 0.18, 32),
            exitMaterial,
          );
          marker.position.set(position.x, 0.08, position.z);
          scene.add(marker);
          state.exitMarker = marker;

          const beacon = new THREE.PointLight(0x61ff9e, 4, 12);
          beacon.position.set(position.x, 1.8, position.z);
          scene.add(beacon);
          state.exitBeacon = beacon;
        }
      }
    }

    addFluorescentLights();
    return { floorMesh, ceilingMesh };
  }

  function setMazeVisibility(visible) {
    mirrorCaptureNeeded = true;
    wallMeshes.forEach((wall) => {
      wall.visible = visible;
      wall.material = wall.userData.isMirrorWall ? mirrorMaterial : wallMaterial;
    });
    fluorescentLights.forEach((object) => {
      object.visible = visible;
    });
  }

  function renderMirrors() {
    const source = mirrorSources[state.theme];
    if (!source) return;
    if ((!state.running || state.paused) && !mirrorCaptureNeeded) return;
    // Out of sight of its mirrors, a world keeps its last capture.
    if (!mirrorCaptureNeeded && !source.isActive()) return;
    mirrorCaptureNeeded = false;
    cubeCamera.position.copy(camera.position);
    // A world whose walls are all mirrors swaps in a stand-in material, so
    // reflections still show walls; the maze hides its few mirrors instead.
    const { meshes, captureMaterial } = source;
    meshes.forEach((mesh) => {
      if (captureMaterial) {
        mesh.userData.liveMaterial = mesh.material;
        mesh.material = captureMaterial;
      } else {
        mesh.visible = false;
      }
    });
    cubeCamera.update(renderer, scene);
    meshes.forEach((mesh) => {
      if (captureMaterial) {
        mesh.material = mesh.userData.liveMaterial;
      } else {
        mesh.visible = true;
      }
    });
  }

  function addMirrorSource(theme, meshes, isActive = () => true, captureMaterial = null) {
    mirrorSources[theme] = { meshes, isActive, captureMaterial };
  }

  function requestMirrorCapture() {
    mirrorCaptureNeeded = true;
  }

  function addFluorescentLights() {
    const stripMaterial = new THREE.MeshBasicMaterial({ color: 0xd9fffb });
    const stripGeometry = new THREE.BoxGeometry(2.4, 0.05, 0.18);
    for (let z = 1; z < rows - 1; z += 2) {
      for (let x = 1; x < cols - 1; x += 3) {
        if (isWall(x, z)) continue;
        const position = cellToWorld(x, z);
        const strip = new THREE.Mesh(stripGeometry, stripMaterial);
        strip.position.set(position.x, WALL_HEIGHT - 0.05, position.z);
        scene.add(strip);
        fluorescentLights.push(strip);
        const lamp = new THREE.PointLight(0xd8fffb, 0.85, 8);
        lamp.position.set(position.x, WALL_HEIGHT - 0.3, position.z);
        scene.add(lamp);
        fluorescentLights.push(lamp);
      }
    }
  }

  return {
    wallMeshes,
    environmentMap: cubeRenderTarget.texture,
    buildMaze,
    setMazeVisibility,
    renderMirrors,
    addMirrorSource,
    requestMirrorCapture,
    cubeCamera,
    cellToWorld,
    worldToCell,
    isWall,
    collidesWithMaze,
    findPath,
  };
}
