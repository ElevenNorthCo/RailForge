import fs from "node:fs";
import { build } from "esbuild";
const read = (p) => fs.readFileSync(p, "utf8");
fs.mkdirSync("dist", { recursive: true });
const iconUrl = "data:image/svg+xml;base64," + fs.readFileSync("art/railforge-icon.svg").toString("base64");
const splashSrc = "art/railforge-splash.webp";
const splash = fs.readFileSync(splashSrc);
const html = read("app/page.html")
  .replace("__RAILFORGE_ICON__", () => iconUrl)
  .replace("__RAILFORGE_SPLASH__", () => "railforge-splash.webp");
fs.writeFileSync("dist/index.html", html);
fs.copyFileSync("app/style.css", "dist/style.css");
fs.writeFileSync("dist/railforge-splash.webp", splash);
await build({
  entryPoints: ["app/boot.js"],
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
    .replace('src="railforge-splash.webp"', () => 'src="data:image/webp;base64,' + splash.toString("base64") + '"')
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
