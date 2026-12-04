# File formats

## `.jev` island map

- 24 rows of 24 characters, row 0 at the top. `.` clear, `N` net, `W` water, `F` flower.
- LF or CRLF, optional trailing newline(s), optional UTF-8 BOM on read.
- Written with LF and one trailing newline.
- Errors: `map has N rows…`, `row R has N characters…`,
  `unknown character 'X' at row R, column C…` (0-based row/column).
- Off-island cells read as water for sensors.

## `.jsc` program

Export is always the native layout Jeroo saves:

```
@PYTHON
def hopPlant(self):
    self.hop()
    self.plant()

def solve(self):
    self.hop(3)
    self.hopPlant()
@@
left = Jeroo(10, 0, EAST, 13)
left.solve()
```

- `@PYTHON` first, methods separated by one blank line, `@@`, then main
  statements with no indent. Four-space indents. LF line endings.
- No comments are ever written (the writer prints from the syntax tree).
- `and` inside `or` keeps parentheses, matching the course's own files; other
  parentheses are only kept where precedence needs them.
- Import also accepts a `def main():` wrapper (plus an optional trailing
  `main()` call) or bare top-level statements; `jeroo fmt` converts both.
- Constructor: `Jeroo(row, column, DIRECTION, flowers)`, row first. Forms:
  `Jeroo()`, `Jeroo(f)`, `Jeroo(r, c)`, `Jeroo(r, c, DIR)`, `Jeroo(r, c, f)`,
  `Jeroo(r, c, DIR, f)`. Defaults: 0, 0, EAST, 0.

## Assignments zip

Matches the course's own `Jeroo_Assignments.zip` (verified: importing it and
exporting again gives the same entries, order, bytes, dates and compression;
`crates/jeroo-io/tests/roundtrip.rs`).

```
Harvester/05a.Harvester_2_1.pdf   PDF under its own name (upload prefix removed)
Harvester/Harvester2a.jev         maps under their own names, sorted
Harvester/Harvester2b.jev
Harvester/Harvester.jsc           code renamed after the folder
Maze_Four/...                     assignments sorted by name (ignoring case)
All_In_One/All.jsc                extra files last, in imported order
```

- Folder name: the PDF name without upload prefix, lab number, extension and
  trailing `_digits` (`05a.Harvester_2_1.pdf` -> `Harvester`). Characters
  Windows forbids in names become `_`.
- Only file entries (no folder entries), all deflated, Unix permissions 0644.
- Unchanged files keep the date they had in an imported zip; new or changed
  files get the current time in UTC (zip dates have no time zone).
- Code is always written native and comment-free, extras included.
- Import: a folder holding a `.pdf` or `.jev` is an assignment; any other
  folder is kept as extra files. A single wrapping folder is unwrapped.
  Paths with `..` or a leading `/` reject the whole zip; zips that inflate
  past 256 MB are refused.

### Pairing loose files

Upload prefixes (`964d6f54-`) are removed first. Each PDF names an
assignment. A map or code file joins the assignment whose name matches its
own, comparing letters and digits only, ignoring case, and also trying the
name without a trailing variant (`Harvester2a` -> `Harvester`,
`RealMaze2` -> `RealMaze`); otherwise the longest assignment name it starts
with. Files that match nothing start a new assignment named after the file.
Re-importing an identical file changes nothing.

## `.jstudio` project

A zip holding one `project.json`:

```json
{
  "format": "jeroo-studio-project",
  "version": 1,
  "assignments": [
    {"name": "Harvester",
     "pdf": {"name": "05a.Harvester_2_1.pdf", "data": "<base64>", "modified": {"year": 2026, "month": 12, "day": 2, "hour": 9, "minute": 31, "second": 54}},
     "maps": [{"name": "Harvester2a.jev", "data": "<base64>", "modified": null}],
     "code": {"name": "Harvester.jsc", "data": "<base64>", "modified": null},
     "rules": [{"id": "r7", "kind": "max_uses", "value": {"item": "hop()", "max": 1}, "tier": 90,
                "source_text": "Use only one hop() - ...", "page": 1, "confidence": 0.9, "confirmed": true}],
     "target_tier": 90,
     "rules_from": "3f1c0d2a9b8e7f60",
     "rules_note": null}
  ],
  "extras": [{"name": "All_In_One/All.jsc", "data": "<base64>", "modified": null}]
}
```

`rules`, `target_tier`, `rules_from` and `rules_note` were added in M5 and
default to empty, so version 1 files from M4 still open. `rules_from` is a
fingerprint of the PDF the rules were read from; a changed PDF is read
again (and its rules replaced), an unchanged one is not. The `Rule` shape is
in IPC.md.
