import { invoke, isTauri } from "@tauri-apps/api/core";
import { zipSync, strToU8 } from "fflate";
import { view } from "./view";
import { options, kinds, palettes, shapes } from "./parts";
import { stl } from "./mesh";
const $ = (id) => document.getElementById(id),
  native = isTauri(),
  call = (op, data = null) => invoke("studio", { op, data });
const modal = document.querySelector("dialog");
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
    p.k === "custom" ? p.label : p.k[0].toUpperCase() + p.k.slice(1);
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
function valid(arr, n) {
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
        kinds.includes(p.k) &&
          num(p.x, -65, 65) &&
          num(p.y, -38, 38) &&
          num(p.s, 0.25, 3) &&
          hex(p.c),
      );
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
  modal.showModal();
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
action($("conceptHelper"), () => {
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
  select(0);
});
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
action($("login"), async () => {
  if (!native)
    return toast(
      "Use the desktop app for ChatGPT. You can try all manual controls here.",
    );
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
});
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
        current: layout(),
        selectedPart: selected,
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
    valid(x.scenes, 3);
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
  dialog(label(p), dimensions(size) + " (width × depth × height). " + guidance);
  let img = new Image();
  img.src = png;
  img.style.width = "100%";
  $("content").prepend(img);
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
      files[id + ".stl"] = await stl(p, doc.mm / 56);
      const { png, size } = v.front(p);
      files[id + "-Front.png"] = bytes(png);
      notes.push(
        id + " • " + label(p) + " • " + dimensions(size),
        "Colors: " +
          [...new Set(shapes(p.k, p.c, p.solids).map((o) => o.color))].join(
            " ",
          ),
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
