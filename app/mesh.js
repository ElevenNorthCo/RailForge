import init from "manifold-3d";
import wasmBinary from "../node_modules/manifold-3d/manifold.wasm";
import { shapes } from "./parts";
let M, Mesh;
export async function stl(p, mm) {
  if (!M) {
    const mod = await init({ wasmBinary });
    mod.setup();
    M = mod.Manifold;
    Mesh = mod.Mesh;
  }
  const allocated = [],
    keep = (o) => (allocated.push(o), o);
  try {
    const pieces = shapes(p.k, p.c, p.solids).map(
      ({ x, y, z, w, d, h, t, r }) => {
        let part = keep(
          t == null
            ? M.cube([w, d, h], true)
            : M.cylinder(h, w / 2, t / 2, 32, true),
        );
        if (r) part = keep(part.rotate([r, 0, 0]));
        return keep(part.translate([x, y, z]));
      },
    );
    let solid;
    if (p.k === "mesh") {
      const mesh = new Mesh({
        numProp: 3, vertProperties: Float32Array.from(p.mesh.verts),
        triVerts: Uint32Array.from(p.mesh.tri),
      });
      try { solid = keep(new M(mesh.merge())); }
      catch { throw Error("This GLB isn't a closed mesh. Repair it or use it as inspiration for a simple design."); }
    } else solid = keep(M.union(pieces));
    if (solid.isEmpty() || solid.status() !== "NoError" || solid.volume() <= 0)
      throw Error("Invalid geometry in " + p.k);
    const shells = solid.decompose();
    shells.forEach(keep);
    if (shells.length !== 1)
      throw Error(
        p.k + " has separate pieces. Revise them to overlap before exporting.",
      );
    const { vertProperties: v, triVerts: f } = solid.getMesh();
    const bytes = new Uint8Array(84 + (50 * f.length) / 3),
      dv = new DataView(bytes.buffer);
    dv.setUint32(80, f.length / 3, true);
    let bottom = Infinity;
    for (let j = 2; j < v.length; j += 3) bottom = Math.min(bottom, v[j]);
    let off = 84;
    for (let i = 0; i < f.length; i += 3) {
      const pts = Array.from(f.subarray(i, i + 3), (id) =>
        [0, 1, 2].map(
          (j) => (v[3 * id + j] - (j === 2 ? bottom : 0)) * mm * p.s,
        ),
      );
      const [a, b, c] = pts,
        u = b.map((n, j) => n - a[j]),
        w = c.map((n, j) => n - a[j]);
      const n = [
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ],
        len = Math.hypot(...n);
      for (const x of [...n.map((x) => x / (len || 1)), ...pts.flat()]) {
        dv.setFloat32(off, x, true);
        off += 4;
      }
      off += 2;
    }
    return bytes;
  } finally {
    allocated.reverse().forEach((a) => a.delete());
  }
}
