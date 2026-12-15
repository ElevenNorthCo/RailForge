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
  args:["--no-sandbox","--enable-unsafe-swiftshader"]
});
try {
  const page = await browser.newPage({ viewport:{ width:1320,height:850 } });
  const errors = [];
  page.setDefaultTimeout(7000);
  page.on("pageerror", e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.isTauri = true; window.qa=[];
    let key=false;
    const result=(uid,name,license)=>({uid,name,license,author:"Fixture creator",thumbnail:null});
    window.__TAURI_INTERNALS__={invoke:async (command, {op,data})=>{ if(command==='railforge_update') return null;
      window.qa.push({op,data});
      if(op==="studio_sketchfab_setting"){
        if(data.action==="set")key=true;
        if(data.action==="remove")key=false;
        return JSON.stringify({available:true,saved:key});
      }
      if(op==="sketchfab_search")return JSON.stringify([
        result("e52769d653cd4e52a4acff3041961e65","Fixture pine","CC Attribution-ShareAlike"),
        result("b52769d653cd4e52a4acff3041961e65","Fixture restricted","CC Attribution-NoDerivs")]);
      if(op==="sketchfab_open"||op==="studio_archive_glb")return "ok";
      if(op==="choose")return "Documents/RailForge/fixture.zip";
      if(op==="login")return "gpt-fixture";
      if(op==="studio_intent")return JSON.stringify({op:"rotate",degrees:45});
      throw Error("Unexpected command "+op);
    }};
  });
  await page.goto(new URL("./dist/index.html",import.meta.url).href);
  const btn = (s)=>page.getByRole("button",{name:s,exact:true});
  const log=page.locator("#studioLog"), file=page.locator("#studioFile");
  const wait=async (selector,text)=>page.locator(selector).getByText(text,{exact:false}).waitFor();
  await btn("Studio").click();
  await btn("Layout profile").click();
  await page.getByLabel("Layout name",{exact:true}).fill("N scale");
  await btn("Save layout profile").click();
  await page.locator("#studioMessage").fill("search pine trees");
  await btn("Send").click();
  await page.getByText("Fixture pine",{exact:true}).waitFor();
  await page.locator(".studio-result").first().dragTo(page.locator("#studioViewport"));
  await wait("#studioPending","Waiting for the GLB");
  const picker = page.waitForEvent("filechooser");
  await btn("Choose downloaded GLB").click();
  assert(await picker);
  await file.setInputFiles({name:"tree.glb",mimeType:"model/gltf-binary",buffer:glb(new BoxGeometry(1,2,1))});
  await wait("#studioModelName","Fixture pine");
  await wait("#studioLog","Scale this to your 1:160 layout?");
  await wait("#studioAlert","Original archived");
  assert.equal(await page.locator("#studioViewport canvas").count(),1);
  assert.equal(await page.evaluate(()=>window.qa.filter(v=>v.op==="studio_intent").length),0);
  await btn("Scale to layout").click();
  await log.getByLabel("Full-size object height (mm)").fill("7200");
  await btn("Apply scale").click();
  assert.match(await page.locator("#studioDims").textContent(),/22.5 × 22.5 × 45.0/);
  await btn("Connect ChatGPT").click();
  await btn("ChatGPT is connected").waitFor();
  await page.locator("#studioMessage").fill("Turn that tree a little clockwise");
  await btn("Send").click();
  await btn("Apply request").click();
  assert.match(await page.locator("#studioDims").textContent(),/31.8 × 31.8 × 45.0/);
  await btn("Undo model edit").click();
  assert.match(await page.locator("#studioDims").textContent(),/22.5 × 22.5 × 45.0/);
  const payload=await page.evaluate(()=>window.qa.find(v=>v.op==="studio_intent").data);
  assert.deepEqual(Object.keys(payload).sort(),["dimensions","instruction","scale"]);
  await page.locator("#studioCollectionName").fill("Pines");
  await btn("Create").click();
  await page.locator("#studioCollection").locator("option").filter({hasText:"Pines"}).waitFor({state:"attached"});
  await btn("Save model").click();
  await wait("#studioAlert","Saved to Pines");
  await btn("Export collection").click();
  await page.waitForFunction(()=>window.qa.some(v=>v.op==="choose"));
  const archive=unzipSync(Buffer.from(await page.evaluate(()=>window.qa.find(v=>v.op==="choose").data.bytes),"base64"));
  assert.match(Buffer.from(archive["Credits-and-print-notes.txt"]).toString(),/Fixture creator[\s\S]*ShareAlike[\s\S]*sketchfab\.com/);
  const stlFile=archive["01-Fixture-pine.stl"]; assert.equal(stlFile.length,684);
  await page.getByText("Sketchfab settings",{exact:true}).click();
  await page.locator("#studioToken").fill("mock_token");
  await btn("Save token").click();
  await wait("#studioTokenStatus","system credential store");
  await page.locator("#studioQuery").fill("tree");
  await btn("Search").click();
  await page.getByText("Fixture restricted",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.qa.filter(v=>v.op==="sketchfab_search").at(-1).data.saved),true);
  await btn("Download on Sketchfab").last().click();
  await file.setInputFiles({name:"restricted.glb",mimeType:"model/gltf-binary",buffer:glb(new BoxGeometry(1,2,1))});
  await wait("#studioModelName","Fixture restricted");
  assert.equal(await btn("Check & export STL").isDisabled(),true);
  await page.reload(); await btn("Studio").click();
  await page.locator("#studioCollection").selectOption({label:"Pines"});
  await page.locator("#studioCollectionModels").getByRole("button",{name:"Fixture pine",exact:true}).click();
  await wait("#studioModelName","Fixture pine");
  assert.match(await page.locator("#studioDims").textContent(),/45.0 mm/);
  await btn("Add to layout").click();
  try { await page.locator("#layoutWorkspace").waitFor(); } catch (e) { throw Error((await page.locator("#studioAlert").textContent()) + "\n" + e.message); }
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log("Studio passed: drag handoff, preview before AI, scale, intent and undo, archives and attribution, saved collections after reload, credential boundary, restricted model, add to layout.");
} finally { await browser.close(); }
