import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { WALL_HEIGHT } from "../core/constants.js";

// The Hall of Mirrors: a small mirror maze inside the Funhouse grid. Its walls
// are cells of the shared grid ("#"), so the grid's collision and BFS from
// maze.js apply unchanged. Interior walls can shift; the outer ring cannot.

// Rows from z = minZ (the door side, south) to z = maxZ. "D" is the door,
// "K" the shard's cell. Both are open floor.
const HALL_ROWS = [
  "####D####",
  "#.......#",
  "#.###.#.#",
  "#.#...#.#",
  "#.#.#.###",
  "#...#..K#",
  "#########",
];

export const HALL = {
  minX: 8,
  maxX: 8 + HALL_ROWS[0].length - 1,
  minZ: 7,
  maxZ: 7 + HALL_ROWS.length - 1,
  door: findTile("D"),
  shard: findTile("K"),
};
HALL.entry = { x: HALL.door.x, z: HALL.door.z + 1 };

function findTile(tile) {
  for (let row = 0; row < HALL_ROWS.length; row += 1) {
    const column = HALL_ROWS[row].indexOf(tile);
    if (column >= 0) return { x: 8 + column, z: 7 + row };
  }
  return null;
}

const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const key = (x, z) => `${x},${z}`;

export function createHall({
  grid,
  map,
  cellSize,
  group,
  mirrorMaterial,
  facadeMaterial,
}) {
  const mirrorMeshes = [];
  const wallsByCell = new Map();
  const homeCells = [];
  let activeMoves = [];

  function isInterior(x, z) {
    return x > HALL.minX && x < HALL.maxX && z > HALL.minZ && z < HALL.maxZ;
  }

  function isInHall(x, z) {
    return x >= HALL.minX && x <= HALL.maxX && z >= HALL.minZ && z <= HALL.maxZ;
  }

  // The fixed outer ring is merged into two meshes (mirror faces inside,
  // painted facade outside) to keep draw calls low. Each interior wall is its
  // own single-material mesh so it can move.
  function build() {
    const wallGeometry = new THREE.BoxGeometry(cellSize, WALL_HEIGHT, cellSize);
    const mirrorFaces = [];
    const facadeFaces = [];
    const isRingWall = (x, z) => (
      isInHall(x, z) && !isInterior(x, z) && HALL_ROWS[z - HALL.minZ][x - HALL.minX] === "#"
    );
    HALL_ROWS.forEach((row, rowIndex) => {
      [...row].forEach((tile, columnIndex) => {
        const x = HALL.minX + columnIndex;
        const z = HALL.minZ + rowIndex;
        grid[z][x] = tile === "#" ? "#" : ".";
        if (tile !== "#") return;
        const position = map.cellToWorld(x, z);
        if (isInterior(x, z)) {
          const wall = new THREE.Mesh(wallGeometry, mirrorMaterial);
          wall.position.set(position.x, WALL_HEIGHT / 2, position.z);
          wall.userData.cell = { x, z };
          group.add(wall);
          mirrorMeshes.push(wall);
          wallsByCell.set(key(x, z), wall);
          homeCells.push({ x, z, wall });
          return;
        }
        // Ring cell: one plane per side that is not against another ring cell.
        ORTHOGONAL.forEach(([dx, dz]) => {
          const nx = x + dx;
          const nz = z + dz;
          if (isRingWall(nx, nz)) return;
          const face = new THREE.PlaneGeometry(cellSize, WALL_HEIGHT);
          face.rotateY(Math.atan2(dx, dz));
          face.translate(position.x + (dx * cellSize) / 2, WALL_HEIGHT / 2, position.z + (dz * cellSize) / 2);
          (isInterior(nx, nz) ? mirrorFaces : facadeFaces).push(face);
        });
      });
    });
    const ringMirror = new THREE.Mesh(mergeGeometries(mirrorFaces), mirrorMaterial);
    const ringFacade = new THREE.Mesh(mergeGeometries(facadeFaces), facadeMaterial);
    group.add(ringMirror, ringFacade);
    mirrorMeshes.push(ringMirror);
    return {
      mirrorMeshes,
      solids: [ringMirror, ringFacade, ...homeCells.map(({ wall }) => wall)],
    };
  }

  // Put every interior wall back where the layout has it.
  function reset() {
    activeMoves = [];
    for (let z = HALL.minZ + 1; z < HALL.maxZ; z += 1) {
      for (let x = HALL.minX + 1; x < HALL.maxX; x += 1) grid[z][x] = ".";
    }
    wallsByCell.clear();
    homeCells.forEach(({ x, z, wall }) => {
      grid[z][x] = "#";
      wallsByCell.set(key(x, z), wall);
      placeWall(wall, x, z);
      wall.rotation.y = 0;
    });
  }

  function placeWall(wall, x, z) {
    const position = map.cellToWorld(x, z);
    wall.position.set(position.x, WALL_HEIGHT / 2, position.z);
    wall.userData.cell = { x, z };
  }

  // Choose walls to move. `reserved` holds cells nothing may move onto or
  // sweep through (player, zombies, shards, door). A plan is only returned if
  // every goal stays reachable from `start` once the walls have moved.
  function planShift({ reserved, start, goals, count, attempts = 40 }) {
    const walls = [...wallsByCell.keys()];
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const moves = [];
      const touched = new Set();
      for (const wallKey of shuffle(walls.slice())) {
        if (moves.length >= count) break;
        const [x, z] = wallKey.split(",").map(Number);
        const move = pickMove(x, z, reserved, touched);
        if (!move) continue;
        moves.push(move);
        [move.from, move.to, ...move.sweep].forEach((cell) => touched.add(key(cell.x, cell.z)));
      }
      if (moves.length === 0) continue;
      if (isSolvableAfter(moves, start, goals)) return moves;
    }
    return [];
  }

  function pickMove(x, z, reserved, touched) {
    if (touched.has(key(x, z)) || reserved.has(key(x, z))) return null;
    const options = shuffle([
      ...ORTHOGONAL.map(([dx, dz]) => ({ dx, dz, type: "slide" })),
      ...DIAGONAL.map(([dx, dz]) => ({ dx, dz, type: "rotate" })),
    ]);
    for (const { dx, dz, type } of options) {
      const to = { x: x + dx, z: z + dz };
      // A rotation swings the wall 180 degrees about the corner it shares
      // with its target, sweeping one side cell; keep both side cells clear.
      const sweep = type === "rotate" ? [{ x: x + dx, z }, { x, z: z + dz }] : [];
      const cells = [to, ...sweep];
      const clear = cells.every((cell) => (
        isInterior(cell.x, cell.z)
        && grid[cell.z][cell.x] === "."
        && !reserved.has(key(cell.x, cell.z))
        && !touched.has(key(cell.x, cell.z))
      ));
      if (clear) return { from: { x, z }, to, sweep, type, turn: Math.random() < 0.5 ? 1 : -1 };
    }
    return null;
  }

  function isSolvableAfter(moves, start, goals) {
    const previous = moves.map((move) => [grid[move.from.z][move.from.x], grid[move.to.z][move.to.x]]);
    moves.forEach((move) => {
      grid[move.from.z][move.from.x] = ".";
    });
    moves.forEach((move) => {
      grid[move.to.z][move.to.x] = "#";
    });
    const solvable = goals.every((goal) => isReachable(start, goal));
    moves.forEach((move, index) => {
      grid[move.to.z][move.to.x] = previous[index][1];
    });
    moves.forEach((move, index) => {
      grid[move.from.z][move.from.x] = previous[index][0];
    });
    return solvable;
  }

  function isReachable(start, goal) {
    const path = map.findPath(start, goal);
    const last = path[path.length - 1];
    return last.x === goal.x && last.z === goal.z;
  }

  // While walls move, their old cell, new cell and any swept cell all block.
  function beginShift(moves) {
    activeMoves = moves.map((move) => {
      const wall = wallsByCell.get(key(move.from.x, move.from.z));
      [move.to, ...move.sweep].forEach((cell) => {
        grid[cell.z][cell.x] = "#";
      });
      return {
        ...move,
        wall,
        start: map.cellToWorld(move.from.x, move.from.z),
        end: map.cellToWorld(move.to.x, move.to.z),
        pivot: map.cellToWorld(move.from.x, move.from.z)
          .add(map.cellToWorld(move.to.x, move.to.z))
          .multiplyScalar(0.5),
      };
    });
  }

  const offset = new THREE.Vector3();
  function updateShift(progress) {
    const eased = progress * progress * (3 - 2 * progress);
    activeMoves.forEach((move) => {
      if (move.type === "slide") {
        move.wall.position.lerpVectors(move.start, move.end, eased);
      } else {
        const angle = Math.PI * eased * move.turn;
        offset.copy(move.start).sub(move.pivot).applyAxisAngle(THREE.Object3D.DEFAULT_UP, angle);
        move.wall.position.copy(move.pivot).add(offset);
        move.wall.rotation.y = angle;
      }
      move.wall.position.y = WALL_HEIGHT / 2;
    });
  }

  function finishShift() {
    const finished = activeMoves;
    finished.forEach((move) => {
      grid[move.from.z][move.from.x] = ".";
      move.sweep.forEach((cell) => {
        grid[cell.z][cell.x] = ".";
      });
      wallsByCell.delete(key(move.from.x, move.from.z));
    });
    finished.forEach((move) => {
      grid[move.to.z][move.to.x] = "#";
      wallsByCell.set(key(move.to.x, move.to.z), move.wall);
      placeWall(move.wall, move.to.x, move.to.z);
      move.wall.rotation.y = 0;
    });
    activeMoves = [];
    return finished;
  }

  // Wall cells with an open hall cell in front: where a zombie can step out
  // of a mirror. Moving walls are skipped.
  function getMirrorFaces() {
    const moving = new Set(activeMoves.map((move) => key(move.from.x, move.from.z)));
    const faces = [];
    for (let z = HALL.minZ; z <= HALL.maxZ; z += 1) {
      for (let x = HALL.minX; x <= HALL.maxX; x += 1) {
        if (grid[z][x] !== "#" || moving.has(key(x, z))) continue;
        ORTHOGONAL.forEach(([dx, dz]) => {
          const fx = x + dx;
          const fz = z + dz;
          if (isInterior(fx, fz) && grid[fz][fx] === ".") {
            faces.push({ wall: { x, z }, free: { x: fx, z: fz } });
          }
        });
      }
    }
    return faces;
  }

  return {
    mirrorMeshes,
    build,
    reset,
    isInterior,
    isInHall,
    planShift,
    beginShift,
    updateShift,
    finishShift,
    getMirrorFaces,
    getWallCells: () => [...wallsByCell.keys()],
    isShifting: () => activeMoves.length > 0,
  };
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
