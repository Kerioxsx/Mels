# Native 4K

Ceus is already a native Windows port that translates the game on your PC, so no new port is needed.
"4K" here means the 3D scene is **rendered** at 3840×2160, not scaled up to it.

## What the source says (not yet tested in-game)
- `resolution = 2x` allocates the game's 16:9 render targets at twice 1920×1080 (`output_scale.c`,
  `textures.c` `tex_scalable`).
- Ceus patches Arceus's own dynamic-resolution budget (`ceus_patches.py`), so the game may still be able to
  lower its main pass. `dynamic_res = off` is documented for Z-A only. This is why `check` reads real frame
  dumps and not just the setting.
- Textures, models and video stay at their original resolution. Passes the game draws at fractions of
  1080p stay fractions.
- Gameplay stays at 30 FPS.
- Upstream notes that only 1x–4x are exact; avoid other scales.

## Steps (PowerShell, from `project-hisui`, Python 3.11+)
Run the game once first, then close it and the launcher.

    $data = "<folder that holds ceus.ini>"
    python tools\settings\hisui_4k.py apply $data
    # play in Obsidian Fieldlands, press F9 once, quit
    python tools\settings\hisui_4k.py check $data
    python tools\settings\hisui_4k.py restore $data     # to undo

Your Windows display must be set to 3840×2160. If `check` says NOT confirmed, send me its output and
`logs\Ceus.log`. The F9 images contain game art: keep them on your PC.
