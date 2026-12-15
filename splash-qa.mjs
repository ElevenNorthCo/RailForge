import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const types={"/":"text/html","/index.html":"text/html","/studio.js":"text/javascript","/style.css":"text/css","/railforge-splash.webp":"image/webp"};
const server=createServer(async (req,res)=>{
  const path=req.url === "/" ? "/index.html" : req.url;
  if(!Object.hasOwn(types,path)){res.writeHead(404).end();return;}
  res.writeHead(200,{"Content-Type":types[path]}).end(await readFile(new URL("./dist"+path,import.meta.url)));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const url="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox","--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:1320,height:850},reducedMotion:"reduce"});
  let unblock;
  const hold=new Promise(resolve=>unblock=resolve);
  await page.route("**/studio.js",async route=>{await hold;await route.continue();});
  await page.goto(url,{waitUntil:"commit"});
  const art=page.locator(".launch-art");
  await art.waitFor();
  await page.waitForFunction(()=>document.querySelector(".launch-art").naturalWidth>0);
  assert.equal(await page.locator("#layoutWorkspace").evaluate(e=>e.inert),true);
  if(process.env.SPLASH_SCREENSHOT)await page.screenshot({path:process.env.SPLASH_SCREENSHOT});
  unblock();
  await page.locator("#launchScreen").waitFor({state:"hidden"});
  assert.equal(await page.locator("#layoutWorkspace").evaluate(e=>e.inert),false);
  await page.getByRole("button",{name:"Studio",exact:true}).click();
  await page.locator("#studioWorkspace").waitFor();

  const fail=await browser.newPage();
  await fail.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){return type==="webgl2"?null:original.call(this,type,...args);};
  });
  await fail.goto(url);
  await fail.getByRole("button",{name:"Retry startup"}).waitFor();
  assert.match(await fail.locator("#launchStatus").textContent(),/couldn’t start/);
  console.log("PASS local art loads while workspace is inert, splash clears on readiness, Studio opens, and graphics startup failure shows Retry.");
} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
