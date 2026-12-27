# Asset and data formats (Arceus 1.1.1)

Paths are relative to `romfs/`, taken from pkNX's `GameFileMapping.cs` (`FilesPLA`) at commit
[`3bc649e`](https://github.com/kwsch/pkNX/tree/3bc649eea311ab1f249af43a562f8d70fe90ed9b).
VERIFIED from source; **no file has been opened here.**

## Loose files (replaceable one at a time through `mods/<name>/romfs/`)

| Data | Path | pkNX editor |
|---|---|---|
| Trainer teams: species, moves, level, nature, effort levels | `bin/trainer/` (one file per trainer) | Trainers |
| Crafting recipes: result + up to 4 materials | `bin/appli/table/making/makelist.bin` | Crafting Recipes |
| Items | `bin/pml/item/item.dat` | Items |
| Moves | `bin/pml/waza/` | Moves |
| Species stats, evolutions, learnsets | `bin/pml/personal`, `evolution`, `waza_oboe` | raw editors |
| Static encounters, gifts, encounter rates | `bin/pokemon/data/poke_event_encount.bin`, `poke_add.bin`, `poke_encount.bin` | yes |
| Wild behaviour, eating habits, drops | `bin/pokemon/data/poke_ai.bin`, `poke_eating_habits.bin`, `poke_drop_item*.bin` | Behaviour, habits |
| Noble battle settings | `bin/pokemon/data/poke_nushi_battle_setting.bin` | **none found, no schema found** |
| Outbreaks | `bin/field/encount/*.bin` | yes |
| Research tasks | `bin/appli/pokedex/res_table/pokedex_research_task_table.bin` | listed in pkNX data |
| Move shop | `bin/appli/wazaremember/bin/wazashop_table.bin` | yes |
| Field, AI, battle, respawn, shiny, camera and water configs | `bin/misc/app_config/*.bin` | yes |
| Menu text / story text | `bin/message/<Language>/common`, `.../script` | text editors |

## Inside `bin/archive/field/resident_release.gfpak`
Spawner placement, wild encounter tables, area weather, map landmarks. Changing any one replaces the whole
archive, and compressed entries need `oo2core_8_win64.dll`, which pkNX does not ship and this project will
not download or distribute.

An encounter slot holds species, level overrides, probability, behaviour strings, moves, and **time-of-day**
(dawn, day, dusk, night) and **weather** multipliers.

## Not located
Quest logic, event scripts, cutscene triggers, map geometry and collision, save-flag meanings.

## Textures and models
See the [research report](research-report.md), sections 3 and 7.
