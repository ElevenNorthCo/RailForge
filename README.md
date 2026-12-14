# RailForge

A Tauri 2 desktop prototype for model railroad scenery. Windows x64 and Intel macOS builds run in GitHub Actions. Unsigned test builds only.

## Try it

Open RailForge and choose a layout. Set the actual length of your miniature engine in millimeters. The train, track and plinth are fixed visual guides, excluded from exports. Click a part to adjust its position or scale. X and Y use design units, 56 units per engine length. Check track clearance and placement yourself. Save editable .railforge files before closing.

Desktop sign-in opens the system browser. Allow ChatGPT plan usage if eligible. Add up to four photos (JPEG, PNG or WebP), describe the scenery and choose 3 new ideas. Revise scene changes one option. AI uses photo references and builds approximations from templates and boxes or cylinders. It does not scan or duplicate the engine. Usage limits apply. Sessions are memory-only. Disconnect and reconnect when expired. One account per installation. Only registration identifiers persist in app-local registration.json. Disconnect clears local access. Manage grants in ChatGPT.

## Print handoff

Export parts creates a ZIP with an overview, one front PNG per model, a color list, dimensions and individual binary STLs. Attach it manually. Project files contain photos and chat, so keep those private. The app checks for a single connected solid. It does not test support, tolerances, overhangs, wall thickness, track clearance or bed fit. Review the slices for your exact printer, nozzle and material. Start with one small part. Use colors as painting references. Select a part and choose Print to open the STL in the default application. Associate STL with your preferred slicer first. The slicer handles printer setup and job submission.

## Development

Use Node 24, Rust stable and Tauri 2 platform prerequisites. Run npm ci and npm run desktop. For an offline manual editor run npm run build then open RailForge.html in a WebGL2 browser. Set CHROME to an installed Chromium executable and run npm test after building. Generated icons are created from icon.mjs. Local files and references stay on the device until an AI request sends reduced photos, editor state, prompt and recent conversation to OpenAI. Test sign-in and printing on real hardware before wider distribution.
