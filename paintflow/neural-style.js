"use strict";

const magentaScript = "https://cdn.jsdelivr.net/npm/@magenta/image@0.2.1";
let neuralModel;

function loadNeuralModel() {
  if (neuralModel) return neuralModel;
  neuralModel = (async () => {
    if (!globalThis.mi?.ArbitraryStyleTransferNetwork) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = magentaScript;
        script.integrity = "sha384-/jDOLtgkE2LojsU4/pHKaelve9CWVy8vhNE1RNlLswAebPCeVgKFjWBlFFhseFZU";
        script.crossOrigin = "anonymous";
        script.referrerPolicy = "no-referrer";
        const timer = setTimeout(() => {
          script.remove();
          reject(new Error("The neural model download timed out."));
        }, 45_000);
        script.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        script.onerror = () => {
          clearTimeout(timer);
          script.remove();
          reject(new Error("The model library could not be downloaded."));
        };
        document.head.append(script);
      });
    }
    const model = new globalThis.mi.ArbitraryStyleTransferNetwork();
    try {
      await model.initialize();
      return model;
    } catch (error) {
      model.dispose();
      throw error;
    }
  })().catch(error => {
    neuralModel = undefined;
    throw error;
  });
  return neuralModel;
}

async function neuralPaint(source) {
  const content = scaledCanvas(source, 768);
  const padded = document.createElement("canvas");
  padded.width = Math.max(16, Math.ceil(content.width / 4) * 4);
  padded.height = Math.max(16, Math.ceil(content.height / 4) * 4);
  const ctx = padded.getContext("2d");
  ctx.fillStyle = "#24304b";
  ctx.fillRect(0, 0, padded.width, padded.height);
  ctx.drawImage(content, 0, 0);
  if (padded.width > content.width) {
    ctx.drawImage(content, content.width - 1, 0, 1, content.height,
      content.width, 0, padded.width - content.width, content.height);
  }
  if (padded.height > content.height) {
    ctx.drawImage(padded, 0, content.height - 1, padded.width, 1,
      0, content.height, padded.width, padded.height - content.height);
  }

  const reference = new Image();
  reference.src = starryNightSource;
  const [model] = await Promise.all([loadNeuralModel(), reference.decode()]);
  const styled = await model.stylize(padded, scaledCanvas(reference, 320));
  if (styled.width < content.width || styled.height < content.height) {
    throw new Error("The neural model returned an incomplete image.");
  }
  const output = document.createElement("canvas");
  output.width = content.width;
  output.height = content.height;
  output.getContext("2d").putImageData(styled, 0, 0);
  return output;
}

async function neuralPaintWithDeadline(source) {
  let timer;
  try {
    return await Promise.race([
      neuralPaint(source),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("The model took too long to finish.")), 150_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
