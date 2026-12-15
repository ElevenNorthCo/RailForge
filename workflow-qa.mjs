import { chromium } from "playwright-core";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.isTauri = true;
    window.qa = { calls: [], fail: true };
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          if (window.qa.denyCopy) throw Error("Fixture clipboard denied");
          window.qa.clipboard = text;
        },
      },
    });
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, { op, data }) => {
        if (cmd === 'railforge_update') return null;
        if (cmd !== "studio") throw Error("Unexpected command " + cmd);
        window.qa.calls.push({ op, data });
        if (op === "login") return "fixture-model";
        if (op === "generate") {
          if (window.qa.fail) {
            window.qa.fail = false;
            throw Error("Fixture connection interrupted");
          }
          return JSON.stringify({
            reply: "Fixture AI response",
            options: ["Rock Cut", "Canyon Shed", "Trackside Wall"].map(
              (name) => ({
                name,
                parts: [
                  {
                    k: "custom",
                    label: "Test rock",
                    x: 0,
                    y: 15,
                    s: 1,
                    c: "#bb8855",
                    solids: [
                      {
                        x: 0,
                        y: 0,
                        z: 3,
                        w: 20,
                        d: 10,
                        h: 6,
                        color: "#bb8855",
                      },
                    ],
                  },
                ],
              }),
            ),
          });
        }
        if (op === "save") return "Documents/RailForge/fixture." + data.type;
        throw Error("Unexpected operation " + op);
      },
    };
  });
  await page.goto(new URL("./dist/index.html", import.meta.url).href);
  await page.getByRole("button", { name: "Get ChatGPT prompts" }).click();
  const single = await page.getByRole("textbox", { name: "One-design prompt" }).inputValue();
  assert.match(single, /three distinct visual concepts/);
  await page.getByRole("button", { name: "Copy text" }).click();
  assert.equal(await page.evaluate(() => window.qa.clipboard), single);
  await page.getByRole("button", { name: "Project instructions" }).click();
  const field = page.getByRole("textbox", { name: "Project instructions" });
  const instructions = await field.inputValue();
  assert.match(instructions, /import it manually into RailForge/);
  await page.getByRole("button", { name: "Copy text" }).click();
  assert.equal(await page.evaluate(() => window.qa.clipboard), instructions);
  await page.evaluate(() => { window.qa.denyCopy = true; });
  await page.getByRole("button", { name: "Copy text" }).click();
  await page.getByText(/Text selected/).waitFor();
  assert.equal(await field.evaluate((el) => el.selectionEnd - el.selectionStart), instructions.length);
  assert.deepEqual(await page.evaluate(() => window.qa.calls), []);
  await page.getByRole("button", { name: "Close ×" }).click();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1500;
    c.height = 500;
    const g = c.getContext("2d");
    g.fillStyle = "#be8";
    g.fillRect(0, 0, 1500, 500);
    return c.toDataURL().split(",")[1];
  });
  await page
    .locator("#photos")
    .setInputFiles({
      name: "canyon-from-chatgpt.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
  await page.waitForSelector("#images img");
  await page.locator("#len").fill("112");
  await page.locator("#len").press("Tab");
  await page.locator("#login").click();
  await page.waitForFunction(
    () => document.querySelector("#status").textContent === "Connected",
  );
  await page
    .locator("#prompt")
    .fill("Make a simple canyon scenery piece by the track.");
  await page.locator("#ideas").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#toast")
      .textContent.includes("Fixture connection interrupted"),
  );
  assert.equal(await page.locator("#images img").count(), 1);
  await page.locator("#ideas").click();
  await page.getByText("Canyon Shed", { exact: true }).last().waitFor();
  const got = await page.evaluate(
    () => window.qa.calls.filter((c) => c.op === "generate").at(-1).data,
  );
  assert.match(got[1].image_url, /^data:image\/jpeg;base64,/);
  assert.equal(JSON.parse(got[0].text).engineLengthMM, 112);
  assert.equal(JSON.parse(got[0].text).count, 3);
  await page.locator("#cards button").nth(1).click();
  await page.locator("#list button").first().click();
  const size = page.locator("#inspect input").nth(2);
  await size.fill("125");
  await size.press("Tab");
  await page.locator("#save").click();
  await page
    .getByRole("button", { name: "Save in Documents / RailForge", exact: true })
    .click();
  await page.waitForFunction(() =>
    window.qa.calls.some((c) => c.data?.type === "railforge"),
  );
  const project = await page.evaluate(
    () => window.qa.calls.find((c) => c.data?.type === "railforge").data.bytes,
  );
  const doc = JSON.parse(Buffer.from(project, "base64"));
  assert.equal(doc.i, 1);
  assert.equal(doc.photos.length, 1);
  assert.equal(doc.scenes[1].parts[0].s, 1.25);
  await page.reload();
  assert.notEqual(await page.locator("#name").textContent(), "Canyon Shed");
  await page
    .locator("#project")
    .setInputFiles({
      name: "canyon.railforge",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(project, "base64"),
    });
  await page.waitForFunction(
    () => document.querySelector("#name").textContent === "Canyon Shed",
  );
  assert.equal(await page.locator("#images img").count(), 1);
  await page.locator("#export").click();
  await page
    .getByRole("button", { name: "Save in Documents / RailForge", exact: true })
    .click();
  await page.getByText("Print package ready", { exact: true }).waitFor();
  const zipped = await page.evaluate(
    () => window.qa.calls.find((c) => c.data?.type === "zip").data.bytes,
  );
  const files = unzipSync(Buffer.from(zipped, "base64"));
  assert.deepEqual(Object.keys(files).sort(), [
    "00-Scene.png",
    "01-custom-Front.png",
    "01-custom.stl",
    "READ-ME.txt",
  ]);
  const stl = Buffer.from(files["01-custom.stl"]),
    tri = stl.readUInt32LE(80);
  assert.equal(stl.length, 84 + tri * 50);
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tri; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) {
        const f = stl.readFloatLE(84 + i * 50 + 12 + j * 12 + k * 4);
        lo[k] = Math.min(lo[k], f);
        hi[k] = Math.max(hi[k], f);
      }
  assert.deepEqual(
    hi.map((v, i) => v - lo[i]),
    [50, 25, 15],
  );
  assert.equal(lo[2], 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS reference import, failed-request retry, three editable options, project round-trip, private print ZIP, 50x25x15 mm grounded STL.",
  );
} finally {
  await browser.close();
}
