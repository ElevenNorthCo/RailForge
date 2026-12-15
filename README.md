# RailForge

<img src="art/railforge-icon.svg" alt="RailForge app icon" width="120" />

Design and 3D-print scenery for a model railroad. RailForge is a desktop test build for Windows x64 and Intel Macs. Start with a small piece of scenery before printing a full layout.

## Get the test build

**If Dom sent you a ZIP:** save it to Downloads, extract it, then open the RailForge setup file inside. You don't need GitHub access, Node.js, or Blender to use the Windows installer. The build is unsigned; only open it if you expected it and verified who sent it. Don't turn off Windows security to install it.

**If you have access to this private repo:** open [Desktop builds](https://github.com/ElevenNorthCo/RailForge/actions/workflows/desktop.yml), select a successful run, and download one of its artifacts:

| Computer | Artifact | Inside |
| --- | --- | --- |
| Windows x64 | `RailForge-Windows-x64` | Setup `.exe` |
| Intel Mac | `RailForge-Mac-Intel` | `.dmg` |

Extract the downloaded ZIP before opening the installer. These are GitHub Actions artifacts, not public releases; artifacts can expire. Apple Silicon and Windows ARM installers aren't provided by this workflow.

### Windows PowerShell download

If Dom gives you a direct HTTPS download link to the Windows ZIP, use this to download and extract it. This does not launch the installer or bypass any warnings. A private GitHub Actions web link still requires an authorized sign-in; use the browser or GitHub CLI for that case.

```powershell
$url = Read-Host 'Paste the direct HTTPS link to the Windows ZIP'
$zip = Join-Path $env:TEMP ('RailForge-' + [guid]::NewGuid() + '.zip')
$folder = Join-Path $env:TEMP ('RailForge-' + [guid]::NewGuid())
curl.exe --fail --location --proto '=https' --proto-redir '=https' --output $zip -- $url
if ($LASTEXITCODE -ne 0) { throw 'Download failed. Check that the link is current and directly downloads a ZIP.' }
Expand-Archive -LiteralPath $zip -DestinationPath $folder -ErrorAction Stop
Get-ChildItem -LiteralPath $folder -Filter '*.exe'
```

For this private repo, you can also use the [GitHub CLI](https://cli.github.com/manual/gh_run_download). Sign in with `gh auth login`, then download a build by run ID:

```powershell
$runId = Read-Host 'Enter the numeric run ID from the successful GitHub Actions run'
gh run download $runId --repo ElevenNorthCo/RailForge --name RailForge-Windows-x64 --dir .\RailForge-Windows
if ($LASTEXITCODE -ne 0) { throw 'Download failed. Verify your GitHub access and that the artifact has not expired.' }
Get-ChildItem -LiteralPath .\RailForge-Windows -Filter '*.exe'
```

Check the listed installer and open it manually when ready. If you don't have repo access, get a copy of the ZIP from Dom rather than asking for a GitHub token.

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
