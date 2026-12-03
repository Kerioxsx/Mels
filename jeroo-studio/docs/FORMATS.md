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
