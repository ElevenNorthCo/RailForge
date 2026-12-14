import fs from "node:fs";
import { build } from "esbuild";
const read = (p) => fs.readFileSync(p, "utf8");
fs.mkdirSync("dist", { recursive: true });
const iconUrl = "data:image/svg+xml;base64," + fs.readFileSync("art/railforge-icon.svg").toString("base64");
const html = read("app/page.html").replace("__RAILFORGE_ICON__", () => iconUrl);
fs.writeFileSync("dist/index.html", html);
fs.copyFileSync("app/style.css", "dist/style.css");
await build({
  entryPoints: ["app/main.js"],
  outfile: "dist/studio.js",
  bundle: true,
  format: "iife",
  external: ["node:*"],
  minify: true,
  loader: { ".wasm": "binary" },
  target: "es2022",
  define: { "import.meta.url": "location.href" },
});
fs.writeFileSync(
  "RailForge.html",
  html
    .replace(
      '<link rel=stylesheet href="style.css">',
      "<style>" + read("app/style.css") + "</style>",
    )
    .replace(
      '<script src="studio.js"></script>',
      () =>
        "<script>" +
        read("dist/studio.js").replaceAll("</script", "<\\/script") +
        "</script>",
    ),
);
