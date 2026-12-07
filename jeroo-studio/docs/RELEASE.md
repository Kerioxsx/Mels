# Building, installing and releasing

## What the installer contains

- `Jeroo Studio.exe`: the Tauri app (Rust core, the UI in WebView2).
- `jeroo-engine.exe`: the Python engine (PDF text, OCR, picture reading,
  the reference simulator, the optional model assist), frozen with
  PyInstaller and installed next to the app. The app finds it there
  (`jeroo_io::engine::resolve_engine`); `JEROO_ENGINE_CMD` overrides it.

Two installers are built: NSIS (`Jeroo Studio_0.1.0_x64-setup.exe`,
installs for the current user, no admin rights) and MSI
(`Jeroo Studio_0.1.0_x64_en-US.msi`, for managed machines). WebView2 is
part of Windows 10 (since 2021) and 11; the NSIS installer downloads it on
older systems.

The frozen engine is large (about 150 to 230 MB unpacked: PyMuPDF, OpenCV,
ONNX Runtime for OCR). It was built and checked on Linux (ping, PDF rules,
page rendering, assist preview, simulator); the Windows build runs in CI,
which pings it before packaging.

## Build on Windows

Needs Rust stable (MSVC), Node 20+, Python 3.12+.

```powershell
cd jeroo-studio
./tools/build_engine.ps1                      # engine -> src-tauri/binaries/
npm ci --prefix ui
npx @tauri-apps/cli@2.13.0 build --config src-tauri/tauri.release.conf.json
# installers: target/release/bundle/nsis/*.exe and target/release/bundle/msi/*.msi
```

`tauri.release.conf.json` adds the engine as a sidecar. It is kept out of
`tauri.conf.json` so `cargo build` and `cargo test` work without a frozen
engine (development uses `python -m jeroo_engine` from `engine/`).

CI builds both installers on every push (job "installer (windows,
unsigned)") and uploads them as the `jeroo-studio-windows-unsigned`
artifact.

## The build is unsigned

No code-signing certificate is used. Consequences, and what to tell users:

- **SmartScreen** shows "Windows protected your PC" the first time.
  Click **More info**, then **Run anyway**. This is expected for an
  unsigned app and appears until the file builds up reputation.
- Some antivirus products flag PyInstaller one-file programs
  (`jeroo-engine.exe`) as suspicious, because they unpack themselves to a
  temporary folder. If the engine is quarantined, the app still edits and
  runs code with the Rust simulator but cannot read PDFs; restore the file
  or add an exception.
- To check a download, compare its SHA-256 (`Get-FileHash <file>`) with the
  hash published next to the release.

### Signing, when a certificate is available

Tauri signs the app, the sidecar and both installers when
`bundle.windows.certificateThumbprint` (a certificate in the Windows
store) or a `signCommand` (for example Azure Trusted Signing) is set in
`tauri.release.conf.json`:

```json
{"bundle": {"windows": {"certificateThumbprint": "<SHA1 thumbprint>",
                        "digestAlgorithm": "sha256",
                        "timestampUrl": "http://timestamp.digicert.com"}}}
```

Keep the certificate out of the repository: import it in the CI job from
a secret.

## Install, update, uninstall

- **Install:** run the setup `.exe` (or the `.msi`). Start Jeroo Studio from
  the Start menu.
- **Update:** run the newer installer; it replaces the old version and keeps
  settings.
- **Uninstall:** Settings → Apps → Jeroo Studio → Uninstall.
- **What stays on the machine:** `%APPDATA%\JerooStudio\settings.json`
  (motion and model-assist settings, no secrets) and, if you saved one, the
  API key in Windows Credential Manager (entry "Jeroo Studio"). Remove the
  key in Settings before uninstalling, or delete it in Credential Manager.
  Projects are wherever you saved them.

## Release checklist

1. All CI jobs green: core + engine (linux), desktop app (windows),
   installer, coverage.
2. `python tools/diff_sims.py --cases 10000`: 0 mismatches.
3. The UI suites, including `ui_a11y.cjs` (no axe violations) and
   `ui_perf.cjs`.
4. Bump `version` in `Cargo.toml` (workspace), `src-tauri/tauri.conf.json`
   and `ui/package.json`.
5. Download the installer artifact, install it on a clean Windows machine,
   open the course zip, Analyze, Export; check the exported zip.
6. Publish the installers with their SHA-256 hashes and the coverage
   report (`docs/COVERAGE.md`).
