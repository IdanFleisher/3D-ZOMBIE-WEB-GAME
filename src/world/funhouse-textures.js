import * as THREE from "three";

// Canvas textures for the Funhouse. Everything is drawn at load time, so the
// world adds no image files.

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return { canvas, context: canvas.getContext("2d") };
}

function toTexture(canvas, { repeat = null, srgb = true } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  texture.anisotropy = 4;
  return texture;
}

// Dirt, grime and scratches over a painted surface.
function weather(context, width, height, amount = 1) {
  for (let i = 0; i < 900 * amount; i += 1) {
    context.fillStyle = `rgba(20, 8, 6, ${0.05 + Math.random() * 0.12})`;
    const size = 1 + Math.random() * 4;
    context.fillRect(Math.random() * width, Math.random() * height, size, size);
  }
  const grime = context.createLinearGradient(0, 0, 0, height);
  grime.addColorStop(0, "rgba(0, 0, 0, 0)");
  grime.addColorStop(0.7, "rgba(25, 10, 6, 0.08)");
  grime.addColorStop(1, "rgba(25, 10, 6, 0.42)");
  context.fillStyle = grime;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "rgba(235, 220, 200, 0.12)";
  for (let i = 0; i < 40 * amount; i += 1) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    context.lineWidth = 0.5 + Math.random();
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 30);
    context.stroke();
  }
}

export function createGroundTexture() {
  const { canvas, context } = makeCanvas(512, 512);
  context.fillStyle = "#2a1c17";
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i += 1) {
    const shade = Math.random();
    context.fillStyle = shade < 0.5
      ? `rgba(64, 44, 33, ${0.3 + Math.random() * 0.3})`
      : `rgba(16, 10, 9, ${0.25 + Math.random() * 0.3})`;
    const size = 2 + Math.random() * 7;
    context.fillRect(Math.random() * 512, Math.random() * 512, size, size);
  }
  // Sawdust flecks.
  for (let i = 0; i < 1600; i += 1) {
    context.fillStyle = `rgba(196, 160, 104, ${0.18 + Math.random() * 0.3})`;
    context.save();
    context.translate(Math.random() * 512, Math.random() * 512);
    context.rotate(Math.random() * Math.PI);
    context.fillRect(0, 0, 1 + Math.random() * 4, 1);
    context.restore();
  }
  // Trodden ticket stubs and popcorn.
  for (let i = 0; i < 40; i += 1) {
    context.save();
    context.translate(Math.random() * 512, Math.random() * 512);
    context.rotate(Math.random() * Math.PI);
    context.fillStyle = i % 3 === 0 ? "rgba(150, 40, 48, 0.55)" : "rgba(210, 190, 140, 0.45)";
    context.fillRect(-5, -3, 10, 6);
    context.restore();
  }
  return toTexture(canvas, { repeat: [12, 10] });
}

export function createStripeTexture(colorA, colorB, stripes = 8, { scallop = false } = {}) {
  const { canvas, context } = makeCanvas(256, 256);
  const width = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    context.fillStyle = i % 2 === 0 ? colorA : colorB;
    context.fillRect(i * width, 0, width + 1, 256);
  }
  if (scallop) {
    // destination-out removes as much alpha as the fill has: use opaque.
    context.fillStyle = "#000";
    context.globalCompositeOperation = "destination-out";
    for (let i = 0; i < stripes; i += 1) {
      context.beginPath();
      context.arc(i * width + width / 2, 256, width / 2, Math.PI, 0);
      context.fill();
    }
    context.globalCompositeOperation = "source-over";
  }
  weather(context, 256, 256, 0.7);
  return toTexture(canvas);
}

export function createPlankTexture(base = "#5a1d1d", trim = "#c79a3a") {
  const { canvas, context } = makeCanvas(256, 256);
  context.fillStyle = base;
  context.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    context.fillStyle = "rgba(0, 0, 0, 0.32)";
    context.fillRect(0, y, 256, 2);
    for (let i = 0; i < 6; i += 1) {
      context.fillStyle = `rgba(0, 0, 0, ${0.04 + Math.random() * 0.08})`;
      context.fillRect(0, y + 4 + Math.random() * 24, 256, 1);
    }
  }
  context.fillStyle = trim;
  context.fillRect(0, 0, 256, 10);
  context.fillRect(0, 246, 256, 10);
  // Peeling paint shows bare grey wood.
  for (let i = 0; i < 18; i += 1) {
    context.fillStyle = "rgba(120, 104, 88, 0.55)";
    context.beginPath();
    context.ellipse(
      Math.random() * 256,
      Math.random() * 256,
      3 + Math.random() * 14,
      2 + Math.random() * 6,
      Math.random() * Math.PI,
      0,
      Math.PI * 2,
    );
    context.fill();
  }
  weather(context, 256, 256);
  return toTexture(canvas, { repeat: [1, 1] });
}

export function createCheckerTexture() {
  const { canvas, context } = makeCanvas(256, 256);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      context.fillStyle = (x + y) % 2 === 0 ? "#c9c0b4" : "#141012";
      context.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  weather(context, 256, 256, 1.2);
  return toTexture(canvas, { repeat: [5, 4] });
}

export function createSignTexture(text, {
  background = "#3a0d22",
  color = "#ffd34d",
  border = "#ff4f8b",
  width = 512,
  height = 128,
} = {}) {
  const { canvas, context } = makeCanvas(width, height);
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = border;
  context.lineWidth = 10;
  context.strokeRect(8, 8, width - 16, height - 16);
  context.fillStyle = color;
  context.font = `900 ${Math.floor(height * 0.46)}px Georgia, serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.shadowColor = "rgba(0, 0, 0, 0.8)";
  context.shadowOffsetY = 4;
  context.fillText(text, width / 2, height / 2 + 4, width - 50);
  context.shadowColor = "transparent";
  weather(context, width, height, 0.8);
  return toTexture(canvas);
}

// The exit gate's painted face. The mouth is cut out (transparent) so the
// jaw panels behind it can open.
export const FACE_MOUTH = { left: 0.31, right: 0.69, top: 0.36 };

export function createFaceTexture() {
  const size = 512;
  const { canvas, context } = makeCanvas(size, size);
  const cx = size / 2;

  context.fillStyle = "#1a0710";
  context.fillRect(0, 0, size, size);
  // Painted face.
  const skin = context.createRadialGradient(cx, size * 0.42, 40, cx, size * 0.5, size * 0.52);
  skin.addColorStop(0, "#efe0c4");
  skin.addColorStop(1, "#b49a7c");
  context.fillStyle = skin;
  context.beginPath();
  context.ellipse(cx, size * 0.52, size * 0.47, size * 0.5, 0, 0, Math.PI * 2);
  context.fill();
  // Diamond eye patches and eyes.
  [-1, 1].forEach((side) => {
    const ex = cx + side * size * 0.19;
    const ey = size * 0.33;
    context.fillStyle = "#2b8fa8";
    context.beginPath();
    context.moveTo(ex, ey - 78);
    context.lineTo(ex + 46, ey);
    context.lineTo(ex, ey + 78);
    context.lineTo(ex - 46, ey);
    context.closePath();
    context.fill();
    context.fillStyle = "#f8f3e6";
    context.beginPath();
    context.ellipse(ex, ey, 34, 24, side * 0.15, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#0b0306";
    context.beginPath();
    context.arc(ex + side * 6, ey + 4, 13, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#ff2a3a";
    context.beginPath();
    context.arc(ex + side * 6, ey + 4, 4, 0, Math.PI * 2);
    context.fill();
    // Brows.
    context.strokeStyle = "#1d0a0a";
    context.lineWidth = 9;
    context.beginPath();
    context.moveTo(ex - side * 40, ey - 58);
    context.quadraticCurveTo(ex, ey - 92, ex + side * 46, ey - 50);
    context.stroke();
    // Cheeks.
    context.fillStyle = "rgba(214, 40, 60, 0.75)";
    context.beginPath();
    context.arc(cx + side * size * 0.33, size * 0.55, 36, 0, Math.PI * 2);
    context.fill();
  });
  // Nose.
  context.fillStyle = "#c81d33";
  context.beginPath();
  context.arc(cx, size * 0.5, 30, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(255, 255, 255, 0.35)";
  context.beginPath();
  context.arc(cx - 9, size * 0.49 - 9, 9, 0, Math.PI * 2);
  context.fill();
  // Lips around the mouth hole.
  const left = size * FACE_MOUTH.left;
  const right = size * FACE_MOUTH.right;
  const top = size * (1 - FACE_MOUTH.top);
  context.fillStyle = "#9e1026";
  context.beginPath();
  context.moveTo(left - 46, top - 4);
  context.quadraticCurveTo(cx, top - 60, right + 46, top - 4);
  context.lineTo(right + 30, size);
  context.lineTo(left - 30, size);
  context.closePath();
  context.fill();
  // Cracks and peeling paint.
  context.strokeStyle = "rgba(30, 12, 10, 0.55)";
  for (let i = 0; i < 26; i += 1) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    context.lineWidth = 1 + Math.random() * 1.5;
    context.beginPath();
    context.moveTo(x, y);
    for (let step = 0; step < 5; step += 1) {
      x += (Math.random() - 0.5) * 40;
      y += Math.random() * 26;
      context.lineTo(x, y);
    }
    context.stroke();
  }
  weather(context, size, size, 1.4);
  // Cut out the mouth (an opaque fill removes all the alpha).
  context.fillStyle = "#000";
  context.globalCompositeOperation = "destination-out";
  context.beginPath();
  context.moveTo(left, size);
  context.lineTo(left, top + 20);
  context.quadraticCurveTo(cx, top - 28, right, top + 20);
  context.lineTo(right, size);
  context.closePath();
  context.fill();
  context.globalCompositeOperation = "source-over";
  return toTexture(canvas);
}

export function createTeethTexture(pointingDown) {
  const { canvas, context } = makeCanvas(256, 128);
  context.fillStyle = "#3c0510";
  context.fillRect(0, 0, 256, 128);
  const count = 7;
  const width = 256 / count;
  for (let i = 0; i < count; i += 1) {
    const x = i * width;
    context.fillStyle = i % 3 === 1 ? "#cdbd8f" : "#ece2c4";
    context.beginPath();
    if (pointingDown) {
      context.moveTo(x + 2, 0);
      context.lineTo(x + width - 2, 0);
      context.lineTo(x + width / 2, 118);
    } else {
      context.moveTo(x + 2, 128);
      context.lineTo(x + width - 2, 128);
      context.lineTo(x + width / 2, 10);
    }
    context.closePath();
    context.fill();
  }
  weather(context, 256, 128, 0.6);
  return toTexture(canvas);
}

export function createGlowTexture() {
  const { canvas, context } = makeCanvas(64, 64);
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
  gradient.addColorStop(0.25, "rgba(255, 255, 255, 0.55)");
  gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return toTexture(canvas);
}
