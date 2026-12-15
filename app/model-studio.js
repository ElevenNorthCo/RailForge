import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { strToU8, zipSync } from "fflate";
import { readGlb } from "./library-mesh.js";
import { stl } from "./mesh.js";

const el = (id) => document.getElementById("studio" + id);
const modelType = "application/x-railforge-sketchfab";
const uid = (v) => typeof v === "string" && /^[0-9a-f]{32}$/i.test(v);
const bounded = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;
const modelLink = (item) => "https://sketchfab.com/models/" + item.uid;
const licenseOK = (item) => {
  if (!item) return false;
  const s = item.license.toLowerCase();
  // Unknown terms and no-derivatives allow preview but not the editing/export flow.
  return !/(no.?deriv|\bnd\b|editorial|standard)/.test(s)
    && /(public domain|\bcc0\b|attribution|\bcc[- ]by\b)/.test(s);
};
const fmt = (x) => Number(x).toFixed(1);
const id = () => crypto.randomUUID();
const packName = (item) => item.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g,"").slice(0, 36) || "model";

function meshView(host) {
  const renderer = new T.WebGLRenderer({ antialias:true, alpha:true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.setAttribute("aria-label", "Orbitable model");
  host.prepend(renderer.domElement);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(42, 1, 0.01, 100);
  const control = new OrbitControls(camera, renderer.domElement);
  control.minDistance = .3; control.maxDistance = 15;
  const light = new T.DirectionalLight(0xfff5df, 2.35);
  light.position.set(2, 4, 1);
  const grid = new T.GridHelper(5, 24, 0x7c9b80, 0x3c594d);
  scene.add(new T.HemisphereLight(0xfff8eb, 0x506a53, 2), light, grid);
  const material = new T.MeshStandardMaterial({color:0xa5bc7c, roughness:.8, side:T.DoubleSide});
  let object;
  const paint = () => renderer.render(scene, camera);
  const home = () => { camera.position.set(1.65, 1.28, 2.08); control.target.set(0,.29,0); control.update(); paint(); };
  control.addEventListener("change", paint);
  new ResizeObserver(() => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h); camera.aspect = w/h; camera.updateProjectionMatrix(); paint();
  }).observe(host);
  home();
  return {
    home,
    show(mesh, rotation, height) {
      if (object) { scene.remove(object); object.geometry.dispose(); object = null; }
      if (mesh) {
        const geo = new T.BufferGeometry(), coords = [];
        for (let i=0; i<mesh.verts.length; i+=3) coords.push(mesh.verts[i],mesh.verts[i+2],-mesh.verts[i+1]);
        geo.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
        geo.setIndex(mesh.tri); geo.computeVertexNormals();
        object = new T.Mesh(geo,material); object.rotation.y = rotation * Math.PI / 180;
        if(height) object.scale.setScalar(Math.min(4,Math.max(.025,height/(55*mesh.ratio[2]))));
        scene.add(object);
      }
      paint();
    },
  };
}

function storage() {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open("RailForgeModelStudio",1);
    req.onupgradeneeded = () => req.result.createObjectStore("library");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function collectionDb(value) {
  const db = await storage();
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction("library",value===undefined?"readonly":"readwrite");
      const store = tx.objectStore("library");
      const req = value===undefined ? store.get("collections") : store.put(value,"collections");
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function setupModelStudio({native,call,save,profile,setProfile,addPart,login,isConnected}) {
  let viewer, model, pending, choices = new Map(), collections = [], history = [], revision = 0, loadId = 0, searchId = 0;
  let searchKey = "", savedKey = false;
  let collectionReady = false;
  const view = () => viewer ||= meshView(el("Viewport"));
  const btn = (txt, fn) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = txt;
    b.onclick = () => Promise.resolve().then(fn).catch(e => alert(e.message || String(e)));
    return b;
  };
  const alert = (txt) => { el("Alert").textContent = txt; };
  const say = (s, user=false) => {
    const p = document.createElement("p");
    p.textContent=s; p.classList.toggle("from-user",user); el("Log").append(p);
    while (el("Log").children.length>30) el("Log").firstElementChild.remove();
    el("Log").scrollTop = el("Log").scrollHeight;
  };
  function busy(text) { el("Busy").hidden=!text; el("Progress").textContent=text || ""; }
  function permitted(item) { return !!item && (item.source ? licenseOK(item.source) : item.localPermission); }
  function coordinates(item) {
    const r = item.rotation * Math.PI / 180, a = Math.cos(r), b = Math.sin(r);
    const scale = item.height/item.mesh.ratio[2], o = [];
    for(let i=0;i<item.mesh.verts.length;i+=3) {
      const [x,y,z] = item.mesh.verts.slice(i,i+3);
      o.push((x*a-y*b)*scale,(x*b+y*a)*scale,z*scale);
    }
    let lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<o.length;i++){const j=i%3;lo[j]=Math.min(lo[j],o[i]);hi[j]=Math.max(hi[j],o[i]);}
    return {verts:o, dims:hi.map((n,i)=>n-lo[i])};
  }
  function asPart(item) {
    if (!permitted(item)) throw Error("Confirm that you can modify and export this model first.");
    if (!(item.height>0) || !(item.mesh.ratio[2]>0)) throw Error("Set the model height and use a mesh with depth before exporting.");
    const {verts,dims}=coordinates(item);
    if (dims.some(d=>!bounded(d,.0001,5000))) throw Error("The model has invalid dimensions.");
    const p=profile();
    for(const [i,dim] of ["width","depth","height"].entries()) {
      if (p?.[dim]!=null && dims[i]>p[dim]+.01) throw Error("The model exceeds your saved " + dim + " limit ("+p[dim]+" mm).");
    }
    return {dims,part:{k:"mesh",label:item.name.slice(0,40),x:0,y:0,s:1,c:"#90a669",
      mesh:{verts,tri:item.mesh.tri},...(item.source?{source:item.source}:{})}};
  }
  function show() {
    el("ModelName").textContent=model?.name || "No model loaded";
    el("Empty").hidden=!!model;
    el("Source").textContent=model?.source ? [model.source.author,model.source.license || "License not verified","Sketchfab"].filter(Boolean).join(" · ") : model ? "Local GLB · geometry preview" : "Orbit by dragging. Scroll to zoom.";
    el("Dims").textContent=model?.height ? coordinates(model).dims.map(fmt).join(" × ")+" mm (width × depth × height)" : model ? "Preview only · no print scale set" : "";
    el("Undo").disabled=!history.length;
    for(const name of ["Export","Add"]) el(name).disabled=!permitted(model)||!model?.height;
    el("Collect").disabled=!model||!collections.length;
    if (model) view().show(model.mesh,model.rotation,model.height);
    el("Connect").textContent=isConnected() ? "ChatGPT is connected" : "Connect ChatGPT";
  }
  function fitPrompt() {
    if (!model) return;
    if (!model.source && !model.localPermission) {
      say("Only edit or export this file if you have permission.");
      el("Log").append(btn("I can modify and export this model",()=>{if(snapshot!==revision)return;model.localPermission=true;revision++;show();fitPrompt();}));
      return;
    }
    if (!permitted(model)) { say("This is a preview. Sketchfab’s license for this model doesn’t confirm that it can be edited and exported."); return; }
    if (!(model.mesh.ratio[2]>0)) { say("This mesh is flat. Use it as a reference, not a printable 3D solid."); return; }
    say(profile()?.ratio ? "Scale this to your 1:"+profile().ratio+" layout? Enter the full-size height in mm or ask for a specific model height." : "Want to scale it? Tell me the target model height, or set up a layout scale.");
    el("Log").append(btn(profile()?.ratio ? "Scale to layout" : "Set model height", () => scaleField(!!profile()?.ratio)));
  }
  function scaleField(full) {
    const f=document.createElement("form"), label=document.createElement("label"), input=document.createElement("input");
    const snapshot=revision;
    label.append(full ? "Full-size object height (mm)" : "Model height (mm)",input);
    input.type="number";input.min=".5";input.step="any";input.required=true;
    const s=document.createElement("button");s.type="submit";s.textContent="Apply scale";f.append(label,s);
    f.onsubmit=e=>{e.preventDefault();if(snapshot!==revision){f.remove();return;}try{perform({op:"height",mm:Number(input.value)/(full?profile().ratio:1)});f.remove();}catch(err){alert(err.message);}};
    el("Log").append(f);input.focus();
  }
  function use(item) {
    model=item; history=[]; revision++; pending=null; renderPending(); alert(""); show(); fitPrompt();
  }
  function renderPending() {
    el("Pending").hidden=!pending;
    el("Pending").replaceChildren();
    if(!pending)return;
    const title=document.createElement("strong"), instructions=document.createElement("span"), controls=document.createElement("span");
    title.textContent="Waiting for the GLB from "+pending.name;
    instructions.textContent="Download the GLB on Sketchfab. Back here, drag the .glb from Downloads into the viewer or choose it below. If Sketchfab gives you a ZIP, extract it first.";
    const browse=btn("Choose downloaded GLB",()=>el("File").click());
    browse.className="green";
    controls.className="studio-buttons";
    controls.append(browse,btn("Open download page again",()=>call("sketchfab_open",{uid:pending.uid})),btn("Cancel import",()=>{pending=null;renderPending();}));
    el("Pending").append(title,instructions,controls);
    browse.focus({preventScroll:true});
  }
  async function load(file) {
    if (!file) return;
    const source=pending, request=++loadId;
    busy("Loading model geometry…"); alert("");
    try {
      const mesh=await readGlb(file,{preview:true});
      if(request!==loadId) return;
      const item={ id:id(), name:(source?.name||file.name.replace(/\.glb$/i,"")).slice(0,100),mesh,rotation:0,height:null,source,localPermission:false };
      use(item);
      busy("");
      if(native) {
        const reader=new FileReader(), bytes=await new Promise((resolve,reject)=>{
          reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);
        });
        try { await call("studio_archive_glb",{id:item.id,bytes}); if(request===loadId) alert("Original archived in Documents/RailForge/models/downloads."); }
        catch { if(request===loadId) alert("Preview loaded. The original could not be archived; keep your downloaded GLB."); }
      }
    } catch(e) { if(request===loadId) alert(e.message); }
    finally { if(request===loadId) busy(""); }
  }
  function validRow(row) {
    return row && uid(row.uid) && ["name","author","license"].every(k=>typeof row[k]==="string" && row[k].length<=120);
  }
  async function handoff(row) {
    if (!validRow(row)) return;
    if(!native){alert("Sketchfab handoff is available in the desktop app."); return;}
    await call("sketchfab_open",{uid:row.uid});
    pending={uid:row.uid,name:row.name,author:row.author,license:row.license};
    renderPending();alert("Download the GLB in Sketchfab, then drop it here.");
  }
  async function search(q) {
    q=q.trim().slice(0,140);
    if(!q) return;
    if(!native){el("ResultsStatus").textContent="Sketchfab search is available in the desktop app.";return;}
    const request=++searchId;
    el("Query").value=q;
    el("Results").replaceChildren();choices.clear(); el("ResultsStatus").textContent="Searching Sketchfab…";
    try {
      const data=JSON.parse(await call("sketchfab_search",{query:q,token:searchKey,saved:savedKey && !searchKey}));
      if(request!==searchId)return;
      for(const row of data.filter(validRow)) {
        choices.set(row.uid,row);
        const container=document.createElement("div"), text=document.createElement("div");
        container.className="studio-result"; container.draggable=true;
        const img=document.createElement("img");img.alt="";img.loading="lazy";img.referrerPolicy="no-referrer";
        if(typeof row.thumbnail==="string"&&row.thumbnail.startsWith("https://media.sketchfab.com/")) img.src=row.thumbnail;
        const title=document.createElement("b"), meta=document.createElement("small");
        title.textContent=row.name||"Untitled";meta.textContent=[row.author,row.license||"License unknown"].filter(Boolean).join(" · ");
        text.append(title,meta,btn("Download on Sketchfab",()=>handoff(row))); container.append(img,text);
        container.ondragstart=e=>{e.dataTransfer.setData(modelType,row.uid); e.dataTransfer.effectAllowed="copy";};
        el("Results").append(container);
      }
      el("ResultsStatus").textContent=choices.size ? choices.size+" results. Open or drag a card to start a download on Sketchfab." : "No downloadable models found.";
    } catch(e) { if(request===searchId) el("ResultsStatus").textContent=e.message||String(e); }
  }
  function perform({op,mm,degrees,query,message}) {
    if(op==="search") return search(query);
    if(op==="clarify"){say(message);return;}
    if(!model||!permitted(model)) throw Error("Load a model with permission to edit first.");
    if(!["height","rotate","reset"].includes(op)) throw Error("That edit isn't supported.");
    if(op==="height" && (!bounded(mm,.5,1500)||!(model.mesh.ratio[2]>0))) throw Error("Enter a target height between 0.5 and 1,500 mm for a 3D mesh.");
    if(op==="rotate"&&!bounded(degrees,-360,360)) throw Error("Enter a rotation between −360 and 360 degrees.");
    history.push({height:model.height,rotation:model.rotation});if(history.length>20) history.shift();
    if(op==="height") model.height=mm;
    else if(op==="rotate") model.rotation=(model.rotation+degrees)%360;
    else if(op==="reset") {model.height=null;model.rotation=0;}
    else throw Error("That edit isn't supported.");
    revision++; alert(""); show(); say(op==="height"?"Set the model height to "+fmt(mm)+" mm.":op==="rotate"?"Rotated the model "+degrees+"°.":"Restored the original orientation and unset scale.");
  }
  function readIntent(v) {
    if(!v || typeof v!=="object" || Array.isArray(v)) throw Error("No usable edit came back.");
    const fields={height:"mm",rotate:"degrees",search:"query",clarify:"message",reset:null};
    if(!Object.hasOwn(fields,v.op)||Object.keys(v).length!==(fields[v.op] ? 2 : 1)) throw Error("No supported edit came back.");
    if(v.op==="search" && (typeof v.query!=="string" || !v.query.trim() || v.query.length>140)) throw Error("Invalid search.");
    if(v.op==="clarify" && (typeof v.message!=="string" || !v.message.trim() || v.message.length>300)) throw Error("No clarification came back.");
    if(v.op==="height"&&!bounded(v.mm,.5,1500)) throw Error("Invalid target height.");
    if(v.op==="rotate"&&!bounded(v.degrees,-360,360)) throw Error("Invalid rotation.");
    return v;
  }
  async function ask(instruction) {
    if(!instruction) return;
    say(instruction,true);
    let match=instruction.match(/^(?:please )?(?:search(?: sketchfab)?(?: for)?|find)\s+(.+)$/i);
    if(match) return search(match[1]);
    if(/^(yes|scale to (?:my|the) layout)[.!]?$/i.test(instruction)) {scaleField(!!profile()?.ratio);return;}
    match=instruction.match(/^(?:(?:make|scale|set) (?:it|this|the model) (?:to )?)?(\d+(?:\.\d+)?)\s*mm(?: tall)?[.!]?$/i);
    if(match) return perform({op:"height",mm:Number(match[1])});
    match=instruction.match(/^rotate(?: (?:it|this|the model))?\s+(-?\d+(?:\.\d+)?)\s*(?:deg(?:rees)?|°)?[.!]?$/i);
    if(match) return perform({op:"rotate",degrees:Number(match[1])});
    if(/^reset(?: model)?[.!]?$/i.test(instruction)) return perform({op:"reset"});
    if(!native || !isConnected()) {say("Connect ChatGPT for open-ended requests. Exact sizes, rotations and “search pine trees” work here without it.");return;}
    const requested=revision, submit=el("Ask").querySelector("button");
    submit.disabled=true;
    try {
      const context={instruction,dimensions:model?.height?coordinates(model).dims:null,scale:profile()?.ratio??null};
      const plan=readIntent(JSON.parse(await call("studio_intent",context)));
      if(requested!==revision){say("The model changed while I was working. Ask again for this model.");return;}
      if(plan.op==="clarify") return say(plan.message);
      if(plan.op==="search"){say("Search Sketchfab for “"+plan.query+"”?");}
      else {say(plan.op==="height"?"Set the model height to "+fmt(plan.mm)+" mm?":plan.op==="rotate"?"Rotate the model "+plan.degrees+"°?":"Reset the model scale and rotation?");}
      const confirm=btn("Apply request",()=>{if(requested!==revision){confirm.remove();return;}return Promise.resolve(perform(plan)).then(()=>confirm.remove());});
      el("Log").append(confirm);
    } finally {submit.disabled=false;}
  }
  const writtenCredit = (item) => item.source
    ? [item.source.name,item.source.author,item.source.license,modelLink(item.source),"Changes: original textures omitted; scaled to "+fmt(item.height)+" mm; rotation "+item.rotation+"°. Follow original license and requirements."].join("\n")
    : item.name + " | local asset; user confirmed permission.";
  async function exportModels(items, title) {
    if (!items.length) throw Error("This collection is empty.");
    items = structuredClone(items);
    const files={}, notes=["RailForge model export",title,"Millimeters. Check frame clearance, supports, layer previews and printer fit with your slicer.","A passing mesh check does not guarantee a successful print.",""];
    for(const [i,item] of items.entries()){
      const {part,dims}=asPart(item);
      try{files[String(i+1).padStart(2,"0")+"-"+packName(item)+".stl"]=new Uint8Array(await stl(part,1));}
      catch(e){throw Error(item.name+": "+e.message);}
      notes.push(writtenCredit(item),dims.map(fmt).join(" × ")+" mm","");
    }
    files["Credits-and-print-notes.txt"]=strToU8(notes.join("\n"));
    await save(zipSync(files),"zip",native?"choose":"save");
  }
  const collection = () => collections.find(c=>c.id===el("Collection").value);
  async function saveCollections(next, key) {await collectionDb(next);collections=next;renderCollections(key);show();}
  function renderCollections(key=el("Collection").value) {
    el("Collection").replaceChildren(new Option(collections.length?"Select a collection":"No saved collections",""));
    for(const c of collections) el("Collection").append(new Option(c.name,c.id));
    el("Collection").value=collections.some(c=>c.id===key)?key:"";
    const c=collection(), list=el("CollectionModels");list.replaceChildren();
    for(const m of c?.items??[]) list.append(btn(m.name,()=>use(structuredClone(m))));
    el("ExportCollection").disabled=!c?.items?.length;
  }
  el("Collection").onchange=()=>renderCollections();
  el("CollectionForm").onsubmit=async e=>{
    e.preventDefault();const name=el("CollectionName").value.trim();
    if(!name||!collectionReady)return;
    if(collections.some(c=>c.name.toLowerCase()===name.toLowerCase())) return alert("A collection already has that name.");
    if(collections.length>=20)return alert("This workspace supports up to 20 collections.");
    try{const key=id();await saveCollections([...collections,{id:key,name,items:[]}],key);el("CollectionName").value="";}catch(e){alert(e.message);}
  };
  el("Collect").onclick=async()=>{
    const c=collection();
    if(!c)return alert("Choose the collection first.");
    if(!model)return;
    if(c.items.length>=20&&!c.items.some(m=>m.id===model.id))return alert("A collection can hold up to 20 models.");
    const next=structuredClone(collections), target=next.find(x=>x.id===c.id);
    const index=target.items.findIndex(m=>m.id===model.id);
    if(index<0) target.items.push(structuredClone(model)); else target.items[index]=structuredClone(model);
    try{await saveCollections(next,c.id);alert("Saved to "+c.name+".");}catch(e){alert(e.message);}
  };
  el("ExportCollection").onclick=()=>exportModels(collection()?.items??[],collection()?.name??"Collection").catch(e=>alert(e.message));
  el("Export").onclick=()=>exportModels(model?[model]:[],"Single-model export").catch(e=>alert(e.message));
  el("Add").onclick=async()=>{
    try {const {part}=asPart(model);await stl(part,1); await addPart(part);document.getElementById("showLayout").click();}
    catch(e){alert(e.message);}
  };
  el("Profile").onclick=setProfile;
  el("Connect").onclick=async()=>{if(!isConnected()){try{el("Connect").disabled=true;await login();show();}catch(e){alert(e.message || String(e));}finally{el("Connect").disabled=false;}}};
  el("Ask").onsubmit=e=>{e.preventDefault();if(el("Ask").querySelector("button").disabled)return;const p=el("Message"), t=p.value.trim();p.value="";ask(t).catch(e=>alert(e.message||String(e)));};
  el("Search").onsubmit=e=>{e.preventDefault();search(el("Query").value);};
  el("ResetView").onclick=()=>viewer?.home();
  el("Undo").onclick=()=>{if(history.length&&model){Object.assign(model,history.pop());revision++;show();say("Undid the last model edit.");}};
  el("Import").onclick=el("Replace").onclick=()=>el("File").click();
  el("File").onchange=e=>{load(e.target.files[0]);e.target.value="";};
  const drop=el("Viewport");
  drop.ondragover=e=>{e.preventDefault();drop.classList.add("dragging");};
  drop.ondragleave=()=>drop.classList.remove("dragging");
  drop.ondrop=e=>{
    e.preventDefault();drop.classList.remove("dragging");
    const file=e.dataTransfer.files[0], item=choices.get(e.dataTransfer.getData(modelType));
    if(file) load(file); else if(item) handoff(item).catch(e=>alert(e.message||String(e)));
  };
  async function tokenState() {
    if(!native)return;
    try {savedKey=JSON.parse(await call("studio_sketchfab_setting",{action:"status"})).saved===true;}
    catch{savedKey=false;}
    el("TokenStatus").textContent=savedKey?"Token saved in your system credential store. Public search still works without it.":"Public search works without a token. Downloads require Sketchfab sign-in.";
  }
  el("SaveToken").onclick=async()=>{
    const token=el("Token").value.trim();
    if(!native){el("TokenStatus").textContent="API tokens can be saved in the desktop app.";return;}
    if(!/^[a-zA-Z0-9_\-]{1,256}$/.test(token)){el("TokenStatus").textContent="Enter a valid Sketchfab Data API token.";return;}
    try {await call("studio_sketchfab_setting",{action:"set",token});el("Token").value="";searchKey="";await tokenState();}
    catch {searchKey=token;el("Token").value="";el("TokenStatus").textContent="Could not save to the system credential store. This token is available for this session only.";}
  };
  el("ForgetToken").onclick=async()=>{
    searchKey="";el("Token").value="";
    if(!native)return;
    try {await call("studio_sketchfab_setting",{action:"remove"});await tokenState();}
    catch {el("TokenStatus").textContent="Session token cleared. Could not change the system credential store.";}
  };
  let opened=false;
  return () => {
    show();
    if(opened)return; opened=true; tokenState();
    collectionDb().then(data=>{collections=data??[];collectionReady=true;renderCollections();show();}).catch(()=>alert("Local collection storage is unavailable."));
  };
}
