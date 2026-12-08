"use strict";

function scaledCanvas(source, limit, minimum = 1) {
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  const longest = Math.max(width, height);
  const ratio = Math.min(limit, Math.max(longest, minimum)) / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(ratio * width));
  canvas.height = Math.max(1, Math.round(ratio * height));
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function paintHash(x, y, layer) {
  let n = Math.imul(x + 723, 1597334677) ^ Math.imul(y + 431, 3812015801) ^ Math.imul(layer + 23, 2246822519);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function pigment(r, g, b) {
  const light = (.24 * r + .65 * g + .11 * b) / 255;
  const shade = Math.pow(light, .83);
  const glow = Math.max(0, (light - .57) / .43);
  const warm = Math.max(0, (r - b) / 255);
  const cool = [19 + 113 * shade, 27 + 131 * shade, 69 + 125 * shade];
  const gold = [253, 222, 129];
  const warmLight = Math.min(.92, glow * .90 + warm * .34);
  return [r, g, b].map((value, i) =>
    value * .46 + (cool[i] * (1 - warmLight) + gold[i] * warmLight) * .54);
}

function paintImage(source, map) {
  const sampling = scaledCanvas(source, 1050, 640);
  const { width, height } = sampling;
  const sample = sampling.getContext("2d").getImageData(0, 0, width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const underpainting = ctx.createImageData(width, height);
  const pixels = sample.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = pigment(pixels[i], pixels[i + 1], pixels[i + 2]);
    underpainting.data[i] = r * .89;
    underpainting.data[i + 1] = g * .89;
    underpainting.data[i + 2] = b * .92;
    underpainting.data[i + 3] = 255;
  }
  ctx.putImageData(underpainting, 0, 0);
  ctx.lineCap = "round";

  const average = [0, 1, 2].map(channel => summedArea(width, height, (x, y) =>
    pixels[(y * width + x) * 4 + channel]));
  const spacing = Math.max(1.7, Math.min(width, height) / 88);
  const sizes = [spacing * 2.7, spacing * 1.55, spacing * .91];
  for (const [layer, step] of sizes.entries()) {
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const px = Math.min(width - 1, Math.floor(x + paintHash(x, y, layer) * step));
        const py = Math.min(height - 1, Math.floor(y + paintHash(y, x, layer) * step));
        const i = (py * width + px) * 4;
        if (pixels[i + 3] < 35) continue;
        const mx = Math.min(map.width - 1, Math.floor(px / width * map.width));
        const my = Math.min(map.height - 1, Math.floor(py / height * map.height));
        const j = (my * map.width + mx) * 4;
        const structure = map.data[j + 3] / 255;
        const detail = 1 - map.data[j + 2] / 255;
        if (layer === 0 && detail > .31) continue;
        if (layer === 2 && detail < .12 && paintHash(px, py, layer + 3) < .49) continue;

        const vx = map.data[j] - 128;
        const vy = map.data[j + 1] - 128;
        const jitter = paintHash(px, py, layer + 7) - .5;
        const angle = Math.atan2(vy, vx) + jitter * (1 - .73 * structure);
        const length = step * (1.22 + .55 * (1 - detail) + jitter * .32);
        const dx = Math.cos(angle) * length * .5;
        const dy = Math.sin(angle) * length * .5;
        const curve = (jitter * .42 + .17) * (1 - detail);
        const radius = Math.round(step * (1 - detail) * .26);
        const [r, g, b] = pigment(...average.map(channel => channel(px, py, radius)));
        const tint = jitter * 43;
        ctx.strokeStyle = `rgba(${r + tint},${g + tint},${b + tint},.84)`;
        ctx.lineWidth = Math.max(.8, step * (.43 + (1 - detail) * .25));
        ctx.beginPath();
        ctx.moveTo(px - dx, py - dy);
        ctx.quadraticCurveTo(px - dy * curve, py + dx * curve, px + dx, py + dy);
        ctx.stroke();

        if (layer > 0 && paintHash(py, px, layer + 11) > .38) {
          ctx.strokeStyle = `rgba(${r + 38},${g + 33},${b + 25},.48)`;
          ctx.lineWidth = Math.max(.45, step * .12);
          ctx.beginPath();
          ctx.moveTo(px - dx * .59 - dy * .13, py - dy * .59 + dx * .13);
          ctx.quadraticCurveTo(px - dy * (curve + .13), py + dx * (curve + .13),
            px + dx * .73 - dy * .13, py + dy * .73 + dx * .13);
          ctx.stroke();
        }
      }
    }
  }
  return canvas;
}
