# Gameplay systems map

| System | Data found | Logic | Open question |
|---|---|---|---|
| Trainer battles | `bin/trainer/` | event scripts (not located) | which file is which trainer |
| Wild Pokémon | resident archive tables; `poke_ai.bin`, `poke_encount.bin` | game code | effect of behaviour strings |
| Noble battles | `poke_nushi_battle_setting.bin` | game code and scripts | file layout unknown |
| Moves and balance | `bin/pml/`, `battle_logic_config.bin` | game code | which values the code overrides |
| Crafting | `makelist.bin`, `item.dat` | game code | how recipes are unlocked |
| Gathering and rewards | drop tables, `field_item*.bin`, landmark tables | game code | |
| Research | research task and rank tables | game code | |
| Requests and story | story text; `event_quest_board_config.bin`, `event_work.bin` | scripts (not located) | **where quest definitions live** |
| Map and traversal | resident archive placement | geometry and collision not located | |
| Weather and time | area weather table; spawn multipliers | game code | |
| Saves and flags | none located | game code | flag meanings |

    loose tables ──┐
    resident pack ─┼─> RomFS ──(mods/ layer)──> translated game code ──> save
    scripts (?) ───┘                                   ^
                              Ceus patch table / cheats (address-level, build 1.1.1 only)
