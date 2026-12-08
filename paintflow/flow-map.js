"use strict";

// Centers and falloffs are measured in the crop supplied for this edition.
const paintingCurrents = [
  [.505, .354, .235, 1.58],
  [.714, .514, .139, -1.51],
  [.173, .396, .25, -.48],
  [.950, .153, .122, .40],
  [.626, .093, .055, .31],
  [.732, .245, .045, -.34],
  [.354, .566, .086, .48],
  [.235, .184, .043, -.31],
  [.129, .51, .042, .27],
];

const lightCores = [
  [.10, .043, .020], [.23, .028, .014], [.339, .036, .018], [.420, .070, .017],
  [.630, .092, .025], [.735, .245, .026], [.952, .152, .065], [.239, .184, .024],
  [.328, .346, .018], [.035, .481, .013], [.129, .515, .019], [.361, .567, .035],
];

const skyBoundary = [
  [0, 0], [1, 0], [1, .528], [.939, .553], [.904, .599], [.843, .627], [.787, .655],
  [.725, .68], [.676, .687], [.613, .669], [.565, .681], [.508, .711], [.452, .726],
  [.409, .762], [.373, .756], [.321, .725], [.265, .709], [.18, .768], [.09, .768], [0, .823],
];
const cypressBoundary = [
  [.146, .82], [.161, .704], [.158, .59], [.148, .455], [.144, .351], [.161, .418], [.179, .335],
  [.181, .224], [.177, .171], [.182, .119], [.185, .087], [.197, .059], [.207, .068], [.2, .132],
  [.2, .219], [.207, .262], [.219, .29], [.225, .359], [.234, .431], [.245, .51], [.26, .598],
  [.283, .638], [.29, .633], [.293, .667], [.303, .696], [.318, .734], [.351, .767], [.37, .79], [.392, 1], [.112, 1],
];

function rasterizePolygon(ctx, points, width, height) {
  ctx.beginPath();
  points.forEach(([u, v], index) => {
    if (index === 0) ctx.moveTo(u * width, v * height);
    else ctx.lineTo(u * width, v * height);
  });
  ctx.closePath();
  ctx.fill();
}

function createSkyMask(width, height) {
  const mask = document.createElement("canvas");
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext("2d", { willReadFrequently: true });
  rasterizePolygon(ctx, skyBoundary, width, height);
  ctx.globalCompositeOperation = "destination-out";
  rasterizePolygon(ctx, cypressBoundary, width, height);
  ctx.fillRect(width * .576, height * .669, width * .014, height * .081);
  const shortSide = Math.min(width, height);
  for (const [u, v, size] of lightCores) {
    const x = u * width;
    const y = v * height;
    const radius = size * shortSide;
    const feather = ctx.createRadialGradient(x, y, radius * .55, x, y, radius * 1.75);
    feather.addColorStop(0, "black");
    feather.addColorStop(1, "transparent");
    ctx.fillStyle = feather;
    ctx.fillRect(x - radius * 1.8, y - radius * 1.8, radius * 3.6, radius * 3.6);
  }
  return ctx.getImageData(0, 0, width, height).data;
}

function summedArea(width, height, at) {
  const stride = width + 1;
  const data = new Float32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += at(x, y);
      const i = (y + 1) * stride + x + 1;
      data[i] = row + data[i - stride];
    }
  }
  return (x, y, radius) => {
    const left = Math.max(x - radius, 0);
    const right = Math.min(x + radius + 1, width);
    const top = Math.max(y - radius, 0);
    const bottom = Math.min(y + radius + 1, height);
    return (data[bottom * stride + right] - data[bottom * stride + left]
      - data[top * stride + right] + data[top * stride + left]) / ((right - left) * (bottom - top));
  };
}

function imageCurrents(pixels, wide) {
  let state = 2166136261;
  for (let i = 0; i < pixels.length; i += 113) state = Math.imul(state ^ pixels[i], 16777619);
  state = state || 1;
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }
  const columns = wide ? 3 : 2;
  const rows = wide ? 2 : 3;
  const currents = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      currents.push([(x + .26 + random() * .48) / columns, (y + .26 + random() * .48) / rows,
        .22 + random() * .12, (x + y) % 2 ? -.95 - random() * .55 : .95 + random() * .55]);
    }
  }
  return currents;
}

function createFlowMap(source, isPainting) {
  const imageWidth = source.naturalWidth || source.width;
  const imageHeight = source.naturalHeight || source.height;
  const width = Math.max(1, Math.round(512 * Math.min(1, imageWidth / imageHeight)));
  const height = Math.max(1, Math.round(512 * Math.min(1, imageHeight / imageWidth)));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const luminance = new Float32Array(width * height);
  for (let i = 0; i < luminance.length; i++) {
    const j = i * 4;
    luminance[i] = (.213 * pixels[j] + .715 * pixels[j + 1] + .072 * pixels[j + 2]) * pixels[j + 3] / 65025;
  }
  const gx = new Float32Array(luminance.length);
  const gy = new Float32Array(luminance.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      gx[i] = luminance[y * width + Math.min(x + 1, width - 1)] - luminance[y * width + Math.max(x - 1, 0)];
      gy[i] = luminance[Math.min(y + 1, height - 1) * width + x] - luminance[Math.max(y - 1, 0) * width + x];
    }
  }

  // The tensor's minor eigenvector runs along a stroke. Averaging keeps the
  // vectors coherent even when a bristle alternates light and dark.
  const xx = summedArea(width, height, (x, y) => gx[y * width + x] ** 2);
  const yy = summedArea(width, height, (x, y) => gy[y * width + x] ** 2);
  const xy = summedArea(width, height, (x, y) => gx[y * width + x] * gy[y * width + x]);
  const rawMask = isPainting ? createSkyMask(width, height) : null;
  const mask = rawMask && summedArea(width, height, (x, y) => rawMask[(y * width + x) * 4 + 3] / 255);
  const currents = isPainting ? paintingCurrents : imageCurrents(pixels, width >= height);
  const shortSide = Math.min(imageWidth, imageHeight);
  const aspectX = imageWidth / shortSide;
  const aspectY = imageHeight / shortSide;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + .5) / width;
      const v = (y + .5) / height;
      const a = xx(x, y, 3);
      const b = xy(x, y, 3);
      const c = yy(x, y, 3);
      const confidence = Math.hypot(a - c, 2 * b) / (a + c + .002);
      const normal = .5 * Math.atan2(2 * b, a - c);
      const tx = -Math.sin(normal);
      const ty = Math.cos(normal);
      const band = isPainting ? Math.exp(-((v - (.72 - .20 * u + .055 * Math.sin(u * 7))) ** 2) / .006) : 0;
      let vx = .014 + .17 * band;
      let vy = -.006 - .048 * band;
      for (const [cx, cy, radius, spin] of currents) {
        const dx = (u - cx) * aspectX;
        const dy = (v - cy) * aspectY;
        const influence = spin * Math.exp(-(dx * dx + dy * dy) / (radius ** 2));
        vx -= dy * influence;
        vy += dx * influence;
      }
      const alignment = (vx * tx + vy * ty) / (Math.hypot(vx, vy) + .002);
      const steer = confidence * Math.abs(alignment) * (isPainting ? .94 : .66);
      const speed = Math.hypot(vx, vy) * Math.sign(alignment);
      vx += steer * (tx * speed - vx);
      vy += steer * (ty * speed - vy);
      const j = (y * width + x) * 4;
      data[j] = 128 + Math.round(127 * Math.max(-1, Math.min(1, vx / .45)));
      data[j + 1] = 128 + Math.round(127 * Math.max(-1, Math.min(1, vy / .45)));
      const clearance = mask ? Math.min(rawMask[j + 3] / 255, mask(x, y, 12)) : 1;
      const allowed = Math.max(0, (clearance - .28) / .72) ** 2;
      const edgeEnergy = isPainting ? 0 : xx(x, y, 9) + yy(x, y, 9);
      const protectedDetail = 1 / (1 + edgeEnergy * 32 + (a + c) * 12 * Number(!isPainting));
      data[j + 2] = Math.round(255 * Math.max(0, allowed) * protectedDetail);
      data[j + 3] = Math.round(255 * Math.min(1, confidence));
    }
  }
  return { width, height, data, isPainting };
}
