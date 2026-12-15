# RailForge

<img src="art/railforge-icon.svg" alt="" width="96" />

**Design scenery for your model railroad and take it to your 3D printer.** An [Eleven North](https://www.elevennorth.co/) side project originally built for a friend who wanted to design trackside scenery without starting from scratch in a 3D editor.

Start with a sample, set the scale of your layout, then move, resize, or add pieces in the 3D view. Save an editable project or export a ZIP of STL parts, dimensions, and preview images for your slicer. Manual editing and sample exports don't require an account.

## Install or update RailForge

**Windows x64:** On the [RailForge Releases page](https://github.com/ElevenNorthCo/RailForge/releases), open the newest release that lists a Windows `-setup.exe` under **Assets**. Download that installer (not “Source code”) and open it. You don't need Git, Terminal, or a GitHub account to download a public release. If there is no Windows installer listed, the public Windows download isn't ready.

To update, save any open projects, quit RailForge, then download and run the newer installer. Current preview builds are unsigned; check that the download is from the official release above and keep Windows security checks enabled.

**Intel Mac:** Use an Intel `.dmg` if listed under the release's Assets, or [build from source](#build-from-source). There is no Windows ARM or dedicated Apple Silicon installer in the current workflow.

### Get notified when an update is ready

1. Sign in to GitHub and open the [RailForge repository](https://github.com/ElevenNorthCo/RailForge).
2. Select **Watch → Custom → Releases → Apply**. Leave the other categories unchecked if you only want update notices.
3. For email alerts, enable email for watched activity in [GitHub notification settings](https://github.com/settings/notifications).

You'll get updates when a release is published, not on every code change. RailForge doesn't install updates by itself.

### Release checklist for maintainers

- Bump the app version for each new installer. Include a short plain-language changelog that says what's fixed and list any known limitations.
- Wait for a successful Windows build from the exact release commit. Verify the installer and include a SHA-256 checksum and applicable third-party notices before publishing.
- Attach the Windows `-setup.exe` directly to the GitHub Release, then verify the download while signed out. GitHub Actions artifacts are for development testing, not the public install link.

## Set up ChatGPT and Sketchfab

Choose **Help** in RailForge's top bar for either walkthrough:

- **ChatGPT Project:** Create a project from the ChatGPT sidebar. In that project, open the three-dot menu → **Project settings**. Use **Copy project instructions** in RailForge, paste them into **Project instructions**, and save. Start a new chat in the project for each piece. See [OpenAI's Projects guide](https://help.openai.com/en/articles/10169521-projects-in-chatgpt).
- **Sketchfab API token:** Sign in at [Sketchfab's Password settings](https://sketchfab.com/settings/password), find **API token**, and copy it to the masked field in **Model library**. Search works without a token. Download a licensed GLB on Sketchfab and return to RailForge to import it. The token is not saved, does not log you into Sketchfab downloads, and should never be pasted into ChatGPT or shared.

## Build your first piece

1. Open RailForge and choose a layout. Measure your model engine and enter its actual length in millimeters as a scale reference. The engine, track and base are fixed guides and are excluded from exports.
2. Design manually, or sign in using the desktop app's browser flow if eligible. Describe what you want and optionally add up to four JPEG, PNG, or WebP reference photos. Generate three ideas, then select an option to revise. The app creates approximations from templates and shapes; it does not scan the engine.
3. Move or resize the parts in the editor. X and Y use design units (56 units per engine length); check clearance against the actual layout. Save an editable `.railforge` project before quitting.
4. Choose **Export parts**. The ZIP contains individual STLs, a front-view image per model, an overview, dimensions and a color list. Share that export ZIP manually with the person printing it. The **Print** action opens an STL in the default application; associate it with your slicer first.

The app checks for a single connected solid, not printability. The person printing should review supports, tolerances, wall thickness, overhangs, clearance and bed fit in their slicer. Do a small test print first.

### Use a concept image from ChatGPT

1. In RailForge, choose **Get ChatGPT prompts**. Copy **One-design prompt** into a chat, or copy **Project instructions** into a [ChatGPT Project](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) for repeated designs. Paste your measurements and attach a layout photo if you have one. In ChatGPT, save your favorite concept image as a PNG, JPG, or WebP. An original layout photo works too.
2. In RailForge desktop, choose **Add photos or concept images**, select the file, and confirm that a thumbnail appears. Measure your engine end to end and enter the length in millimeters. Include the available width, height and track clearance in your prompt when they matter; artwork is not a measurement.
3. Choose **Continue with ChatGPT**, finish sign-in in your browser, then return to RailForge. Enter a description and click **3 new ideas**. Pick a 3D option and edit it. If the request fails, keep your reference and reconnect or retry; the sample editor also works without sign-in.
4. Use **Save** for the private, editable project. Use **Export parts** for the shareable print ZIP. Extract the ZIP, open one STL in your slicer using millimeters, and compare its dimensions and clearance with the layout before a test print. The ZIP includes rendered previews, not the original reference or chat.

### Photos and sign-in

Editable project files include photos and chat, so keep them private. An AI request sends reduced reference photos, editor state, the prompt and recent conversation to OpenAI. AI usage limits apply. Sessions are held in memory; reconnect when expired. Only registration identifiers persist in app-local `registration.json`. Disconnect clears local access; manage grants in ChatGPT.

## Build from source

Use Node.js 24, Rust stable and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/).

- Install dependencies: `npm ci`
- Build the desktop app: `npm run desktop`
- Build the offline manual editor: `npm run build`, then open `RailForge.html` in a WebGL2 browser.
- Test the built editor: set `CHROME` to a local Chromium executable and run `npm test`.

The desktop build generates platform icons from `art/railforge-icon.svg` before packaging. Test sign-in and printing on real hardware before distributing more widely.

To check the image-to-STL flow with a simulated desktop bridge and AI response, run `npm run build`, set `CHROME` to an installed Chromium, and run `node workflow-qa.mjs`. This does not test real Windows sign-in or a physical print.

## Sketchfab and saved layout limits

Use **Layout profile** to save a model scale, maximum part size and optional clearance from the track guide. Save the project file to keep those settings. Scale converts a prototype height to miniature millimeters; the measured model engine still sets the 3D guide scale.

In the desktop app, open **Model library**, search (optional personal Sketchfab Data API token), then **Preview / download** to use Sketchfab in your browser. The token is only sent to Sketchfab Data API and is not stored or added to the export. Download requires your own Sketchfab sign-in; this build does not silently download using your key. Choose **Import downloaded GLB**, confirm permission, and enter the height. The local import supports static self-contained GLB 2.0 with up to 12,000 triangles and validates a connected closed mesh. Material textures are not part of the STL. The ZIP includes source and license notes for Sketchfab selections; verify the actual terms on its source page. A model that fails mesh validation can be used via **Use as design inspiration**, which starts a prompt for an original simpler scene, not an automatic mesh repair. Confirm the footprint, clearances, supports and wall thickness in your slicer before printing.

## License

RailForge's own source is [MIT licensed](LICENSE). Third-party dependencies and downloaded models retain their own licenses. RailForge is an independent project and is not affiliated with Sketchfab or OpenAI.
