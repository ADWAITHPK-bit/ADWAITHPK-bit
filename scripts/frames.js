"use strict";

function frameAvatar(avatar) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const { width, height } = canvas;
  const context = canvas.getContext("2d");

  context.fillStyle = "#15233b";
  context.fillRect(0, 0, width, height);
  const cover = Math.max(width / avatar.width, height / avatar.height) * 1.2;
  const backgroundWidth = avatar.width * cover;
  const backgroundHeight = avatar.height * cover;
  context.filter = "blur(34px)";
  context.drawImage(avatar, (width - backgroundWidth) / 2, (height - backgroundHeight) / 2,
    backgroundWidth, backgroundHeight);
  context.filter = "none";
  context.fillStyle = "rgba(15, 25, 45, 0.25)";
  context.fillRect(0, 0, width, height);

  const fit = Math.min(width / avatar.width, height / avatar.height);
  const foreground = document.createElement("canvas");
  foreground.width = Math.max(1, Math.round(avatar.width * fit));
  foreground.height = Math.max(1, Math.round(avatar.height * fit));
  const photo = foreground.getContext("2d");
  photo.drawImage(avatar, 0, 0, foreground.width, foreground.height);
  const feather = photo.createLinearGradient(0, 0, foreground.width, 0);
  feather.addColorStop(0, "transparent");
  feather.addColorStop(0.13, "black");
  feather.addColorStop(0.87, "black");
  feather.addColorStop(1, "transparent");
  photo.globalCompositeOperation = "destination-in";
  photo.fillStyle = feather;
  photo.fillRect(0, 0, foreground.width, foreground.height);
  context.drawImage(foreground, (width - foreground.width) / 2, (height - foreground.height) / 2);
  return canvas;
}


async function prepareFrames(dataURL) {
  const avatar = await createImageBitmap(await (await fetch(dataURL)).blob());
  const source = frameAvatar(avatar);
  avatar.close();
  const surface = document.createElement("canvas");
  const renderer = createRenderer(surface);
  const map = createFlowMap(source, false);
  const painted = paintImage(source, map);
  renderer.setImage(source, map, painted);

  const ratio = 640 / Math.max(source.width, source.height);
  const width = Math.max(1, Math.round(source.width * ratio));
  const height = Math.max(1, Math.round(source.height * ratio));
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const context = output.getContext("2d");
  const settings = { turbulence: 0.25, stylization: 0.85, brushwork: 0.45, protection: 0.85, scale: 0.56 };

  window.encodeFrame = async (phase) => {
    renderer.draw(width, height, { width: source.width, height: source.height, flowMap: map }, settings, phase);
    context.clearRect(0, 0, width, height);
    context.drawImage(surface, 0, 0);
    return output.toDataURL("image/png").split(",")[1];
  };
}

