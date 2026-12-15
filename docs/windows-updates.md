# Windows update release checklist

RailForge's Windows x64 updater checks a versioned GitHub Release, not Git commits. Normal builds have no updater key and do not contact the release feed. A configured build checks for a newer release on launch and on focus (no more than once every 15 minutes). It only installs after the user confirms, and Tauri verifies the official payload before executing it. The user's (.railforge) projects aren't part of the installer.

## Set up signing once
- Generate a **new RailForge-specific Tauri updater key**, not the ApexNorth key. Keep an offline backup of the private key and password with the owner. Never put either in Git, user-facing instructions, logs, or release assets.
- In repo settings, set Actions variable `RAILFORGE_UPDATE_PUBLIC_KEY` to the public key; store its private counterpart as the secret `RAILFORGE_UPDATE_PRIVATE_KEY` and its passphrase as `RAILFORGE_UPDATE_PRIVATE_KEY_PASSWORD`. This signing verifies in-app updates; it is not a Windows Authenticode signature.
- Bump the application version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and the Node package metadata/lockfiles. Preserve the application identifier and NSIS upgrade path.

## Package and verify
1. Run **Desktop builds** for the reviewed commit with **sign_windows** checked. Do not promote a no-key CI build to the official installer.
2. Extract the Windows artifact. Review the applicable dependency notices before distribution. Create the update feed and checksum using `node scripts/windows-update-feed.mjs PATH-TO-SETUP.exe`. The installer and sidecar `.sig` must be from the same build.
3. Test an older installed version against a greater-version package on Windows x64 before giving the installer to users. Include a tampered payload test (signature rejection), an offline launch, a save/reopen after updating, and a verified in-app new version. A build success alone is not this test.
4. Attach the matching setup executable, generated `latest.json`, SHA-256 file and any required notices to the main release tagged `v<version>`. The updater checks the latest regular release; drafts and GitHub prereleases are not the production channel. Use a separate test feed and key for staged testing, never replace production's key or payload to perform a test. Check the public asset URL while signed out.

This workflow intentionally does not publish a release on push. It produces artifacts for the person approving the release.
