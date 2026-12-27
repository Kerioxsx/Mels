# Backlog

## M0: Baseline (on your PC, no code)
Exit: unmodded game runs, settings and screenshots recorded, rollback tried once.

1. Install Ceus 0.29.1 through Dittobyte Launcher, set up with your own files, play 15 minutes.
2. Find the data folder and back it up (PowerShell; adjust the path the first command prints):

       Get-ChildItem $env:LOCALAPPDATA -Recurse -Filter ceus.ini -ErrorAction SilentlyContinue | Select-Object FullName
       $data = "<folder that holds ceus.ini>"
       Copy-Item $data "$HOME\hisui-baseline\data-backup" -Recurse

3. With the game closed, set in `ceus.ini` (the launcher or F1 menu may also change these):

       screen_filter = off
       draw_distance = standard
       ambient_occlusion = 0
       indirect_light = 0
       water_reflections = 0
       shadow_resolution = 1
       shadow_sharpness = 1
       resolution = 2x
       dynamic_res = off
       temporal_aa = game
       antialias = off
       sharpening = off
       aniso16 = 0
       tex_hd = 0
       hdr = 0

4. In Obsidian Fieldlands pick 4 fixed spots (ground close-up, grass and trees, water, long view).
   Press F10 at each. Note time of day and weather.
5. Record Ceus version, GPU driver, display, and frame times (in-game overlay or PresentMon; other overlays
   can cause hitches, so note which tool was running).

## M1: Prove the two unknowns that decide the design
1. **E1 texture replacement.** Set `tex_dump = 1`, walk the four spots, quit, set it to `0`. Tint one clearly
   visible ground PNG bright magenta, save it under the **same file name** in `textures\hd\`, set `tex_hd = 1`.
   Pass: magenta appears in-game and the log shows `[tex] HD <hash>`. Then delete it and confirm it is gone.
2. **E2 lighting hooks.** Set `ambient_occlusion = 3`, then indirect light and water reflections one at a
   time. Compare screenshots and search `logs\Ceus.log` for `[gtao]`.
3. **E3 settings.** One at a time: `screen_filter`, `draw_distance`, `shadow_resolution = 4`, `aniso16 = 1`.
   Record what changes and any defect.
4. **E4 file layout.** List `romfs` top-level folders and file extensions (names only).

Send back: the log, the answers to E1 to E4, and the dump's file count and total size.

## M2: Tooling (can start in this repository before M1, tested with synthetic images)
1. Manifest format and loader, with tests (paths, hashes, duplicates, invalid input).
2. Dump inventory and contact sheets.
3. Build, validate, install, uninstall commands, with tests for dimensions and alpha.
4. Screenshot side-by-side and difference tool.

## M3: Fieldlands vertical slice (needs E1 to pass)
1. 5 to 10 terrain and vegetation textures.
2. A "Cinematic" settings preset built only from options that passed E2 and E3.
3. Before/after screenshots, frame times, changed-asset list, known issues, rollback instructions.

## Later
DDS encoding · other presets (only with verified options) · sky, fog and grading research ·
other regions in the order in the brief.
