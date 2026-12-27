# Phase Zero research report

Investigated 2026-12-27 (UTC). Ceus was read from source at
[`d3b0039`](https://github.com/Dittobyte/Ceus/tree/d3b0039621e04241b5202d3e343885758cc2d9ba) (tag `v0.29.1`).
**Nothing was run in the game.** No game files were available.

Labels: **VERIFIED** (documentation, source, or a reproducible test) · **PLAUSIBLE** (reasonable, not
demonstrated) · **UNKNOWN**. "VERIFIED (source)" means the code says so, not that it was seen working.
Line numbers refer to the commit above.

## 1. Release and project status

| Item | Finding | Label |
|---|---|---|
| Latest release | [v0.29.1](https://github.com/Dittobyte/Ceus/releases/tag/v0.29.1), 27 Dec 2026, commit `d3b0039621e04241b5202d3e343885758cc2d9ba` | VERIFIED |
| Windows package | `Ceus-0.29.1-win64.zip`. Check it against the release's `SHA256SUMS.txt` | VERIFIED |
| Maintenance | **Development paused, looking for a new maintainer** (repository banner) | VERIFIED |
| Lineage | LAS Recomp → PokeZ-ARecomp → Ceus ([CREDITS](https://github.com/Dittobyte/Ceus/blob/main/CREDITS.md)). `fabioschmidt01/PokeL-ARecomp` appears to be the earlier home | PLAUSIBLE |
| Game | Title ID `01001F5010DFA000`, version **1.1.1**, main build ID `AEE8F150DDA1B5A8` | VERIFIED |
| Needs | Your own base game, 1.1.1 update and `prod.keys` | VERIFIED |
| System | Windows 10/11 x64, AVX2, Vulkan 1.2 minimum (1.3 recommended) | VERIFIED |
| Install | Through Dittobyte Launcher | VERIFIED |
| Frame rate | Gameplay capped at **30 FPS**; frame generation disabled (60 FPS broke feeding, menus, dialogue) | VERIFIED |
| License | MIT for project code; `third_party/` keeps its own licenses | VERIFIED |

Instructions written for older PokeL-ARecomp builds should not be assumed to apply.

Much of the code and many code comments come from the Zelda and Pokémon Z-A ports. **A setting existing in
the menu does not show that it works in Arceus.**

## 2. Findings that change the plan

### F1. The upstream HD pack builder cannot match textures with default settings
- The runtime looks packs up by `tex_hash_full` (`runtime/nvn/tex_hash.h`), the default since
  `tex_fast_hash()` is on (`textures.c:1156-1165`).
- `tools/ceus/hd_pack.py` names files with `hash_full` from `tools/ceus/hd_native.c`, the older function.
- **VERIFIED by test:** compiled both from upstream source; 0 of 4 test buffers matched.
  Reproduce: `tools/research/check_hd_hash.sh <Ceus checkout>`.
- Consequence: build packs from **runtime texture dumps**, whose names come from the runtime itself.
  (`CEUS_TEX_FASTHASH=0` would switch the runtime to the old hash; not recommended or tested.)

### F2. The same builder reads Z-A's archive format
`hd_pack.py` reads `arc/data.trpfs` through `trinity.py`. `fs.c` describes that as Pokémon Z-A's layout,
while `prompt_glyphs.py`, which handles Arceus icons, reads `GFLXPACK` (`.gfpak`) files. So it is unlikely to
extract anything from Arceus. pkNX's Arceus file map also uses `bin/`, not `arc/` (see
[formats](asset-and-data-formats.md)). **VERIFIED (source)**; still unrun.

### F3. Ambient occlusion, indirect light and water reflections are unproven in Arceus
All three hang off detecting one deferred lighting shader. The hard-coded hash and the comments are Z-A's
(`exec.c:7010`, `9170`). A generic fallback exists (`gtao_is_lighting`: 10+ textures, first two the same
depth texture). Whether Arceus passes it is **UNKNOWN**. Test: enable them and look for
`[gtao] lighting variant` in `logs/Ceus.log`, or run with `CEUS_GTAO_DEBUG=1`. No log line is not proof of
failure (the exact-hash path does not log), so also compare screenshots.

### F4. "Vanilla" is not the default
Screen filter defaults to *Hisui Vibrant*, draw distance to *High* and ambient occlusion to *Low*
(`settings.c:65-75`). The shipped `ceus-default.ini` also sets `resolution = 1.5x`, `upscaler = fsr1`,
`antialias = smaa`, `aniso16 = 1` and **`tex_hd = 0`**. A baseline must set these explicitly, and an HD pack
needs `tex_hd = 1`.

## 3. HD texture loading (`runtime/nvn/vulkan/textures.c`), VERIFIED (source)

| Item | Behaviour |
|---|---|
| Location | `<data folder>/textures/hd/` (the runtime `chdir`s to `CEUS_DATA`). Flat: no subfolders |
| Name | Exactly 16 hex digits + `.png` or `.dds` |
| Key | Hash of the texture's bytes in guest memory as the game wrote them |
| Precedence | Button-prompt sets first, then `textures/hd`. `.dds` tried before `.png` |
| DDS | BC7, BC1, BC3 (UNORM/sRGB), legacy DXT1/DXT5. **No BC5.** Mips must be in the file |
| PNG | Converted to RGBA8; sRGB follows the original; mips generated at load |
| Size | Any size; shaders are told the scale |
| Eligible | 2D, single layer, ≥16×16, not a render target, not rewritten by the game |
| Toggle | `tex_hd` in `ceus.ini`, `CEUS_TEX_HD`, or F1 → Textures (live) |
| Dumping | `tex_dump = 1` or `CEUS_TEX_DUMP=1` → `textures/dump/<hash>.png`, a few per frame, only textures actually loaded in play |
| Log | `[tex] N textures in textures/hd`; `[tex] HD <hash>: ...` for the first 20 replacements |

Dumps have **no names**, only hashes, and include normal maps and masks. Do not upscale data textures.

## 4. RomFS mods (`runtime/services/fs.c`), VERIFIED (source)

- Layout: `mods/<name>/romfs/<game path>`. Folders starting with `_` or `.` are ignored. At most 15 mods.
- Priority: prompt overlay, optional Xbox layout, randomizer seed, then user mods in `mods_order`, unlisted
  ones by name. **First layer containing a file wins.** `mods_off` disables by name.
- Conflicts are **whole-file**: two mods touching one `.gfpak` cannot merge.
- Replaced and newly added files are both supported.
- Draw distance patches `field_common_config.bin` in memory at fixed offsets, and skips a modded file whose
  layout differs.

## 5. Visual options available without changing the renderer

| Feature | Setting | In Arceus |
|---|---|---|
| Internal resolution (use `2x` for 3840×2160; non-integer scales can make objects vanish, per the menu text) | `resolution` | PLAUSIBLE |
| Upscalers FSR 1 / XeSS, SMAA, FSR 2 / 3.1 (3.1 experimental), sharpening | `upscaler`, `antialias`, `temporal_aa`, `sharpening` | PLAUSIBLE |
| 16× anisotropic filtering | `aniso16` | PLAUSIBLE |
| Screen filter: Off, Hisui Vibrant, Hisui Cinematic. A fixed saturation/contrast curve applied to the whole image, **HUD included**; not a LUT | `screen_filter` | PLAUSIBLE |
| Draw distance Standard / High / Ultra (NPC+Pokémon 40/100/150, trees 200/500/800) | `draw_distance` | PLAUSIBLE; issues #48, #53 report disappearing trees |
| Field of view 45–90 | `fov` | PLAUSIBLE |
| Shadow resolution and sharpness 1–4× | `shadow_resolution`, `shadow_sharpness` | UNKNOWN |
| HDR (scRGB / HDR10) | `hdr` | UNKNOWN |
| AO, indirect light, water reflections | `ambient_occlusion`, `indirect_light`, `water_reflections` | UNKNOWN (F3) |
| HD textures | `tex_hd` | PLAUSIBLE; the key experiment |

Ceus has **no custom shader or post-process plug-in mechanism** that I found. New grading, fog, sky, water or
lighting needs renderer changes (PLAUSIBLE; searched mod and texture code, not every renderer file).
ReShade on this Vulkan build is UNKNOWN. Geometry or added foliage is UNKNOWN; upstream's `lod_mod.py`
targets Z-A's `.trmdl`.

## 6. Known problems upstream

From the guide: audio hiss and quiet volume; grey boxes around large titles.
From [open issues](https://github.com/Dittobyte/Ceus/issues) (titles and labels only, bodies not read):
#60 rain not working, #59 missing models and text, #53/#48 disappearing trees, #50 text flicker,
#41 menu flashes, #37 graphics driver crash, #35 texture error, #11 frozen rain particles.
An RTX 5090 is not among the tested hardware named in the docs: UNKNOWN.

## 7. Asset tools

| Tool | What it is | Notes |
|---|---|---|
| [pkNX](https://github.com/kwsch/pkNX) (GPL-3.0) | Game **data** editor (stats, learnsets, trainers); can extract from containers such as `.gfpak` | **Not a texture editor** |
| [Switch Toolbox](https://github.com/KillzXGaming/Switch-Toolbox) (GPL-3.0) | Lists GFPAK and BNTX as editable | **Archived.** Arceus import/repack and Oodle handling UNKNOWN |
| Ceus `prompt_glyphs.py`, `ooz` | Read Arceus `.gfpak` and BNTX | Reading only |

No maintained Arceus `.gfpak` repacker was found (short GitHub search). The first prototype does not need one.

## 8. Existing community mods

Search results show Arceus graphics mods on GameBanana, e.g.
[HD Texture Overhaul](https://gamebanana.com/mods/355407) and a
[ReShade preset](https://gamebanana.com/mods/356976), described for emulators. GameBanana could not be
opened from this environment, so this rests on search summaries (PLAUSIBLE). None was found claiming Ceus
support. A `romfs` mod built for 1.1.1 should load through `mods/` (PLAUSIBLE, untested). Emulator
texture-hook packs and ReShade presets should not be assumed to work.

## 9. Legal and distribution

- Use only your own dump. Never share keys, game files, saves or dumps.
- Upscaled or repainted game textures are still derived from copyrighted art. This project distributes
  scripts, recipes and original documentation, **not** such textures.
- Screenshots contain game art; keep them local unless you decide otherwise.
- A recompiled fan port carries takedown risk; combined with paused development, pin and keep the release you
  validate.

## 10. Unresolved questions

1. Does v0.29.1 run correctly on your PC without mods?
2. Which exact data folder does your launcher use?
3. Does a dumped-then-replaced texture appear in Arceus?
4. Do Arceus terrain textures qualify (not arrays, not streamed or rewritten)? Array layers are excluded.
5. Does the lighting detection fire in Arceus (F3)?
6. Do shadow resolution, HDR and draw distance behave correctly?
7. What is in `romfs/`, and how is it compressed (F2)?
8. Where do sky, fog and time-of-day parameters live, and are they data-editable?
