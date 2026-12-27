# Implementation backlog (gameplay)

Graphics work stays in [backlog.md](backlog.md). Everything here waits on M0 there (a working, backed-up,
unmodded game).

## The three lowest-risk demonstrations

| | 1. One rewritten story line | 2. One changed recipe | 3. One stronger trainer |
|---|---|---|---|
| Player problem | history is thin | crafting choices are shallow | early fights are easy |
| Solution | add historical colour to a line seen early | change one recipe's materials or yield | raise level, improve moves of one early trainer |
| Implementation | pkNX story text → `mods/Hisui-Lore` | `makelist.bin` → `mods/Hisui-Crafting` | one file in `bin/trainer/` → `mods/Hisui-Veteran` |
| Depends on | extracted `bin/`, pkNX | same | same, plus finding the right file |
| Risk | layout overflow, control codes | material not yet obtainable | difficulty spike, losing blocks the story |
| Complexity | low | low | low to medium |
| Test | line shows; save, reload | menu shows new recipe; craft it | battle uses new team; win and lose once |
| Fallback | menu text such as an item description | change the yield only | change levels only |

All three: disable the folder, confirm the original returns, restore the save backup.

**Why these:** single loose files, no archive repacking, no Oodle, no code changes.

## Ranked after that
1. **P1** a script that turns pkNX's output into a `mods/` folder, lists changed files and checks the
   originals are untouched (with tests).
2. **P1** recipe and drop pass for regional identity; Veteran trainer set; level spreadsheet.
3. **P1** wild behaviour tweaks.
4. **P2** spawn and time/weather changes (decide on Oodle first).
5. **P2** historical writing pass using existing lines; companion journal design.
6. **P3** textures (graphics backlog).
7. **P4** research: locate quest definitions and scripts; decode Noble settings.
8. **P5** Ceus fork or companion app, only if step 7 justifies it.

## Questions that change the plan
- Does pkNX open the extracted folder, and does Ceus load what it saves?
- Where are quests defined?
- Are trainer file names enough to identify trainers?
