# Mod compatibility

| Kind of mod | On Ceus | Basis |
|---|---|---|
| `romfs` file replacement, e.g. fan translations | Supported | upstream `docs/ARCEUS.md`; loader in `fs.c` |
| Data files saved by pkNX | Expected to work | same loader; **untested** |
| Emulator `romfs` mods for 1.1.1 | Expected to work | untested |
| Emulator `exefs` / code-patch mods | Not loaded as such: game code is translated ahead of time | source |
| Atmosphere cheat files (1.1.1) | Supported, experimental; code cheats force a rebuild | `docs/guide.md`, `ceus_cheats.c` |
| HD textures (`textures/hd/<hash>`) | Supported by the loader | untested in Arceus |
| Emulator texture packs, ReShade presets | Unknown | not assumed |

## Rules
- One folder per feature: `mods/Hisui-<Feature>/romfs/...`, so each can be switched off with `mods_off`.
- Two mods changing the same file do not merge. `item.dat`, `makelist.bin` and the resident archive are
  likely collision points.
- Difficulty profiles can be alternative folders, only one enabled. Ceus has no in-game selector for this.
- Upstream is paused: pin Ceus 0.29.1.

## Saves
Data mods can leave traces in a save (crafted items, caught Pokémon, finished battles). Removing a mod does
not remove those. Back up `save/` before each test and restore it afterwards.

## Getting files for pkNX
Ceus stores the imported game as `romfs.bin`. Its `tools/ceus/romfs_extract.py <romfs.bin> <out> bin/`
copies `bin/` out (read from source, not run). Whether pkNX also needs `exefs/` to open the folder is
untested. pkNX reads the original and writes changes to a sibling `<title ID>/romfs/` folder
(`GameManagerPLA.SetMitm`), which already has the layout a Ceus mod folder needs.
