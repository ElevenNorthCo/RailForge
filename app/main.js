import { setupModelStudio } from "./model-studio";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { zipSync, strToU8 } from "fflate";
import { view } from "./view";
import { options, kinds, palettes, shapes } from "./parts";
import { stl } from "./mesh";
import { readGlb, maxTriangles } from "./library-mesh";
const $ = (id) => document.getElementById(id),
  native = isTauri(),
  call = (op, data = null) => invoke("studio", { op, data });
const modal = document.querySelector("dialog");
const updateButton = $("updateApp");
let nextUpdate = null, updating = false, lastUpdateCheck = 0;
async function checkForUpdate() {
  if (!native || updating || Date.now() - lastUpdateCheck < 15 * 60_000) return;
  lastUpdateCheck = Date.now();
  try {
    nextUpdate = await invoke("railforge_update", { expected: null });
    updateButton.hidden = !nextUpdate;
    if (nextUpdate) updateButton.textContent = `Update to ${nextUpdate}`;
  } catch {
    // Unavailable feeds and offline launches must not interrupt editing.
  }
}
updateButton.onclick = async () => {
  if (!nextUpdate || updating) return;
  if (!window.confirm("RailForge will close to install the update. Have you saved your project?")) return;
  const selectedVersion = nextUpdate;
  updating = true;
  updateButton.disabled = true;
  updateButton.textContent = "Installing…";
  try {
    await invoke("railforge_update", { expected: selectedVersion });
  } catch {
    toast("Update couldn’t install. Keep RailForge open and try again.");
  } finally {
    updating = false;
    updateButton.disabled = false;
    updateButton.textContent = `Update to ${selectedVersion}`;
  }
};
if (native) {
  window.addEventListener("focus", checkForUpdate);
  void checkForUpdate();
}
let doc = {
    scenes: options(),
    i: 0,
    mm: 140,
    photos: [],
    chat: [],
    sample: true,
  },
  selected = -1,
  history = [],
  connected = false,
  timer;
const layout = () => doc.scenes[doc.i],
  part = () => layout().parts[selected],
  label = (p) =>
    ["custom", "mesh"].includes(p.k) ? p.label : p.k[0].toUpperCase() + p.k.slice(1);
function toast(txt) {
  clearTimeout(timer);
  $("toast").textContent = txt;
  $("toast").hidden = false;
  timer = setTimeout(() => ($("toast").hidden = true), 6500);
}
function action(el, f) {
  el.onclick = async () => {
    try {
      await f();
    } catch (e) {
      modal.close();
      toast(e.message || String(e));
    }
  };
}
function button(parent, text, f) {
  let el = document.createElement("button");
  el.textContent = text;
  action(el, f);
  $(parent).append(el);
  return el;
}
function remember() {
  history.push(structuredClone(doc));
  if (history.length > 15) history.shift();
}
function change(fn) {
  remember();
  fn();
  refresh();
}
function check(ok) {
  if (!ok) throw Error("Invalid scene data. Try a simpler design.");
}
const hex = (s) => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s),
  num = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
function valid(arr, n, allowImports = false) {
  check(Array.isArray(arr) && arr.length === n);
  for (let l of arr) {
    check(
      typeof l.name === "string" &&
        l.name.length <= 55 &&
        Array.isArray(l.parts) &&
        l.parts.length <= 18,
    );
    for (let p of l.parts) {
      check(
        (kinds.includes(p.k) || (allowImports && p.k === "mesh")) &&
          num(p.x, -65, 65) &&
          num(p.y, -38, 38) &&
          num(p.s, 0.25, 3) &&
          hex(p.c),
      );
      if (p.k === "mesh") {
        const { verts, tri } = p.mesh ?? {};
        check(typeof p.label === "string" && p.label.length <= 40 &&
          Array.isArray(verts) && verts.length >= 12 && verts.length <= maxTriangles * 9 &&
          verts.length % 3 === 0 && verts.every((v) => num(v, -3000, 3000)) &&
          Array.isArray(tri) && tri.length >= 12 && tri.length <= maxTriangles * 3 &&
          tri.length % 3 === 0 && tri.every((v) => Number.isInteger(v) && num(v, 0, verts.length / 3 - 1)));
      }
      if (p.source !== undefined) check(allowImports && validSource(p.source));
      if (p.k === "custom") {
        check(
          typeof p.label === "string" &&
            p.label.length <= 40 &&
            Array.isArray(p.solids) &&
            p.solids.length > 0 &&
            p.solids.length <= 30,
        );
        for (let o of p.solids)
          check(
            hex(o.color) &&
              num(o.x, -65, 65) &&
              num(o.y, -65, 65) &&
              num(o.z, 0, 100) &&
              [o.w, o.d, o.h, o.t ?? 1].every((t) => num(t, 0.1, 100)) &&
              o.r === undefined,
          );
      }
    }
  }
  return arr;
}
const v = view($("viewport"), (i) => {
  selected = i;
  refresh(false);
});
action($("home"), v.home);
action($("spin"), () => ($("spin").textContent = v.spin() ? "Pause" : "Spin"));
action(
  $("guide"),
  () => ($("guide").textContent = v.guide() ? "Hide train" : "Show train"),
);
action($("undo"), () => {
  if (history.length) {
    doc = history.pop();
    selected = -1;
    refresh();
  }
});
for (let k of kinds.slice(0, -1)) $("add").add(new Option(label({ k }), k));
$("add").onchange = (e) => {
  let k = e.target.value;
  e.target.value = "";
  if (k && layout().parts.length < 18)
    change(() => {
      selected =
        layout().parts.push({ k, x: 0, y: 16, s: 1, c: palettes[0] }) - 1;
    });
};
$("len").onchange = (e) =>
  change(() => (doc.mm = Math.max(30, Math.min(600, +e.target.value || 140))));
function refresh(cards = true) {
  const l = layout();
  $("len").value = doc.mm;
  $("name").textContent = l.name;
  $("count").textContent = l.parts.length + " scenery parts";
  $("undo").disabled = !history.length;
  $("badge").textContent = doc.sample ? "Sample layout" : "Custom layout";
  if (cards) {
    $("cards").replaceChildren();
    doc.scenes.forEach((scene, i) => {
      const b = button("cards", "", () => {
        doc.i = i;
        selected = -1;
        refresh(false);
      });
      const img = new Image();
      img.src = v.thumb(scene);
      const s = document.createElement("span");
      s.textContent = scene.name;
      b.append(img, s);
    });
  }
  Array.from($("cards").children).forEach((b, i) =>
    b.classList.toggle("active", doc.i === i),
  );
  v.draw(l, selected);
  $("list").replaceChildren();
  $("inspect").hidden = !part();
  l.parts.forEach((p, i) => {
    let b = button("list", i + 1 + ". " + label(p), () => {
      selected = i;
      refresh(false);
    });
    let s = document.createElement("span");
    s.textContent = Math.round(p.s * 100) + "%";
    b.append(s);
    b.classList.toggle("active", i === selected);
  });
  if (part()) {
    let p = part(),
      el = $("inspect");
    el.replaceChildren(document.createTextNode(label(p) + "  "));
    for (const [key, text, max] of [
      ["x", " X ", 65],
      ["y", " Y ", 38],
      ["s", " Size % ", 300],
    ]) {
      let input = document.createElement("input");
      input.type = "number";
      input.value = Math.round(p[key] * (key === "s" ? 100 : 1));
      input.max = max;
      input.min = key === "s" ? 25 : -max;
      input.setAttribute("aria-label", text);
      input.onchange = () =>
        change(
          () =>
            (p[key] =
              Math.min(max, Math.max(+input.min, +input.value)) /
              (key === "s" ? 100 : 1)),
        );
      el.append(text, input);
    }
    if (["depot", "shed", "tank", "freight"].includes(p.k)) {
      let input = document.createElement("input");
      input.type = "color";
      input.value = p.c;
      input.onchange = () => change(() => (p.c = input.value));
      el.append(" ", input);
    }
    button("inspect", "Print…", printOne);
    button("inspect", "Remove", () =>
      change(() => {
        l.parts.splice(selected, 1);
        selected = -1;
      }),
    );
    button("inspect", "×", () => {
      selected = -1;
      refresh(false);
    });
  }
  $("images").replaceChildren();
  doc.photos.forEach((src, i) => {
    let b = button("images", "", () => change(() => doc.photos.splice(i, 1)));
    let img = new Image();
    img.src = src;
    b.append(img);
    b.title = "Remove photo " + (i + 1);
  });
  $("thread").replaceChildren();
  for (let t of doc.chat.slice(-2)) {
    let el = document.createElement("div");
    el.textContent = t;
    $("thread").append(el);
  }
  $("thread").scrollTop = $("thread").scrollHeight;
}
function dialog(title, text) {
  $("title").textContent = title;
  $("content").replaceChildren();
  para(text);
  if (!modal.open) modal.showModal();
}
function para(text) {
  let el = document.createElement("p");
  el.textContent = text;
  $("content").append(el);
}
const conceptTemplates = [
  {
    label: "One-design prompt",
    tip: "Paste into a ChatGPT chat, fill in the measurements, and attach a photo if you have one.",
    text: `Help me design one piece of scenery for my model railroad.

Piece or area: [e.g., rock cut, depot, or tunnel portal]
Scale: [e.g., N scale]
Usable space (W × D × H in mm): [measure it]
Minimum clearance from track and rolling stock: [measure it]
Era, location, and style: [optional]

If I attach a photo of my layout, keep the tracks and existing scenery unchanged and show the new piece only in the area I name. If I attach a concept image, use it as inspiration and refine it. If I attach nothing, create visuals from the description. Ask about any critical measurement I left blank; don't estimate it from the picture.

Offer three distinct visual concepts at the same viewpoint and footprint so I can compare them. Generate them if images are available; otherwise give me image prompts. Once I pick one, make a clean reference image and give me a short RailForge brief with the style, colors, measured footprint, height, clearances, and separate printable parts. Avoid thin floating details and don't promise it will print without checking the slicer.`,
  },
  {
    label: "Project instructions",
    tip: "Create a Project in ChatGPT and paste this into its Project instructions. Use the one-design prompt for each piece.",
    text: `You are my model-railroad scenery partner. Help me plan one buildable piece at a time for my RailForge layout.

At the start of each design, ask only for missing essentials: scale, subject, usable width/depth/height in millimeters, and required track or rolling-stock clearance. Use my measured dimensions as the source of truth. Never infer exact dimensions from a photo.

If I attach a layout photo, preserve the track, perspective, and existing scenery and identify the area I want to change. If I attach a concept image, help me refine it. If I don't have an image, help me create one from my description. When I ask for visuals, offer three distinct numbered ideas and create the views when image generation is available. Keep the footprint and viewpoint comparable. For the chosen design, make one clean reference image with the piece easy to see. If image generation is unavailable, say so and provide a ready-to-use image prompt instead.

Favor separate, simple solid parts over hair-thin details, unsupported spans, and floating pieces. Describe printability as an estimate, not a guarantee. Finish with a short RailForge brief I can paste into its scene designer: chosen piece, style, colors, measured footprint, height, clearances, and the parts to model. Remind me to save the chosen reference image as JPG, PNG, or WebP and import it manually into RailForge. The concept image is a reference, not an STL.`,
  },
];
function showConceptHelp(initial = 0) {
  dialog(
    "Make concept images in ChatGPT",
    "Save the image you like, then use Add photos or concept images in RailForge. RailForge uses the image as a reference for editable 3D scenery.",
  );
  const tabs = document.createElement("div");
  tabs.className = "concept-tabs";
  $("content").append(tabs);
  const tip = document.createElement("p");
  const field = document.createElement("textarea");
  field.readOnly = true;
  field.className = "concept-prompt";
  const choices = conceptTemplates.map((template, index) => {
    const control = document.createElement("button");
    control.textContent = template.label;
    action(control, () => select(index));
    tabs.append(control);
    return control;
  });
  function select(i) {
    const selectedTemplate = conceptTemplates[i];
    choices.forEach((button, index) =>
      button.setAttribute("aria-pressed", String(i === index)),
    );
    tip.textContent = selectedTemplate.tip;
    field.value = selectedTemplate.text;
    field.setAttribute("aria-label", selectedTemplate.label);
  }
  $("content").append(tip, field);
  const feedback = document.createElement("p");
  feedback.setAttribute("role", "status");
  button("content", "Copy text", async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      feedback.textContent = "Copied to clipboard.";
    } catch {
      field.focus();
      field.select();
      feedback.textContent = "Text selected. Press Ctrl+C or Command+C to copy.";
    }
  }).className = "green";
  $("content").append(feedback);
  select(initial);
}
action($("conceptHelper"), () => showConceptHelp());
const setupGuides = [
  {
    label: "ChatGPT Project",
    intro: "Set up once, then reuse it for each piece of scenery.",
    steps: [
      "Open ChatGPT in your browser and sign in. In the sidebar, choose New project and name it “RailForge Scenery.”",
      "Open the project. Choose the three dots in the upper-right corner, then Project settings.",
      "Use Copy project instructions below. Paste the text into Project instructions and save. This applies only to this project, not your whole ChatGPT account.",
      "Start a new chat inside the project. Use Get ChatGPT prompts in RailForge for the One-design prompt. Fill in your scale, measured width, depth, height and track clearance. Attach a layout photo if you have one.",
      "Ask ChatGPT for concept images and save the one you like as JPG, PNG or WebP. Back in RailForge, choose Add photos or concept images. Paste the design brief in the Scene designer, use Continue with ChatGPT if needed, and choose 3 new ideas.",
      "Pick and edit a scene, save the RailForge project, then Export parts. Open an STL in your slicer using millimeters and check fit before printing. The concept image is a reference, not a printable model.",
    ],
    link: "https://chatgpt.com/",
    target: "chatgpt",
    linkLabel: "Open ChatGPT",
  },
  {
    label: "Sketchfab API token",
    intro: "A token is optional. You can search downloadable models in RailForge without one.",
    steps: [
      "Open Sketchfab settings using the link below. Sign in to your own Sketchfab account if prompted. You can also get there from your profile menu: My Settings → Password.",
      "Find the API token section and copy the token, not your account password. Paste it only into the masked field in RailForge, never in ChatGPT, a screenshot, or a message.",
      "In RailForge desktop, open Model library. Paste it into Sketchfab API token (optional). Enter “pine tree” and select Search Sketchfab. The token is not saved and is cleared when you close the library.",
      "Choose Preview / download on a result to open its Sketchfab page. Check the license and sign in there to download a GLB if available. The token does not sign you in for downloads.",
      "Return to RailForge and choose Import downloaded GLB on that result to keep the source and credit. Select your file, set the height and check fit using Layout profile. If the mesh can't be used as a printable solid, try another model or choose Use as design inspiration. Check the STL in your slicer before printing.",
    ],
    link: "https://sketchfab.com/settings/password",
    target: "sketchfab",
    linkLabel: "Open Sketchfab token settings",
  },
];
function copyFromHelp(text, feedback) {
  return async () => {
    try {
      await navigator.clipboard.writeText(text);
      feedback.textContent = "Copied to clipboard.";
    } catch {
      const fallback = feedback.nextElementSibling ?? document.createElement("textarea");
      fallback.className = "concept-prompt";
      fallback.setAttribute("aria-label", "Project instructions to copy");
      fallback.readOnly = true;
      fallback.value = text;
      feedback.after(fallback);
      fallback.focus();
      fallback.select();
      feedback.textContent = "Text selected. Press Ctrl+C or Command+C to copy.";
    }
  };
}
function showSetupHelp() {
  dialog("RailForge Help", "Follow either walkthrough at your own pace. The sample editor works without either account.");
  const host = $("content");
  const choices = document.createElement("div");
  choices.className = "concept-tabs";
  const body = document.createElement("section");
  body.className = "help-guide";
  host.append(choices, body);
  const tabs = setupGuides.map(({label}, i) => {
    const tab = document.createElement("button");
    tab.textContent = label;
    choices.append(tab);
    action(tab, () => select(i));
    return tab;
  });
  function select(i) {
    tabs.forEach((tab, j) => tab.setAttribute("aria-pressed", String(i === j)));
    body.replaceChildren();
    const guide = setupGuides[i];
    const intro = document.createElement("p");
    intro.textContent = guide.intro;
    const list = document.createElement("ol");
    for (const step of guide.steps) {
      const item = document.createElement("li");
      item.textContent = step;
      list.append(item);
    }
    body.append(intro, list);
    const link = document.createElement("a");
    link.href = guide.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = guide.linkLabel + " ↗";
    if (native) link.addEventListener("click", async (event) => {
      event.preventDefault();
      try { await call("help_link", {topic: guide.target}); }
      catch { toast("Could not open the browser. Go to " + guide.link); }
    });
    body.append(link);
    const feedback = document.createElement("p");
    feedback.setAttribute("role", "status");
    function addButton(label, handler, primary = false) {
      const btn = document.createElement("button");
      btn.textContent = label;
      if (primary) btn.className = "green";
      body.append(btn);
      action(btn, handler);
    }
    if (i === 0) {
      addButton("Copy project instructions", copyFromHelp(conceptTemplates[1].text, feedback), true);
      addButton("View the instructions and prompts", () => showConceptHelp(1));
    } else {
      addButton("Go to Model library", () => $("modelLibrary").click(), true);
    }
    body.append(feedback);
  }
  select(0);
}
action($("help"), showSetupHelp);
action($("close"), () => modal.close());
action($("upload"), () => $("photos").click());
$("photos").onchange = async (e) => {
  try {
    for (let f of e.target.files) {
      if (doc.photos.length >= 4)
        throw Error("Four photos maximum. Click a photo to remove it.");
      if (!["image/jpeg", "image/png", "image/webp"].includes(f.type))
        throw Error("Use JPG, PNG or WebP.");
      let img = await createImageBitmap(f),
        ratio = Math.min(1, 1280 / Math.max(img.width, img.height)),
        c = document.createElement("canvas");
      c.width = img.width * ratio;
      c.height = img.height * ratio;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      img.close();
      change(() => doc.photos.push(c.toDataURL("image/jpeg", 0.84)));
    }
  } catch (e) {
    toast(e.message);
  } finally {
    e.target.value = "";
  }
};
if (!native) {
  $("login").textContent = "Desktop sign-in only";
  $("notice").textContent =
    "Offline preview · Use the desktop app for AI design. Select a model for manual edits.";
}
async function toggleChatGPT() {
  if (!native)
    return toast(
      "Use the desktop app for ChatGPT. You can try all manual controls here.",
    );
  if ($("login").disabled) return;
  $("login").disabled = true;
  $("status").textContent = connected ? "" : "Check browser";
  try {
    let model = await call(connected ? "logout" : "login");
    connected = !!model;
    $("login").textContent = connected
      ? "Disconnect ChatGPT"
      : "Continue with ChatGPT";
    $("login").title = model;
  } finally {
    $("status").textContent = connected ? "Connected" : "";
    $("login").disabled = false;
  }
}
action($("login"),toggleChatGPT);
async function ask(n) {
  if (!connected)
    return toast(
      native
        ? "Connect ChatGPT first."
        : "AI is available in RailForge desktop.",
    );
  const request =
    $("prompt").value.trim() ||
    "Design scenery to match the attached references.";
  const input = [
    {
      type: "input_text",
      text: JSON.stringify({
        request,
        count: n,
        engineLengthMM: doc.mm,
        layoutProfile: doc.profile ?? null,
        current: { name: layout().name, parts: layout().parts.filter((p) => p.k !== "mesh").map(({ source, ...p }) => p) },
        selectedPart: layout().parts.slice(0,selected).some((p)=>p.k==="mesh") || part()?.k==="mesh" ? -1 : selected,
        history: doc.chat.slice(-4),
      }),
    },
    ...doc.photos.map((image_url) => ({ type: "input_image", image_url })),
  ];
  dialog(
    "Designing scenery…",
    "Waiting for ChatGPT. Close to discard the result.",
  );
  const id = Symbol();
  modal.job = id;
  try {
    let raw = await call("generate", input);
    if (!modal.open || modal.job !== id) return;
    const res = JSON.parse(
      raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1),
    );
    valid(res.options, n);
    check(res.options.every((l) => l.parts.length));
    if (n === 1) {
      res.options[0].parts.push(...layout().parts.filter((p) => p.k === "mesh"));
      check(res.options[0].parts.length <= 18);
    }
    change(() => {
      if (n === 3) {
        doc.scenes = res.options;
        doc.i = 0;
      } else doc.scenes[doc.i] = res.options[0];
      doc.sample = false;
      selected = -1;
      doc.chat.push(request, String(res.reply).slice(0, 600));
      doc.chat = doc.chat.slice(-8);
    });
    $("prompt").value = "";
  } finally {
    if (modal.job === id) modal.close();
  }
}
action($("ideas"), () => ask(3));
action($("edit"), () => ask(1));
function bytes(s) {
  return Uint8Array.from(atob(s.split(",")[1]), (c) => c.charCodeAt(0));
}
async function save(data, type, op = "save") {
  if (native) {
    let reader = new FileReader(),
      b64 = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob([data]));
      });
    let path = await call(op, { type, bytes: b64 });
    toast("Saved " + path);
    return path;
  }
  let a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = "RailForge-" + Date.now() + "." + type;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function choices(title, desc, fn) {
  dialog(title, desc);
  button("content", native ? "Save in Documents / RailForge" : "Download", () =>
    fn("save"),
  ).className = "green";
  if (native) {
    button("content", "Save as…", () => fn("choose"));
    button("content", "Open RailForge folder", () => call("folder"));
  }
}
action($("save"), () =>
  choices(
    "Save editable project",
    "Includes the layouts, reference photos and design chat. Keep this file private.",
    async (op) => {
      modal.close();
      await save(strToU8(JSON.stringify(doc)), "railforge", op);
    },
  ),
);
action($("openFile"), () => $("project").click());
$("project").onchange = async (e) => {
  try {
    let file = e.target.files[0];
    check(file.size < 18000000);
    let x = JSON.parse(await file.text());
    valid(x.scenes, 3, true);
    check(x.profile === undefined || validProfile(x.profile));
    check(
      [0, 1, 2].includes(x.i) &&
        num(x.mm, 30, 600) &&
        Array.isArray(x.photos) &&
        x.photos.length <= 4 &&
        x.photos.every(
          (a) =>
            typeof a === "string" &&
            /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(a),
        ) &&
        Array.isArray(x.chat) &&
        x.chat.every((t) => typeof t === "string"),
    );
    change(() => {
      doc = x;
      selected = -1;
    });
  } catch {
    toast("Could not read this RailForge project.");
  } finally {
    e.target.value = "";
  }
};

const validProfile = (p) => !!p && typeof p.name === "string" && p.name.length <= 60 &&
  Number.isInteger(p.ratio) && num(p.ratio, 1, 500) &&
  ["width", "depth", "height", "clearance"].every((k) =>
    p[k] === null || num(p[k], k === "clearance" ? 0 : 0.1, 1500));

function labeledField(parent, label, type, value, maxLength) {
  const wrapper = document.createElement("label"), field = document.createElement("input");
  wrapper.className = "library-field";
  wrapper.textContent = label;
  field.type = type;
  field.value = value ?? "";
  if (maxLength) field.maxLength = maxLength;
  wrapper.append(field);
  parent.append(wrapper);
  return field;
}
const modelUid = (x) => typeof x === "string" && /^[a-f0-9]{32}$/i.test(x);
const modelUrl = (id) => "https://sketchfab.com/models/" + id;
const validSource = (x) => !!x && modelUid(x.uid) && ["name","author","license"].every((k) => typeof x[k] === "string" && x[k].length <= 120);
const attribution = (x) => [x.name, x.author || "author on source page", x.license || "license on source page", modelUrl(x.uid)].join(" | ");
function fitWarning(p, size) {
  const profile = doc.profile;
  if (!profile) return "";
  const mm = size.map((x) => x * doc.mm / 56);
  for (const [i, dim] of ["width","depth","height"].entries()) {
    if (profile[dim] != null && mm[i] > profile[dim] + 0.01)
      return "Exceeds the saved " + dim + " limit (" + profile[dim] + " mm). Resize the part or update the layout profile.";
  }
  if (profile.clearance != null) {
    const c = profile.clearance * 56 / doc.mm;
    if (p.y + size[1]/2 > -23-c+0.001 && p.y - size[1]/2 < -1+c-0.001)
      return "Overlaps the track guide or its saved clearance. Move the part away from the track.";
  }
  return "";
}
action($("layoutProfile"), () => {
  dialog("Layout profile", "Saved with this project. Limits are real model millimeters for an individual part. Blank limits are not checked.");
  const el = $("content"), p = doc.profile ?? {};
  const name = labeledField(el, "Layout name", "text", p.name, 60);
  const ratio = labeledField(el, "Scale denominator (160 for 1:160)", "number", p.ratio ?? 160);
  const w = labeledField(el, "Maximum part width (mm)", "number", p.width);
  const d = labeledField(el, "Maximum part depth (mm)", "number", p.depth);
  const h = labeledField(el, "Maximum part height (mm)", "number", p.height);
  const c = labeledField(el, "Extra clearance from the track guide (mm)", "number", p.clearance);
  const value = (field) => field.value === "" ? null : Number(field.value);
  button("content", "Save layout profile", () => {
    const profile = { name:name.value.trim(), ratio:Number(ratio.value), width:value(w), depth:value(d), height:value(h), clearance:value(c) };
    if (!validProfile(profile)) throw Error("Use a scale from 1 to 500 and nonnegative measured limits.");
    change(() => { doc.profile = profile; });
    modal.close();
    toast("Layout profile saved. Save the project file to keep it.");
  }).className = "green";
  if (doc.profile) button("content", "Clear layout profile", () => {
    change(() => { delete doc.profile; });
    modal.close();
  });
});

function importDialog(source) {
  if (modal.open) modal.close();
  dialog("Size and import a GLB", "Download the GLB from its source, then choose it here. Only import models you can modify and export under their license.");
  const el = $("content");
  if (source) para(attribution(source));
  const file = labeledField(el,"Local GLB file","file");
  file.accept = ".glb,model/gltf-binary";
  const permitLabel = document.createElement("label"), permit = document.createElement("input");
  permit.type = "checkbox";
  permitLabel.append(permit, " I checked that I may modify and export this model.");
  el.append(permitLabel);
  const height = labeledField(el,"Target model height (mm)","number",doc.profile?.height ?? null);
  const full = labeledField(el,"Or full-size subject height (mm)","number");
  if (doc.profile) {
    para("Scale: 1:" + doc.profile.ratio + ". Enter full-size height instead of target height to use this ratio.");
    height.addEventListener("input", () => { if (height.value) full.value = ""; });
    full.addEventListener("input", () => { if (full.value) height.value = ""; });
  } else {
    full.parentElement.hidden = true;
  }
  const status = document.createElement("p");
  status.setAttribute("role","status");
  el.append(status);
  const submit = button("content","Check mesh & add to scene", async () => {
    submit.disabled = true;
    try {
      if (!permit.checked || !file.files[0]) throw Error("Choose a GLB and confirm permission to use it.");
      if (layout().parts.length >= 18) throw Error("Remove a part first; this layout supports 18 parts.");
      const mm = full.value && doc.profile ? Number(full.value)/doc.profile.ratio : Number(height.value);
      if (!num(mm, 0.5, 1500)) throw Error("Enter a target height from 0.5 to 1,500 mm.");
      const {verts, tri, ratio} = await readGlb(file.files[0]);
      const units = mm * 56 / doc.mm, d = ratio[1]*units, w = ratio[0]*units;
      if (Math.max(d,w,units) > 120 || units < 0.05) throw Error("The scaled GLB is too large or too small for this editor. Choose a different height.");
      const extra = (doc.profile?.clearance ?? 0) * 56 / doc.mm;
      const y = Math.max(12, -1+extra+d/2);
      if (y+d/2>38) throw Error("This part doesn't fit beside the track guide; reduce depth or clearance.");
      const p = {k:"mesh",label:(source?.name || file.files[0].name.replace(/\.glb$/i,"")).slice(0,40),x:0,y,s:1,c:"#60805b",mesh:{verts:verts.map((n)=>n*units),tri},...(source ? {source} : {})};
      const problem = fitWarning(p, [w,d,units]);
      if (problem) throw Error(problem);
      await stl(p,doc.mm/56);
      if (!modal.open || !el.contains(file)) return;
      const projected = strToU8(JSON.stringify(doc)).length + strToU8(JSON.stringify(p)).length;
      if (projected > 17500000) throw Error("This project is too large to add another GLB. Try a simpler model.");
      change(() => { selected=layout().parts.push(p)-1; });
      modal.close();
      toast("Closed mesh added at " + mm.toFixed(1) + " mm tall. Check it in the slicer.");
    } catch(e) {
      status.textContent = e.message + " If it isn't a solid, use it as visual reference and make a simpler model.";
    } finally { submit.disabled = false; }
  });
  submit.className="green";
}
action($("modelLibrary"), () => {
  dialog("Model library", native
    ? "Search downloadable Sketchfab models and preview them on the creator's page. A personal API token is optional for search and stays in this dialog. Download on Sketchfab, then import the GLB here."
    : "Sketchfab search uses the desktop app. You can still import a local GLB below.");
  button("content","Import a local GLB",() => importDialog());
  if (!native) return;
  const el = $("content"), token = labeledField(el,"Sketchfab API token (optional)","password","",256);
  token.autocomplete = "off";
  modal.addEventListener("close", () => { token.value = ""; }, {once:true});
  const q = labeledField(el,"Search downloadable models","search","",140);
  q.placeholder="e.g. pine tree";
  const results = document.createElement("div"), note = document.createElement("p");
  results.className = "library-results";
  note.setAttribute("role","status");
  const search = button("content","Search Sketchfab",async () => {
    if (!q.value.trim()) { note.textContent="Enter a model name."; return; }
    search.disabled = true;
    results.replaceChildren();
    note.textContent="Searching…";
    try {
      const rows = JSON.parse(await call("sketchfab_search",{query:q.value.trim(),token:token.value.trim()}));
      if (!modal.open || !el.contains(q)) return;
      for (const row of rows.filter(validSource)) {
        const card=document.createElement("div"), icon=document.createElement("span"), details=document.createElement("div");
        card.className="library-card";
        if (typeof row.thumbnail==="string" && row.thumbnail.startsWith("https://media.sketchfab.com/")) {
          const img=new Image();img.alt="";img.src=row.thumbnail;img.loading="lazy";img.referrerPolicy="no-referrer";icon.append(img);
        }
        const title=document.createElement("b");
        title.textContent=row.name || "Untitled model";
        const credit=document.createElement("small");
        credit.textContent=[row.author,row.license || "Check license on Sketchfab"].filter(Boolean).join(" · ");
        details.append(title,credit);
        for (const [label, fn] of [
          ["Preview / download", async () => {
            try { await call("sketchfab_open",{uid:row.uid}); }
            catch(e) { note.textContent=e.message || String(e); }
          }],
          ["Import downloaded GLB", () => importDialog({uid:row.uid,name:row.name,author:row.author,license:row.license})],
          ["Use as design inspiration", () => {
            const prompt = $("prompt");
            prompt.value = "Design original printable scenery inspired by this general subject: " + row.name +
              ". Do not copy the source mesh. Use simple connected solids with a stable base. Follow my saved layout limits.";
            modal.close(); prompt.focus();
          }],
        ]) {
          const b=document.createElement("button"); b.textContent=label; action(b,fn); details.append(b);
        }
        card.append(icon,details);results.append(card);
      }
      note.textContent=results.children.length ? results.children.length + " models. Verify license and file type before importing." : "No downloadable models found.";
    } catch(e) { note.textContent=e.message || String(e); }
    finally { search.disabled=false; }
  });
  q.addEventListener("keydown",(e) => {if(e.key==="Enter"&&!search.disabled) search.click();});
  el.append(note,results);
});

const guidance =
  "STLs use millimeters. Confirm size, bed fit, thin features, support and orientation in your slicer. Check the sliced layers before printing. Colors are painting references.";
function dimensions(size) {
  return size.map((x) => ((x * doc.mm) / 56).toFixed(1)).join(" × ") + " mm";
}
function printOne() {
  let p = part();
  v.draw(layout(), -1);
  let { png, size } = v.front(p);
  v.draw(layout(), selected);
  const warning = fitWarning(p, size);
  dialog(label(p), dimensions(size) + " (width × depth × height). " + guidance + (warning ? " " + warning : ""));
  let img = new Image();
  img.src = png;
  img.style.width = "100%";
  $("content").prepend(img);
  if (warning) return;
  if (p.source) {
    para("Source: " + attribution(p.source) + ". Use Export parts for a ZIP that preserves attribution.");
    return;
  }
  async function send(op) {
    let data = await stl(p, doc.mm / 56);
    modal.close();
    await save(data, "stl", op);
  }
  if (native) {
    button("content", "Open STL with default app", () =>
      send("slice"),
    ).className = "green";
    para(
      "Set your slicer as the default STL app. Choose its printer profile there to start a print.",
    );
  }
  button("content", "Save individual STL", () =>
    send(native ? "choose" : "save"),
  );
}
async function pack(op) {
  modal.close();
  toast("Checking meshes and rendering color views…");
  await new Promise((resolve) => setTimeout(resolve, 60));
  const files = {},
    l = layout();
  try {
    files["00-Scene.png"] = bytes(v.overview(l));
    let notes = [
      "RailForge | " + l.name,
      "Engine length reference: " + doc.mm + " mm",
      "Print one of each numbered STL. Train, track and display base are guides only.",
      "Open the matching PNG for front colors. Measurements are width × depth × height.",
      guidance,
      "Confirm the printer, material and costs with the operator. Test one piece before printing the set.",
      "",
    ];
    for (let [i, p] of l.parts.entries()) {
      const id = String(i + 1).padStart(2, "0") + "-" + p.k;
      const { png, size } = v.front(p);
      const warning = fitWarning(p, size);
      if (warning) throw Error(label(p) + ": " + warning);
      files[id + ".stl"] = await stl(p, doc.mm / 56);
      files[id + "-Front.png"] = bytes(png);
      notes.push(
        id + " • " + label(p) + " • " + dimensions(size),
        "Colors: " +
          (p.k === "mesh" ? p.c : [...new Set(shapes(p.k, p.c, p.solids).map((o) => o.color))].join(" ")),
        ...(p.source ? ["Source (scaled for print): " + attribution(p.source)] : []),
        "",
      );
    }
    files["READ-ME.txt"] = strToU8(notes.join("\r\n"));
    const path = await save(zipSync(files, { level: 5 }), "zip", op);
    dialog(
      "Print package ready",
      "Attach the ZIP to your email. It includes the front views, scene, color codes, dimensions and STL files. No original photos or chat." +
        (path ? " Saved to " + path : " Check your downloads."),
    );
    if (native)
      button("content", "Open RailForge folder", () => call("folder"));
    button("content", "Copy email text", async () => {
      await navigator.clipboard.writeText(
        "Hi! Could you check whether you can print these " +
          l.parts.length +
          " scenery pieces? The ZIP includes millimeter STLs and color references. Please let me know the material, cost and any changes needed before printing. Thanks!",
      );
      modal.close();
      toast("Copied. Attach the ZIP before sending.");
    });
  } finally {
    v.draw(l, selected);
  }
}
action($("export"), () => {
  if (!layout().parts.length) return toast("Add at least one part.");
  choices(
    "Export " + layout().parts.length + " scenery parts",
    "Check the engine length (" +
      doc.mm +
      " mm) before sharing. The ZIP includes STL files and full-color previews. Train, track and base are reference only. " +
      guidance,
    pack,
  );
});
refresh();


const openModelStudio=setupModelStudio({
  native,call,save,
  profile:()=>doc.profile,
  setProfile:()=>$("layoutProfile").click(),
  login:toggleChatGPT,
  isConnected:()=>connected,
  addPart:async p=>{
    const scene=layout();
    if(scene.parts.length>=18) throw Error("Remove a part first; this layout supports 18 parts.");
    const factor=56/doc.mm;
    const verts=p.mesh.verts.map(n=>n*factor);
    let radius=0; for(let i=1;i<verts.length;i+=3) radius=Math.max(radius,Math.abs(verts[i]));
    const depth=2*radius;
    const y=Math.max(12,-1+(doc.profile?.clearance ?? 0)*factor+depth/2);
    if(y+depth/2>38 || verts.some(n=>Math.abs(n)>120)) throw Error("This model doesn't fit in the layout workspace at this scale.");
    const candidate={...p,y,mesh:{...p.mesh,verts}};
    valid([{name:scene.name,parts:[candidate]}],1,true);
    if(strToU8(JSON.stringify(doc)).length+strToU8(JSON.stringify(candidate)).length>17500000) throw Error("This project is too large for another GLB.");
    change(()=>{selected=scene.parts.push(candidate)-1;});
    toast("Model added to the layout.");
  },
});
function showWorkspace(studio){
  $("layoutWorkspace").hidden=studio;
  $("studioWorkspace").hidden=!studio;
  document.body.classList.toggle("in-studio",studio);
  $("showStudio").setAttribute("aria-pressed",String(studio));
  $("showLayout").setAttribute("aria-pressed",String(!studio));
  if(studio) openModelStudio();
}
$("showLayout").onclick=()=>showWorkspace(false);
$("showStudio").onclick=()=>showWorkspace(true);

// Files dropped outside the Studio viewport must not navigate the desktop webview.
for(const name of ["dragover","drop"]) window.addEventListener(name,e=>{
  if(Array.from(e.dataTransfer?.types??[]).includes("Files")) e.preventDefault();
});
