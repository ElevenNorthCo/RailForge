import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 920, height: 680 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.isTauri = true;
    window.qa = { calls: [] };
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, { op, data }) => { if (command === 'railforge_update') return null; window.qa.calls.push({ op, data }); },
    };
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => {
        if (window.qa.denyCopy) throw Error("Clipboard unavailable");
        window.qa.clipboard = text;
      } },
    });
  });
  await page.goto(new URL("./dist/index.html", import.meta.url).href);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Help").focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "RailForge Help" });
  await dialog.waitFor();
  assert.equal(await dialog.locator("ol li").count(), 6);
  assert.match(await dialog.locator("ol").innerText(), /Project settings/);
  const rect = await dialog.boundingBox();
  assert(rect.y >= 0 && rect.y + rect.height <= 680);
  await button("Copy project instructions").click();
  const copied = await page.evaluate(() => window.qa.clipboard);
  assert.match(copied, /model-railroad scenery partner/);
  await page.evaluate(() => { window.qa.denyCopy = true; });
  await button("Copy project instructions").click();
  const fallback = page.getByRole("textbox", { name: "Project instructions to copy" });
  assert.equal(await fallback.evaluate((el) => el.selectionEnd - el.selectionStart), copied.length);
  await button("View the instructions and prompts").click();
  assert.equal(await page.getByRole("textbox", { name: "Project instructions", exact: true }).inputValue(), copied);
  await page.keyboard.press("Escape");
  await button("Help").click();
  await page.getByRole("link", { name: /open chatgpt/i }).click();
  await button("Sketchfab API token").click();
  assert.equal(await dialog.locator("ol li").count(), 5);
  assert.match(await dialog.locator("ol").innerText(), /My Settings → Password/);
  const link = page.getByRole("link", { name: /open sketchfab token settings/i });
  assert.equal(await link.getAttribute("href"), "https://sketchfab.com/settings/password");
  await link.click();
  await button("Go to Model library").click();
  const token = page.getByLabel("Sketchfab API token (optional)", { exact: true });
  assert.equal(await token.getAttribute("type"), "password");
  assert.equal(await token.inputValue(), "");
  await token.fill("test_only");
  await page.keyboard.press("Escape");
  await button("Model library").click();
  assert.equal(await token.inputValue(), "");
  await page.keyboard.press("Escape");
  assert.deepEqual(await page.evaluate(() => window.qa.calls), [
    { op: "help_link", data: { topic: "chatgpt" } },
    { op: "help_link", data: { topic: "sketchfab" } },
  ]);
  assert.deepEqual(errors, []);
  console.log("PASS: Help opens with keyboard, both guides, copy and fallback, safe links, and model library handoff.");
} finally {
  await browser.close();
}
