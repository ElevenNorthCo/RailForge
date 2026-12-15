// Run on the disposable updater fixture workflow only.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright-core";

const [exe, targetSetup, oldVersion, targetVersion, fixtureDir] = process.argv.slice(2);
assert.ok(exe && targetSetup && /^\d+\.\d+\.\d+$/.test(oldVersion) &&
  /^\d+\.\d+\.\d+$/.test(targetVersion) && fixtureDir);
const savedProject = join(fixtureDir, "Existing-switchyard.railforge");
const marker = "Existing switchyard fixture";
await writeFile(savedProject, JSON.stringify({i:0,mm:140,photos:[],chat:[],sample:false,
  scenes:[{name:marker,parts:[]},{name:"Unused B",parts:[]},{name:"Unused C",parts:[]}]}));
assert.notEqual(oldVersion, targetVersion);
const exeBytes = await readFile(targetSetup);
const signature = (await readFile(targetSetup + ".sig", "utf8")).trim();
const tampered = Buffer.from(exeBytes);
tampered[Math.floor(tampered.length / 2)] ^= 1;
const originalProject = await readFile(savedProject);
let payload = tampered;
let downloads = 0;
const server = createServer((req, res) => {
  if (req.url === "/latest.json") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({version: targetVersion,
      platforms: {"windows-x86_64": {signature, url: "http://127.0.0.1:18427/setup.exe"}}}));
  }
  if (req.url === "/setup.exe") {
    downloads += 1;
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", payload.length);
    return res.end(payload);
  }
  res.writeHead(404).end();
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(18427, "127.0.0.1", resolve);
});

async function until(predicate, ms, reason) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await wait(300);
  }
  throw Error(reason);
}
async function releaseVersion() {
  const escaped = exe.replaceAll("'", "''");
  const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "(Get-Item -LiteralPath '" + escaped + "').VersionInfo.ProductVersion"],
    {windowsHide:true});
  let out = "";
  p.stdout.on("data", b => {out += b});
  const code = await new Promise((resolve, reject) => {p.once("error", reject);p.once("close", resolve)});
  return code === 0 ? out.trim().replace(/^(\d+\.\d+\.\d+)\.0$/, "$1") : null;
}
let child, browser;
let launchError, exited, browserOutput = '';
function capture(chunk) { browserOutput = (browserOutput + chunk).slice(-4000); }
try {
  assert.equal(await releaseVersion(), oldVersion, "fixture baseline already changed");
  child = spawn(exe, [], {env:{...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:"--remote-debugging-port=19237 --use-angle=swiftshader --enable-unsafe-swiftshader --enable-logging=stderr"},
    cwd:join(exe, ".."), windowsHide:true, stdio:["ignore","pipe","pipe"]});
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  child.once("error", e => { launchError = e; });
  child.once("exit", (code, signal) => { exited = {code, signal}; });
  console.log("Started installed fixture, pid:", child.pid);
  try {
    await until(async () => {
      if (launchError) throw launchError;
      if (exited) throw Error("Installed fixture exited before opening WebView2: " + JSON.stringify(exited));
      try { return (await fetch("http://127.0.0.1:19237/json/version", {signal:AbortSignal.timeout(2000)})).ok; }
      catch { return false; }
    }, 45000, "Installed fixture remained running but WebView2 did not expose the local debug endpoint");
  } catch (error) {
    if (browserOutput) console.error(browserOutput);
    throw error;
  }
  browser = await chromium.connectOverCDP("http://127.0.0.1:19237");
  const page = browser.contexts()[0].pages()[0];
  await page.locator("#launchScreen").waitFor({state:"hidden",timeout:30000});
  await page.locator("#project").setInputFiles(savedProject);
  await until(async () => (await page.locator("#name").innerText()) === marker, 6000,
    "Baseline did not open the existing project.");
  const button = page.locator("#updateApp");
  await button.waitFor({state:"visible",timeout:30000});
  assert.match(await button.innerText(), new RegExp(targetVersion.replaceAll(".", "\\.")));
  page.once("dialog", dialog => dialog.dismiss());
  await button.click();
  assert.equal(downloads, 0, "declining confirmation downloaded the update");
  console.log("Passed: baseline, project opening, update offer and cancel.");
  page.once("dialog", dialog => dialog.accept());
  await button.click();
  await until(async () => downloads === 1 && (await button.isEnabled()), 30000,
    "tampered payload did not produce a recoverable installation failure");
  assert.equal(await releaseVersion(), oldVersion, "tampered installer changed the app");
  console.log("Passed: tampered update rejected without replacing the app.");
  payload = exeBytes;
  page.once("dialog", dialog => dialog.accept());
  // The valid path may terminate this WebView while the click is settling.
  await button.click({timeout:10000}).catch(() => {});
  await until(async () => child.exitCode !== null || child.signalCode !== null, 30000,
    "Baseline application did not exit when launching the updater");
  await until(async () => downloads >= 2 && (await releaseVersion()) === targetVersion, 120000,
    "valid signed update did not replace the installed app");
  console.log("Passed: verified signed update replaced the installed binary.");
  await new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  // NSIS relaunch of the replacement inherits the fixture WebView2 environment.
  // Leaving the feed closed proves the new process can launch and reopen offline.
  await until(async () => {
    try { return (await fetch("http://127.0.0.1:19237/json/version")).ok; }
    catch { return false; }
  }, 35000, "Updated application did not relaunch");
  const updated = await chromium.connectOverCDP("http://127.0.0.1:19237");
  browser = updated;
  const updatedPage = updated.contexts()[0].pages()[0];
  await updatedPage.locator("#launchScreen").waitFor({state:"hidden",timeout:30000});
  await updatedPage.locator("#project").setInputFiles(savedProject);
  await until(async () => (await updatedPage.locator("#name").innerText()) === marker, 6000,
    "Updated application could not reopen the project offline");
  assert.equal(await updatedPage.locator("#updateApp").isVisible(), false, "offline launch falsely offered an update");
  assert.deepEqual(await readFile(savedProject), originalProject, "update changed project bytes");
  console.log("Verified prompt cancel, tampered payload rejection/recovery, signed install, automatic relaunch, and reopening the existing project offline.");
} finally {
  // Disconnect the debug client, stop the runner-only fixture app and close the feed.
  await browser?.close().catch(() => {});
  child?.kill();
  if (server.listening) server.close();
}
