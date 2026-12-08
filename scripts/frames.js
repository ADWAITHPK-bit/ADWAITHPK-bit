"use strict";

async function prepareFrames(dataURL) {
  const source = await createImageBitmap(await (await fetch(dataURL)).blob());
  const surface = document.createElement("canvas");
  const renderer = createRenderer(surface);
  const map = createFlowMap(source, false);
  const painted = await neuralPaint(scaledCanvas(source, 512));
  renderer.setImage(source, map, painted);

  const ratio = 540 / Math.max(source.width, source.height);
  const width = Math.max(1, Math.round(source.width * ratio));
  const height = Math.max(1, Math.round(source.height * ratio));
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const context = output.getContext("2d");
  const settings = { turbulence: 0.25, stylization: 1, brushwork: 0.45, protection: 0.85, scale: 0.56 };

  window.encodeFrame = async (phase) => {
    renderer.draw(width, height, { width: source.width, height: source.height, flowMap: map }, settings, phase);
    context.clearRect(0, 0, width, height);
    context.drawImage(surface, 0, 0);
    return output.toDataURL("image/png").split(",")[1];
  };
}

