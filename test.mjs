import { chromium } from "playwright-core";
import { unzipSync } from "fflate";
import fs from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1300, height: 840 },
  });
  page.on("pageerror", (e) => console.error(e));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await page.goto(new URL("./RailForge.html", import.meta.url).href);
  await page.waitForSelector("#cards button", { timeout: 10000 });
  await page.screenshot({ path: "preview.png" });
  for (let i = 0; i < 3; i++) {
    await page.locator("#cards button").nth(i).click();
    await page.click("#export");
    const download = page.waitForEvent("download", { timeout: 12000 });
    await page.click("#content button");
    const result = await download.catch(async (e) => {
      console.log(await page.locator("#toast").textContent());
      throw e;
    });
    await result.saveAs("sample" + i + ".zip");
    const files = unzipSync(fs.readFileSync("sample" + i + ".zip"));
    console.log(Object.keys(files));
    for (let [key, bytes] of Object.entries(files))
      if (key.endsWith(".stl")) {
        let v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        assert.equal(v.getUint32(80, true) * 50 + 84, bytes.length);
        assert(files[key.replace(".stl", "-Front.png")]);
      }
    await page.click("#close");
  }
  await page.click("#list button");
  await page.locator("#inspect input").nth(2).fill("80");
  await page.keyboard.press("Tab");
  await page.click("#undo");
  await page.click("#save");
  const wait = page.waitForEvent("download");
  await page.click("#content button");
  const file = await wait;
  await page.setInputFiles("#project", await file.path());
  assert.equal(await page.locator("#name").textContent(), "Freight Yard");
} finally {
  await browser.close();
}
