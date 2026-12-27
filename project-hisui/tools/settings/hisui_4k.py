#!/usr/bin/env python3
"""Switch Ceus to 3840x2160 rendering, undo it, and check what was really rendered.

    python hisui_4k.py apply   <data folder>   # edits ceus.ini, remembers the old values
    python hisui_4k.py check   <data folder>   # reads logs/Ceus.log and build/pass_*.png
    python hisui_4k.py restore <data folder>   # puts back only the keys apply changed

<data folder> is the folder that holds ceus.ini. Close the game and the launcher first.
Standard library only.
"""
import argparse
import json
import re
import struct
import sys
from pathlib import Path

PRESET = {"resolution": "2x", "dynamic_res": "off", "fullscreen": "1", "aniso16": "1"}
STATE = "hisui-4k-previous.json"


def _key(line):
    name, sep, _ = line.partition("=")
    return name.strip() if sep and not line.lstrip().startswith("#") else None


def edit_ini(text, changes):
    """Return (new text, previous values). A value of None removes the key; other lines are kept as they are."""
    newline = "\r\n" if "\r\n" in text else "\n"
    previous = {k: None for k in changes}
    out, seen = [], set()
    for line in text.splitlines():
        key = _key(line)
        if key not in changes:
            out.append(line)
            continue
        previous[key] = line.partition("=")[2].strip()  # Ceus lets the last line of a key win
        if changes[key] is not None and key not in seen:
            out.append(f"{key} = {changes[key]}")
            seen.add(key)
    out += [f"{k} = {v}" for k, v in changes.items() if v is not None and k not in seen]
    return newline.join(out) + newline, previous


def _read(path):
    return path.read_bytes().decode("utf-8", errors="surrogateescape")


def _write(path, text):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(text.encode("utf-8", errors="surrogateescape"))
    tmp.replace(path)


def apply(data):
    ini, state = data / "ceus.ini", data / STATE
    if not ini.is_file():
        raise SystemExit(f"no ceus.ini in {data} - run the game once first")
    if state.exists():
        raise SystemExit("already applied; run restore first")
    text, previous = edit_ini(_read(ini), PRESET)
    state.write_text(json.dumps(previous, indent=2), encoding="utf-8")
    _write(ini, text)


def restore(data):
    ini, state = data / "ceus.ini", data / STATE
    if not state.is_file():
        raise SystemExit("nothing to restore")
    previous = json.loads(state.read_text(encoding="utf-8"))
    _write(ini, edit_ini(_read(ini), previous)[0])
    state.unlink()


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", head[16:24])


def check(data):
    """Return (lines to print, True only if both the log and a frame dump show 4K)."""
    lines, scale_ok, dump_ok = [], False, False
    log = data / "logs" / "Ceus.log"
    found = []
    if log.is_file():
        found = re.findall(r"\[scale\].*drawable (\d+)x(\d+) -> render scale ([\d.]+)x([\d.]+)",
                           log.read_text(encoding="utf-8", errors="replace"))
    if found:
        w, h, sx, sy = found[-1]
        scale_ok = float(sx) == 2.0 and float(sy) == 2.0
        lines.append(f"log: window {w}x{h}, render scale {sx}x{sy}")
    else:
        lines.append("log: no [scale] line in logs/Ceus.log")
    sizes = [s for s in (png_size(p) for p in sorted((data / "build").glob("pass_*.png"))) if s]
    if sizes:
        big = max(sizes, key=lambda s: s[0] * s[1])
        dump_ok = big[0] >= 3840 and big[1] >= 2160
        lines.append(f"frame dump: largest of {len(sizes)} passes is {big[0]}x{big[1]}")
    else:
        lines.append("frame dump: none - press F9 in the open field, then run check again")
    lines.append("4K rendering CONFIRMED" if scale_ok and dump_ok else "4K rendering NOT confirmed")
    return lines, scale_ok and dump_ok


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=("apply", "restore", "check"))
    parser.add_argument("data", type=Path)
    args = parser.parse_args(argv)
    if args.action == "check":
        lines, ok = check(args.data)
        print("\n".join(lines))
        return 0 if ok else 1
    (apply if args.action == "apply" else restore)(args.data)
    print(f"{args.action}: done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
