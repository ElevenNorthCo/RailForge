import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { LoadingManager, Vector3 } from "three";
export const maxTriangles = 12000;

export async function readGlb(file, { preview = false } = {}) {
  if (!/\.glb$/i.test(file.name) || file.size > 12000000 || file.size < 20)
    throw Error("Choose a self-contained GLB smaller than 12 MB.");
  const buffer = await file.arrayBuffer(),
    dv = new DataView(buffer);
  if (
    dv.getUint32(0, true) !== 0x46546c67 ||
    dv.getUint32(4, true) !== 2 ||
    dv.getUint32(8, true) !== buffer.byteLength ||
    dv.getUint32(16, true) !== 0x4e4f534a
  )
    throw Error("This isn't a valid GLB 2.0 model.");
  const jsonLength = dv.getUint32(12, true);
  if (jsonLength > Math.min(buffer.byteLength - 20, 2000000))
    throw Error("This GLB has too much metadata.");
  const meta = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)),
  );
  if (
    [...(meta.buffers ?? []), ...(meta.images ?? [])].some(
      (a) => a.uri !== undefined,
    )
  )
    throw Error("The GLB must include all its assets.");
  if (
    (meta.extensionsRequired ?? []).length ||
    (meta.nodes ?? []).some((n) => n.extensions)
  )
    throw Error(
      "Compressed or extended GLB files aren't supported in this pilot.",
    );
  const nodes = meta.nodes ?? [];
  if (
    nodes.length > 300 ||
    (meta.meshes ?? []).length > 100 ||
    (meta.accessors ?? []).some(
      (a) =>
        !Number.isInteger(a.count) || a.count < 1 || a.count > maxTriangles * 3,
    )
  )
    throw Error("This model is too complex for the GLB pilot.");
  const seen = new Set(),
    visiting = new Set();
  function checkNode(i) {
    if (!Number.isInteger(i) || !nodes[i] || visiting.has(i) || seen.has(i))
      throw Error("Invalid GLB scene hierarchy.");
    visiting.add(i);
    for (const c of nodes[i].children ?? []) checkNode(c);
    visiting.delete(i);
    seen.add(i);
  }
  const scene = meta.scenes?.[meta.scene ?? 0];
  if (!scene?.nodes?.length) throw Error("This model has no supported scene.");
  for (const i of scene.nodes) checkNode(i);
  meta.scenes = [scene];
  meta.scene = 0;
  const binOffset = 20 + jsonLength;
  // STL uses geometry only; no textures, materials or animation are loaded.
  delete meta.images;
  delete meta.textures;
  delete meta.materials;
  delete meta.animations;
  for (const mesh of meta.meshes ?? [])
    for (const primitive of mesh.primitives ?? []) {
      delete primitive.material;
      if (
        (primitive.mode ?? 4) !== 4 ||
        primitive.targets ||
        primitive.extensions
      )
        throw Error("Only ordinary static triangle meshes are supported.");
    }
  const json = new TextEncoder().encode(JSON.stringify(meta)),
    padded = Math.ceil(json.length / 4) * 4;
  const stripped = new ArrayBuffer(20 + padded + buffer.byteLength - binOffset),
    head = new DataView(stripped);
  for (const [offset, n] of [
    [0, 0x46546c67],
    [4, 2],
    [8, stripped.byteLength],
    [12, padded],
    [16, 0x4e4f534a],
  ])
    head.setUint32(offset, n, true);
  const bytes = new Uint8Array(stripped);
  bytes.fill(32, 20, 20 + padded);
  bytes.set(json, 20);
  bytes.set(new Uint8Array(buffer, binOffset), 20 + padded);
  const manager = new LoadingManager();
  manager.setURLModifier(() => {
    throw Error("External GLB resources aren't loaded.");
  });
  const gltf = await new GLTFLoader(manager).parseAsync(stripped, "");
  const verts = [],
    tri = [],
    v = new Vector3(),
    lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((m) => {
    if (!m.isMesh) return;
    if (m.isSkinnedMesh || m.isInstancedMesh || m.morphTargetInfluences?.length)
      throw Error("Use an unanimated GLB with static geometry.");
    const pos = m.geometry.getAttribute("position"),
      idx = m.geometry.index;
    if (!pos || pos.itemSize !== 3)
      throw Error("Model contains invalid positions.");
    const n = idx?.count ?? pos.count,
      base = verts.length / 3;
    if (
      n % 3 ||
      tri.length + n > maxTriangles * 3 ||
      base + pos.count > maxTriangles * 3
    )
      throw Error("This GLB exceeds 12,000 triangles or 36,000 vertices.");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      [v.x, -v.z, v.y].forEach((a, k) => {
        if (!Number.isFinite(a) || Math.abs(a) > 1000000)
          throw Error("Invalid model coordinates.");
        lo[k] = Math.min(lo[k], a);
        hi[k] = Math.max(hi[k], a);
        verts.push(a);
      });
    }
    const flip = m.matrixWorld.determinant() < 0;
    const ix = (i) => {
      const x = idx ? idx.getX(i) : i;
      if (!Number.isInteger(x) || x < 0 || x >= pos.count)
        throw Error("Invalid model indices.");
      return base + x;
    };
    for (let i = 0; i < n; i += 3)
      tri.push(ix(i), ix(i + (flip ? 2 : 1)), ix(i + (flip ? 1 : 2)));
  });
  const size = hi.map((a, i) => a - lo[i]);
  if (!tri.length || (preview ? !(Math.max(...size) > 0) : size.some((a) => !(a > 0))))
    throw Error("The GLB doesn't contain a 3D solid.");
  const center = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]];
  const units = preview ? Math.max(...size) : size[2];
  return {
    verts: verts.map((a, i) => (a - center[i % 3]) / units),
    tri,
    ratio: size.map((a) => a / units),
  };
}
