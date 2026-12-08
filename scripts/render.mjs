import { execFile, execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const windows = process.platform === "win32";
const chrome = process.env.CHROME_BIN || (windows
  ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
  : "google-chrome");
const profile = mkdtempSync(join(tmpdir(), "paintflow-avatar-"));
const page = pathToFileURL(resolve("render.html")).href;
const browser = spawn(chrome, [
  "--headless", ...(windows ? [] : ["--no-sandbox", "--disable-dev-shm-usage"]),
  "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run",
  "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + profile, page,
], { windowsHide: true });

async function browserEndpoint() {
  const portFile = join(profile, "DevToolsActivePort");
  let failure;
  let stderr = "";
  browser.once("error", error => { failure = error.message; });
  browser.once("exit", code => { failure = "Chrome exited " + code; });
  browser.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-1800); });

  for (let attempt = 0; attempt < 300; attempt++) {
    if (failure) throw new Error(failure + "\n" + stderr.trim());
    try {
      const port = readFileSync(portFile, "utf8").split(/\r?\n/, 1)[0];
      if (/^\d+$/.test(port)) return "http://127.0.0.1:" + port;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("Chrome did not start within 60 seconds.\n" + stderr.trim());
}

async function connect() {
  const endpoint = await browserEndpoint();
  const tabs = await (await fetch(endpoint + "/json/list")).json();
  const target = tabs.find(tab => tab.type === "page" && tab.url === page) || tabs.find(tab => tab.type === "page");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
  }
  return { socket, send, evaluate };
}

// The optional curl transport helps on networks where Chrome cannot download
// the public checkpoints itself. The hosted workflow uses Chromium's fetch.
async function enableCurlTransport({ socket, send }) {
  await send("Fetch.enable", { patterns: [
    { urlPattern: "https://cdn.jsdelivr.net/npm/@magenta/image@0.2.1" },
    { urlPattern: "https://storage.googleapis.com/magentadata/js/checkpoints/style/arbitrary/*" },
  ] });
  const weights = {
    "predictor/group1-shard1of3": 4194304,
    "predictor/group1-shard2of3": 4194304,
    "predictor/group1-shard3of3": 1155736,
    "transformer/group1-shard1of2": 4194304,
    "transformer/group1-shard2of2": 3621336,
  };
  const curl = windows ? "curl.exe" : "curl";
  async function download(url, start, end) {
    const args = ["-fsSL", "--max-time", "120", "--retry", "2"];
    if (start !== undefined) {
      args.push("--range", start + "-" + end);
      url += "?paintflow-range=" + start + "-" + end;
    }
    const { stdout } = await run(curl, [...args, url], { encoding: "buffer", maxBuffer: 5_000_000 });
    if (start !== undefined && stdout.length !== end - start + 1) throw new Error("Invalid model chunk size.");
    return stdout;
  }
  socket.addEventListener("message", async event => {
    const message = JSON.parse(event.data);
    if (message.method !== "Fetch.requestPaused") return;
    const { requestId, request: { url } } = message.params;
    try {
      const file = url.split("/").slice(-2).join("/");
      const size = weights[file];
      let body;
      if (size) {
        const parts = [];
        const chunkSize = 512 * 1024;
        for (let start = 0; start < size; start += chunkSize) {
          parts.push(download(url, start, Math.min(size - 1, start + chunkSize - 1)));
        }
        body = Buffer.concat(await Promise.all(parts));
      } else {
        body = await download(url);
      }
      await send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [
        { name: "Access-Control-Allow-Origin", value: "null" },
        { name: "Access-Control-Allow-Credentials", value: "true" },
        { name: "Content-Type", value: url.includes("cdn.jsdelivr.net") ? "application/javascript" : "application/octet-stream" },
      ], body: body.toString("base64") });
    } catch (error) {
      console.error("Could not retrieve the public model asset.", error.message);
      await send("Fetch.failRequest", { requestId, errorReason: "Failed" });
    }
  });
}

let connection;
try {
  connection = await connect();
  if (process.env.PAINTFLOW_USE_CURL === "1") await enableCurlTransport(connection);
  let ready = false;
  for (let attempt = 0; attempt < 80 && !ready; attempt++) {
    try {
      ready = await connection.evaluate("typeof prepareFrames === 'function' && location.protocol === 'file:'");
    } catch (error) {
      if (!error.message.includes("context")) throw error;
    }
    if (!ready) await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!ready) throw new Error("Renderer did not load.");
  const source = "data:application/octet-stream;base64," + readFileSync(".render/source").toString("base64");
  console.log("Applying Starry Night neural style…");
  await connection.evaluate("prepareFrames(" + JSON.stringify(source) + ")");
  const count = 96;
  mkdirSync(".render/frames", { recursive: true });
  for (let frame = 0; frame < count; frame++) {
    const data = await connection.evaluate("encodeFrame(" + (18 * frame / count) + ")");
    writeFileSync(".render/frames/" + String(frame).padStart(3, "0") + ".png", Buffer.from(data, "base64"));
    if ((frame + 1) % 24 === 0) console.log("Rendered " + (frame + 1) + " of " + count + " frames.");
  }
  execFileSync(process.env.PAINTFLOW_PYTHON || "python", ["scripts/encode.py"], { stdio: "inherit" });
  copyFileSync(".render/fingerprint", "assets/avatar.sha256");
} finally {
  connection?.socket.close();
  browser.kill();
}

