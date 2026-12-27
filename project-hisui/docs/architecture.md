# Architecture

Based on [the research report](research-report.md). Nothing described here is built yet.

## Approach: three layers, cheapest first

| Layer | Changes | Undo | Order |
|---|---|---|---|
| 1. Ceus settings presets | `ceus.ini` only | restore the backup | first |
| 2. HD texture overrides | loose files in `textures/hd/` | `tex_hd = 0` or delete the files | second |
| 3. RomFS data mods | `mods/Hisui*/romfs/` | `mods_off` or delete the folder | only when a data target is identified |

Renderer changes are out of scope until a measured visual goal cannot be met by layers 1 to 3. If that
happens, work goes in a separate branch of a Ceus fork, one effect at a time, each with a toggle.
Because upstream is paused, such a fork would be ours to maintain.

Layer 2 is preferred for textures: it replaces single images without repacking `.gfpak` archives, avoids
whole-file mod conflicts, and never touches game files.

## Texture pipeline (layer 2)

    play with tex_dump=1 ──> textures/dump/<hash>.png      (local only)
                                   │
                     inventory: size, alpha, kind guess, contact sheets
                                   │
                  you pick textures and record them in a manifest (TOML)
                                   │
              recipe (resize / colour / paint-over) ──> builds/<name>/<hash>.png|dds
                                   │
                     validate ──> install to textures/hd ──> log check + screenshots

- The **hash is the asset ID**: it is what the runtime looks up. There are no original paths in a dump, so
  the manifest records your own label, region and notes.
- Committed: tools, recipes, manifests (hashes, labels, parameters). Never images.
- Each manifest entry: hash, label, region, source size/alpha, recipe and parameters, output format,
  provenance, status (`experimental` / `approved`), validation result.
- Validation: name is 16 hex digits; source exists; aspect ratio kept; alpha preserved; format is one the
  loader reads; BC formats include mips; no duplicate hashes; total size reported.
- Python 3.11+ with Pillow. DDS encoding (Microsoft `texconv`) is added only after PNG replacement works.

## Art direction rules for the pipeline

Colour textures only; keep hue and value close to the original; keep UVs, seams and alpha; no sharpening pass;
judge in-game at normal camera distance, day and night. Pokémon textures are not touched.

## Safety

Never write into the game folder. Back up `ceus.ini`, `save/`, `mods/` and `textures/` before the first
change. Installing writes a list of the files it added, so removal deletes exactly those.
