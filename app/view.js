import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { shapes } from "./parts";
export function view(el, pick) {
  const r = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  el.append(r.domElement);
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-90, 90, 55, -55, 0.1, 1500);
  const controls = new OrbitControls(cam, r.domElement);
  controls.minZoom = 0.3;
  controls.maxZoom = 12;
  controls.maxPolarAngle = Math.PI * 0.499;
  const lamp = new T.DirectionalLight(0xfff3e3, 2.35);
  lamp.position.set(-60, 110, 55);
  lamp.castShadow = true;
  Object.assign(lamp.shadow.camera, {
    left: -105,
    right: 105,
    top: 95,
    bottom: -95,
    near: 1,
    far: 360,
  });
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.normalBias = 0.15;
  scene.add(lamp, new T.HemisphereLight(0xfff8ec, 0xc3dbeb, 1.85));
  const root = new T.Group();
  root.rotation.x = -Math.PI / 2;
  scene.add(root);
  const materials = new Map(),
    geos = new Map();
  function box(parent, o) {
    let { x, y, z, w, d, h, color, t, r = 0 } = o;
    const key = t == null ? "cube" : t + "/" + w;
    if (!geos.has(key))
      geos.set(
        key,
        t == null
          ? new T.BoxGeometry()
          : new T.CylinderGeometry(t / w / 2, 0.5, 1, 32).rotateX(Math.PI / 2),
      );
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({ color, roughness: 0.85 }),
      );
    const m = new T.Mesh(geos.get(key), materials.get(color));
    m.position.set(x, y, z);
    m.scale.set(w, t == null ? d : w, h);
    m.rotation.x = (r * Math.PI) / 180;
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
  }
  function make(k, x, y, s, c, solids, index, mesh) {
    const group = new T.Group();
    group.position.set(x, y, 0);
    group.scale.setScalar(s);
    group.userData.index = index;
    if (k === "mesh" && mesh) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(mesh.verts, 3));
      geo.setIndex(mesh.tri);
      geo.computeVertexNormals();
      if (!materials.has(c)) materials.set(c, new T.MeshStandardMaterial({ color:c, roughness:0.85 }));
      const child = new T.Mesh(geo, materials.get(c));
      child.castShadow = child.receiveShadow = true;
      group.add(child);
      group.userData.dispose = () => geo.dispose();
    } else shapes(k, c, solids).forEach((o) => box(group, o));
    root.add(group);
    return group;
  }
  const base = new T.Group();
  box(base, { x: 0, y: 0, z: -3, w: 130, d: 76, h: 5, color: "#946340" });
  box(base, { x: 0, y: 0, z: -0.65, w: 130, d: 76, h: 1.3, color: "#a5ae77" });
  box(base, {
    x: 0,
    y: -12,
    z: 0.12,
    w: 130,
    d: 23,
    h: 0.36,
    color: "#958d7b",
  });
  for (let x = -60; x <= 60; x += 10)
    box(base, { x, y: -38, z: -3, w: 0.45, d: 0.3, h: 2, color: "#edc28c" });
  root.add(base);
  make("track", 0, 0, 1);
  const train = make("train", 0, -12, 1);
  train.position.z = 2.4;
  let objects = [],
    outline;
  function draw(layout, idx) {
    for (const o of objects) { root.remove(o); o.userData.dispose?.(); }
    if (outline) {
      scene.remove(outline);
      outline.dispose();
      outline = null;
    }
    objects = layout.parts.map(({ k, x, y, s, c, solids, mesh }, i) =>
      make(k, x, y, s, c, solids, i, mesh),
    );
    if (objects[idx]) {
      outline = new T.BoxHelper(objects[idx], 0xe98724);
      scene.add(outline);
    }
    render();
  }
  function render() {
    r.render(scene, cam);
  }
  function home() {
    controls.target.set(0, 10, 0);
    cam.position.set(80, 106, 177);
    cam.zoom = 1;
    cam.updateProjectionMatrix();
    controls.update();
    render();
  }
  function size() {
    let w = el.clientWidth,
      h = el.clientHeight;
    if (!w || !h) return;
    const dy = Math.max(52, (91 * h) / w);
    Object.assign(cam, {
      left: (-dy * w) / h,
      right: (dy * w) / h,
      top: dy,
      bottom: -dy,
    });
    cam.updateProjectionMatrix();
    r.setSize(w, h);
    render();
  }
  function shot(width = 900) {
    let c = document.createElement("canvas");
    c.width = width;
    c.height = (width * r.domElement.height) / r.domElement.width;
    c.getContext("2d").drawImage(r.domElement, 0, 0, width, c.height);
    return c.toDataURL();
  }
  controls.addEventListener("change", render);
  new ResizeObserver(size).observe(el);
  size();
  home();
  let start;
  r.domElement.onpointerdown = (e) => (start = [e.clientX, e.clientY]);
  r.domElement.onclick = (e) => {
    if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5)
      return;
    let ray = new T.Raycaster();
    ray.setFromCamera(
      {
        x: (e.offsetX / el.clientWidth) * 2 - 1,
        y: 1 - (e.offsetY / el.clientHeight) * 2,
      },
      cam,
    );
    pick(
      ray.intersectObjects(objects, true)[0]?.object.parent.userData.index ??
        -1,
    );
  };
  function loop() {
    if (controls.autoRotate) controls.update();
    requestAnimationFrame(loop);
  }
  loop();
  function snapshot(fn) {
    const saved = cam.clone(),
      target = controls.target.clone(),
      bg = scene.background;
    scene.background = new T.Color("#f2f4ef");
    try {
      return fn();
    } finally {
      scene.background = bg;
      cam.copy(saved);
      controls.target.copy(target);
      render();
    }
  }
  function overview(l) {
    return snapshot(() => {
      home();
      draw(l, -1);
      return shot(1400);
    });
  }
  function front(p) {
    return snapshot(() => {
      const group = make(p.k, 0, 0, p.s, p.c, p.solids, undefined, p.mesh);
      const old = root.children.map((obj) => obj.visible);
      root.children.forEach((obj) => (obj.visible = obj === group));
      const bounds = new T.Box3().setFromObject(group),
        size = bounds.getSize(new T.Vector3()),
        mid = bounds.getCenter(new T.Vector3());
      cam.position.copy(mid).add(new T.Vector3(0, 0, 220));
      cam.lookAt(mid);
      cam.zoom =
        0.78 * Math.min((2 * cam.right) / size.x, (2 * cam.top) / size.y);
      cam.updateProjectionMatrix();
      render();
      let png = shot(1100);
      root.children.forEach((obj, i) => (obj.visible = old[i]));
      root.remove(group);
      group.userData.dispose?.();
      return { png, size: [size.x, size.z, size.y] };
    });
  }
  return {
    front,
    overview,
    draw,
    home,
    shot,
    spin() {
      return (controls.autoRotate = !controls.autoRotate);
    },
    guide() {
      train.visible = !train.visible;
      render();
      return train.visible;
    },
    thumb(l) {
      const old = cam.clone(),
        target = controls.target.clone();
      home();
      draw(l, -1);
      let url = shot(360);
      cam.copy(old);
      controls.target.copy(target);
      return url;
    },
  };
}
