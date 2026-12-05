import * as THREE from "three";

// Canvas textures for the Catacombs. Everything is drawn at load time, so the
// world adds no image files. Wall and floor textures come with a matching
// height map, used as a bump map so the flashlight rakes across real relief.
// Geometry UVs are in metres; `metres` is how many metres one tile covers.

const SIZE = 512;

function makeCanvas(width = SIZE, height = SIZE) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return { canvas, context: canvas.getContext("2d") };
}

function toTexture(canvas, metres, { srgb = true } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / metres, 1 / metres);
  texture.anisotropy = 4;
  return texture;
}

const rand = (min, max) => min + Math.random() * (max - min);

function shade(base, amount) {
  const color = new THREE.Color(base);
  color.offsetHSL(rand(-0.01, 0.01), rand(-0.04, 0.04), amount);
  return `#${color.getHexString()}`;
}

// Draw a shape at every position it reaches across the tile edges, so the
// texture repeats without seams.
function wrapped(x, y, reach, draw) {
  for (const ox of [-SIZE, 0, SIZE]) {
    for (const oy of [-SIZE, 0, SIZE]) {
      const px = x + ox;
      const py = y + oy;
      if (px + reach < 0 || px - reach > SIZE || py + reach < 0 || py - reach > SIZE) continue;
      draw(px, py);
    }
  }
}

function speckle(context, count, color, maxSize = 3) {
  context.fillStyle = color;
  for (let i = 0; i < count; i += 1) {
    const size = rand(0.6, maxSize);
    context.fillRect(Math.random() * SIZE, Math.random() * SIZE, size, size);
  }
}

function cracks(context, count, color) {
  context.strokeStyle = color;
  for (let i = 0; i < count; i += 1) {
    let x = Math.random() * SIZE;
    let y = Math.random() * SIZE;
    context.lineWidth = rand(0.6, 1.6);
    context.beginPath();
    context.moveTo(x, y);
    for (let step = 0; step < 5; step += 1) {
      x += rand(-14, 14);
      y += rand(-14, 14);
      context.lineTo(x, y);
    }
    context.stroke();
  }
}

function polygon(context, points) {
  context.beginPath();
  points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
  context.closePath();
}

// Soft blotches of tone: the mottling of old limestone.
function mottle(context, count, size, colors) {
  for (let i = 0; i < count; i += 1) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    const radius = rand(size * 0.4, size);
    const color = colors[Math.floor(Math.random() * colors.length)];
    wrapped(x, y, radius, (px, py) => {
      const blob = context.createRadialGradient(px, py, 0, px, py, radius);
      blob.addColorStop(0, color);
      blob.addColorStop(1, "rgba(0, 0, 0, 0)");
      context.fillStyle = blob;
      context.fillRect(px - radius, py - radius, radius * 2, radius * 2);
    });
  }
}

function roundedBlock(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

// Rough-hewn limestone: worn, rounded blocks in uneven courses, set in
// crumbling mortar, mottled and stained by centuries of damp.
export function createStoneTextures(metres = 2.5) {
  const color = makeCanvas();
  const height = makeCanvas();
  const c = color.context;
  const h = height.context;
  // Mortar: close in tone to the stone, just darker and grittier.
  c.fillStyle = "#2e2821";
  c.fillRect(0, 0, SIZE, SIZE);
  mottle(c, 120, 30, ["rgba(70, 60, 48, 0.5)", "rgba(18, 14, 10, 0.5)"]);
  h.fillStyle = "#1c1c1c";
  h.fillRect(0, 0, SIZE, SIZE);

  const courses = [74, 58, 66, 52, 70, 60, 64, 68];
  let y = 0;
  courses.forEach((courseHeight) => {
    let x = rand(-70, 0);
    while (x < SIZE) {
      const width = rand(70, 150);
      const gap = rand(3, 6);
      const top = y + rand(1, 4);
      const blockHeight = courseHeight - gap - rand(0, 4);
      const base = shade("#7d7362", rand(-0.1, 0.05));
      const relief = Math.floor(rand(170, 225));
      wrapped(x + width / 2, top + blockHeight / 2, width, (px, py) => {
        const left = px - width / 2 + gap / 2;
        const upper = py - blockHeight / 2;
        roundedBlock(c, left, upper, width - gap, blockHeight, rand(6, 14));
        const fill = c.createLinearGradient(0, upper, 0, upper + blockHeight);
        fill.addColorStop(0, base);
        fill.addColorStop(1, shade(base, -0.06));
        c.fillStyle = fill;
        c.fill();
        // Worn, darker edges.
        c.lineWidth = 5;
        c.strokeStyle = "rgba(25, 20, 15, 0.35)";
        c.stroke();
        roundedBlock(h, left, upper, width - gap, blockHeight, 10);
        h.fillStyle = `rgb(${relief},${relief},${relief})`;
        h.fill();
        h.lineWidth = 8;
        h.strokeStyle = "rgba(40, 40, 40, 0.6)";
        h.stroke();
      });
      x += width;
    }
    y += courseHeight;
  });

  // Mottling, pitting and chisel marks across everything.
  mottle(c, 260, 26, [
    "rgba(150, 138, 112, 0.22)",
    "rgba(40, 33, 25, 0.3)",
    "rgba(95, 80, 58, 0.25)",
    "rgba(60, 66, 52, 0.18)",
  ]);
  for (let i = 0; i < 4000; i += 1) {
    const x = Math.random() * SIZE;
    const py = Math.random() * SIZE;
    const size = rand(0.6, 2);
    const dark = Math.random() < 0.6;
    c.fillStyle = dark ? `rgba(20, 15, 10, ${rand(0.08, 0.25)})` : `rgba(200, 188, 160, ${rand(0.05, 0.14)})`;
    c.fillRect(x, py, size, size);
    h.fillStyle = dark ? "rgba(0, 0, 0, 0.18)" : "rgba(255, 255, 255, 0.12)";
    h.fillRect(x, py, size, size);
  }
  cracks(c, 10, "rgba(18, 13, 9, 0.35)");
  // Damp streaks and soot running down from the ceiling.
  for (let i = 0; i < 18; i += 1) {
    const x = Math.random() * SIZE;
    const width = rand(8, 40);
    const streak = c.createLinearGradient(0, 0, 0, SIZE * rand(0.3, 0.9));
    streak.addColorStop(0, `rgba(16, 18, 13, ${rand(0.25, 0.5)})`);
    streak.addColorStop(1, "rgba(16, 18, 13, 0)");
    c.fillStyle = streak;
    c.fillRect(x, 0, width, SIZE);
  }
  return {
    map: toTexture(color.canvas, metres),
    bump: toTexture(height.canvas, metres, { srgb: false }),
  };
}

// Worn flagstones on a lattice with jittered, shared corners (so the tile
// repeats), packed dirt in the gaps and a few bone fragments.
export function createFloorTextures(metres = 4.5) {
  const color = makeCanvas();
  const height = makeCanvas();
  const c = color.context;
  const h = height.context;
  c.fillStyle = "#231c15";
  c.fillRect(0, 0, SIZE, SIZE);
  h.fillStyle = "#202020";
  h.fillRect(0, 0, SIZE, SIZE);

  const cells = 4;
  const step = SIZE / cells;
  const jitter = Array.from({ length: cells }, () => Array.from({ length: cells }, () => [rand(-18, 18), rand(-18, 18)]));
  const corner = (i, j) => {
    const [dx, dy] = jitter[((j % cells) + cells) % cells][((i % cells) + cells) % cells];
    return [i * step + dx, j * step + dy];
  };
  for (let j = 0; j < cells; j += 1) {
    for (let i = 0; i < cells; i += 1) {
      const points = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
      const center = points.reduce((sum, [x, y]) => [sum[0] + x / 4, sum[1] + y / 4], [0, 0]);
      const inset = points.map(([x, y]) => [x + (center[0] - x) * 0.06, y + (center[1] - y) * 0.06]);
      const fill = shade("#4d453a", rand(-0.07, 0.04));
      const relief = Math.floor(rand(160, 210));
      wrapped(center[0], center[1], step * 1.3, (px, py) => {
        const moved = inset.map(([x, y]) => [x + px - center[0], y + py - center[1]]);
        polygon(c, moved);
        c.fillStyle = fill;
        c.fill();
        polygon(h, moved);
        h.fillStyle = `rgb(${relief},${relief},${relief})`;
        h.fill();
      });
    }
  }
  speckle(c, 1800, "rgba(12, 9, 6, 0.3)", 4);
  speckle(c, 500, "rgba(170, 155, 125, 0.1)", 2);
  cracks(c, 18, "rgba(10, 8, 6, 0.6)");
  // Bone fragments trodden into the dirt.
  for (let i = 0; i < 16; i += 1) {
    c.save();
    c.translate(Math.random() * SIZE, Math.random() * SIZE);
    c.rotate(Math.random() * Math.PI);
    c.fillStyle = shade("#b3a17c", rand(-0.12, 0));
    c.fillRect(-rand(5, 14), -1.5, rand(10, 28), 3);
    c.restore();
  }
  return {
    map: toTexture(color.canvas, metres),
    bump: toTexture(height.canvas, metres, { srgb: false }),
  };
}

// Rough, sooty rock for the ceiling.
export function createRockTexture(metres = 3) {
  const { canvas, context } = makeCanvas(256, 256);
  context.fillStyle = "#1e1914";
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i += 1) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const radius = rand(4, 22);
    const blob = context.createRadialGradient(x, y, 1, x, y, radius);
    const light = Math.random() < 0.5;
    blob.addColorStop(0, light ? "rgba(90, 80, 66, 0.35)" : "rgba(6, 5, 4, 0.4)");
    blob.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = blob;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / metres, 1 / metres);
  return texture;
}

// A candle niche cut into the rock: an arched recess, sooty at the top and
// catching the flame's light at the bottom. Drawn light so vertex colours can
// tint it warm (lit) or near-black (snuffed). Outside the arch is transparent.
export function createNicheTexture() {
  const { canvas, context } = makeCanvas(128, 192);
  context.beginPath();
  context.moveTo(10, 192);
  context.lineTo(10, 64);
  context.arc(64, 64, 54, Math.PI, 0);
  context.lineTo(118, 192);
  context.closePath();
  const inside = context.createLinearGradient(0, 0, 0, 192);
  inside.addColorStop(0, "#1a120c");
  inside.addColorStop(0.45, "#6b4a2c");
  inside.addColorStop(1, "#f0c890");
  context.fillStyle = inside;
  context.fill();
  context.lineWidth = 7;
  context.strokeStyle = "rgba(20, 12, 8, 0.9)";
  context.stroke();
  for (let i = 0; i < 160; i += 1) {
    context.fillStyle = `rgba(15, 9, 5, ${rand(0.1, 0.35)})`;
    context.fillRect(rand(14, 114), rand(14, 186), rand(1, 4), rand(1, 4));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Soft round glow, for candle halos and shard glints.
export function createGlowTexture() {
  const { canvas, context } = makeCanvas(64, 64);
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
  gradient.addColorStop(0.2, "rgba(255, 255, 255, 0.6)");
  gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
