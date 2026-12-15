import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const repository = "https://github.com/ElevenNorthCo/RailForge";
const raw = fs.readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8");
const { version } = JSON.parse(raw);
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw Error("Expected the current stable RailForge version.");
}
const installer = process.argv[2];
if (!installer || process.argv.length !== 3) throw Error("Pass the Windows setup installer.");
const name = path.basename(installer);
if (name !== "RailForge_" + version + "_x64-setup.exe") {
  throw Error("Installer name, app version, or architecture do not match.");
}
const signature = fs.readFileSync(installer + ".sig", "utf8").trim();
if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature) || signature.length < 64) {
  throw Error("Missing or malformed Tauri signature.");
}
const digest = createHash("sha256").update(fs.readFileSync(installer)).digest("hex");
const dir = path.dirname(installer);
const manifest = {
  version,
  platforms: {
    "windows-x86_64": { signature, url: repository + "/releases/download/v" + version + "/" + name },
  },
};
fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
fs.writeFileSync(path.join(dir, name + ".sha256"), digest + "  " + name + "\n", { flag: "wx" });
