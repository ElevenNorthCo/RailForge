import { chromium } from "playwright-core";
import { unzipSync } from "fflate";
import { BoxGeometry, PlaneGeometry } from "three";
import assert from "node:assert/strict";
function glb(geo) {
  const pos = Buffer.from(geo.attributes.position.array.buffer);
  const idx = Buffer.from(geo.index.array.buffer);
  const data = Buffer.concat([pos, idx]);
  const meta = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: data.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.length },
      { buffer: 0, byteOffset: pos.length, byteLength: idx.length },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: geo.attributes.position.count,
        type: "VEC3",
        min: [-1, -1, -1],
        max: [1, 1, 1],
      },
      {
        bufferView: 1,
        componentType: 5123,
        count: geo.index.count,
        type: "SCALAR",
      },
    ],
  };
  const json = Buffer.from(JSON.stringify(meta));
  const pad = (b, v) =>
    Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, v)]);
  const j = pad(json, 32),
    bin = pad(data, 0),
    hdr = Buffer.alloc(20),
    bh = Buffer.alloc(8);
  [
    [0, 0x46546c67],
    [4, 2],
    [8, 28 + j.length + bin.length],
    [12, j.length],
    [16, 0x4e4f534a],
  ].forEach(([o, n]) => hdr.writeUInt32LE(n, o));
  bh.writeUInt32LE(bin.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([hdr, j, bh, bin]);
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 920, height: 680 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.isTauri = true;
    window.qa = { calls: [] };
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, { op, data }) => { if (command === 'railforge_update') return null;
        window.qa.calls.push({ op, data });
        if (op === "sketchfab_search")
          return JSON.stringify([
            {
              uid: "e52769d653cd4e52a4acff3041961e65",
              name: "Sample pine",
              author: "Test author",
              license: "CC Attribution",
              thumbnail: null,
            },
          ]);
        if (op === "sketchfab_open") return "";
        if (op === "save") return "Documents/RailForge/fixture." + data.type;
        throw Error("Unexpected command " + op);
      },
    };
  });
  await page.goto(new URL("./dist/index.html", import.meta.url).href);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  await btn("Layout profile").click();
  await field("Layout name").fill("Henry's layout");
  await field("Maximum part height (mm)").fill("45");
  await field("Extra clearance from the track guide (mm)").fill("3");
  await btn("Save layout profile").click();
  await btn("Model library").click();
  await field("Sketchfab API token (optional)").fill("dummy_token");
  await field("Search downloadable models").fill("pine tree");
  await btn("Search Sketchfab").click();
  await page.getByText("Sample pine", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.qa.calls[0]), {
    op: "sketchfab_search",
    data: { query: "pine tree", token: "dummy_token" },
  });
  await btn("Preview / download").click();
  assert.equal(
    await page.evaluate(() => window.qa.calls[1].data.uid),
    "e52769d653cd4e52a4acff3041961e65",
  );
  await btn("Import downloaded GLB").click();
  await page.getByText(/Test author.*CC Attribution/).waitFor();
  const picker = field("Local GLB file");
  await picker.setInputFiles({
    name: "open.glb",
    mimeType: "model/gltf-binary",
    buffer: glb(new PlaneGeometry(1, 1)),
  });
  await field("I checked that I may modify and export this model.").check();
  await btn("Check mesh & add to scene").click();
  await page.getByText(/doesn't contain a 3D solid/).waitFor();
  await picker.setInputFiles({
    name: "pine.glb",
    mimeType: "model/gltf-binary",
    buffer: glb(new BoxGeometry(0.2, 1, 0.2)),
  });
  await field("Or full-size subject height (mm)").fill("8000");
  await btn("Check mesh & add to scene").click();
  await page.getByText(/Exceeds the saved height limit/).waitFor();
  await field("Target model height (mm)").fill("45");
  await btn("Check mesh & add to scene").click();
  await page
    .locator("#list button")
    .filter({ hasText: "Sample pine" })
    .waitFor({ timeout: 5000 })
    .catch(async (e) => {
      console.log(await page.locator("dialog").innerText());
      throw e;
    });
  await btn("Save").click();
  await btn("Save in Documents / RailForge").click();
  await page.waitForFunction(() =>
    window.qa.calls.some((c) => c.data?.type === "railforge"),
  );
  const encoded = await page.evaluate(
    () => window.qa.calls.find((c) => c.data?.type === "railforge").data.bytes,
  );
  const bytes = Buffer.from(encoded, "base64"),
    doc = JSON.parse(bytes);
  assert.equal(doc.profile.height, 45);
  assert.equal(doc.scenes[0].parts.at(-1).source.author, "Test author");
  assert.ok(!bytes.toString().includes("dummy_token"));
  await page.reload();
  await page.locator('#launchScreen').waitFor({ state: 'hidden' });
  await page
    .locator("#project")
    .setInputFiles({
      name: "test.railforge",
      mimeType: "application/octet-stream",
      buffer: bytes,
    });
  await page
    .locator("#list button")
    .filter({ hasText: "Sample pine" })
    .waitFor({ timeout: 5000 })
    .catch(async (e) => {
      console.log(await page.locator("dialog").innerText());
      throw e;
    });
  // The 45 mm profile also governs the rest of the scene. Keep one piece for the print.
  while ((await page.locator("#list button").count()) > 1) {
    await page.locator("#list button").first().click();
    await btn("Remove").click();
  }
  await btn("Export parts").click();
  await btn("Save in Documents / RailForge").click();
  await page.getByText("Print package ready", { exact: true }).waitFor();
  const zipped = await page.evaluate(
    () => window.qa.calls.find((c) => c.data?.type === "zip").data.bytes,
  );
  const files = unzipSync(Buffer.from(zipped, "base64")),
    stl = Buffer.from(files["01-mesh.stl"]);
  assert.match(
    Buffer.from(files["READ-ME.txt"]).toString(),
    /Sample pine \| Test author \| CC Attribution \| https:\/\/sketchfab.com\/models/,
  );
  const n = stl.readUInt32LE(80);
  assert.equal(stl.length, 84 + 50 * n);
  const zs = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 3; j++)
      zs.push(stl.readFloatLE(84 + 50 * i + 20 + 12 * j));
  assert.equal(Math.min(...zs), 0);
  assert.equal(Math.max(...zs), 45);
  assert.deepEqual(errors, []);
  console.log(
    "PASS search UI, token not saved, license credits, layout reopen, planar rejection, scale cap, and 45 mm STL export.",
  );
} finally {
  await browser.close();
}
