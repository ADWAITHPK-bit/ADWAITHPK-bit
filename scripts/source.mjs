import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";

const curl = process.platform === "win32" ? "curl.exe" : "curl";
const config = process.env.PROFILE_LOOKUP_TOKEN
  ? 'header = "Authorization: Bearer ' + process.env.PROFILE_LOOKUP_TOKEN + '"\n'
  : "";
const profile = JSON.parse(execFileSync(curl, ["-fsSL", "--max-time", "25", "--config", "-",
  "https://api.github.com/users/ADWAITHPK-bit"], { input: config }));
const url = new URL(profile.avatar_url);
if (url.protocol !== "https:" || url.hostname !== "avatars.githubusercontent.com") {
  throw new Error("The GitHub API returned an unexpected avatar URL.");
}
url.searchParams.set("s", "600");
url.searchParams.set("paintflow", String(Math.floor(Date.now() / 60_000)));
const image = execFileSync(curl, ["-fsSL", "--max-time", "40", url.href], { maxBuffer: 8_000_000 });
const hash = createHash("sha256").update(image);
const inputs = ["scripts/frames.js", "scripts/render.mjs", "scripts/encode.py", "render.html",
  ...readdirSync("paintflow").sort().map(name => "paintflow/" + name)];
for (const file of inputs) hash.update(readFileSync(file));
const fingerprint = hash.digest("hex");
if (existsSync("assets/avatar.gif") && existsSync("assets/avatar.sha256") &&
    readFileSync("assets/avatar.sha256", "utf8").trim() === fingerprint) {
  console.log("Avatar and render settings are unchanged.");
  process.exit(10);
}
mkdirSync(".render", { recursive: true });
writeFileSync(".render/source", image);
writeFileSync(".render/fingerprint", fingerprint + "\n");
console.log("Ready to render the current GitHub avatar.");
