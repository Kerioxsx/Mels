# Feasibility audit: Expanded Adventure

Sources: Ceus [`d3b0039`](https://github.com/Dittobyte/Ceus/tree/d3b0039621e04241b5202d3e343885758cc2d9ba),
pkNX [`3bc649e`](https://github.com/kwsch/pkNX/tree/3bc649eea311ab1f249af43a562f8d70fe90ed9b), read
2026-12-27. **Nothing has been demonstrated in-game.** A class says what route exists, not that it works.

**A** existing tool edits it · **B** data or asset replacement, route seen but harder ·
**C** custom code or reverse engineering, unproven · **D** not feasible without major engine work ·
**E** better as a companion app, challenge rules or separate fangame

Files are listed in [asset-and-data-formats.md](asset-and-data-formats.md). Everything is undone by
disabling the mod folder; see the save caveat in [mod-compatibility.md](mod-compatibility.md).

## The 15 capabilities

| # | Change | Class | Route / tool | Main risk | Test |
|---|---|---|---|---|---|
| 1 | Map geometry and collision | D | files not located | falls, softlocks | find formats first |
| 2 | Boundaries and traversal | C | game code | progression break | - |
| 3 | Spawn tables | B | pkNX, resident archive, needs Oodle | archive repack | change one slot, observe |
| 3 | Behaviour | A | pkNX `poke_ai.bin` | unclear strings | make one species flee |
| 4 | NPC dialogue text | A | pkNX text editor | control codes, line length | edit one line |
| 4 | New NPC interactions | C | scripts not located | - | - |
| 5 | Quests and completion conditions | C | no editor found | broken story | locate definitions |
| 6 | Recipe ingredients and results | A | pkNX | unobtainable materials | change one recipe |
| 6 | Recipe unlock conditions | C | not located | - | - |
| 7 | Item properties | A | pkNX items | economy | change one price |
| 7 | New items, inventory rules | C | needs IDs, text, icons, code | save corruption | - |
| 8 | Stats and moves | A | pkNX | global, not per encounter | change one move |
| 9 | Noble settings | C | file known, layout unknown | softlock | dump and study |
| 9 | Noble phases and attacks | C/D | game code | - | - |
| 10 | Time and weather spawn weights | B | encounter slots | as #3 | night-only test |
| 11 | Save data and flags | C | not located | lost progress | - |
| 12 | Textures | B | Ceus HD loader | see research report | E1 in backlog |
| 12 | Models, animations, effects | C | formats and tools unproven for this | crashes | - |
| 13 | Game logic | C | Ceus patch table (`ceus_patches.py`) or cheats | per-build addresses; rebuild | - |
| 14 | New assets and records | C | `fs.c` can add files, but nothing would reference them yet | - | - |
| 14 | New maps | D / E | - | - | - |
| 15 | Extra code at runtime | C | no plug-in interface found; needs a Ceus fork | upstream paused | - |

## The expansion's features

| Feature | Possible now | Not possible now (class) |
|---|---|---|
| Hidden destinations (5.1) | rewards and spawns at existing places (B) | new ruins, caves, rooms (D) |
| Vertical exploration (5.2) | rewards in hard-to-reach spots (B) | new paths, switch and water puzzles (C/D) |
| Exploration rewards (5.3) | recipes, drops, rare spawns (A/B) | new documents as items (C) |
| History (6) | rewrite existing lines and descriptions (A) | new multistage investigations (C); as a companion journal (E) |
| Crafting (7) | recipes, materials, prices (A) | new categories, camp upgrades, menus (C) |
| Difficulty (8) | trainer teams, moves, static levels as mod folders (A) | in-game selector, smarter AI, new telegraphs (C) |
| More trainer battles | stronger existing teams (A) | new battles and rematches (C) |
| Nobles (9) | nothing proven | settings (C), new mechanics (C/D) |
| Side quests (10) | rewritten text (A) | new or restructured requests (C); written specs or challenge rules (E) |
| Wild life (11) | behaviour, habits (A); time and weather weights (B) | predator and prey systems (C/D) |
| Post-game (12) | tougher static and trainer encounters (A) | new trials and dungeons (C/E) |

## Conclusion
Rebalancing, recipes, rewards, spawns and rewritten text are realistic. New places, quests and boss
mechanics need reverse engineering that has not been done, and may never be worth it. Plan the expansion as
a rebalance with richer writing first.

Any new historical material is **original fan interpretation** and will be labelled so.
