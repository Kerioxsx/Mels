"""Coverage report: Rust (cargo-llvm-cov) and Python (pytest-cov), written
to docs/COVERAGE.md, with lcov and HTML in target/coverage for CI.

Needs: rustup component add llvm-tools-preview; cargo install cargo-llvm-cov;
pip install pytest-cov. Run from jeroo-studio/: python tools/coverage.py
"""

from __future__ import annotations

import datetime
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "target" / "coverage"
CRATES = ["jeroo-core", "jeroo-io", "jeroo-cli", "jeroo-plan"]


def run(cmd: list[str], cwd: pathlib.Path) -> None:
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


def rust() -> dict:
    OUT.mkdir(parents=True, exist_ok=True)
    pkgs = [a for c in CRATES for a in ("-p", c)]
    run(["cargo", "llvm-cov", *pkgs, "--json", "--summary-only", "--output-path", str(OUT / "rust.json")], ROOT)
    run(["cargo", "llvm-cov", "report", "--lcov", "--output-path", str(OUT / "rust.lcov")], ROOT)
    run(["cargo", "llvm-cov", "report", "--html", "--output-dir", str(OUT / "rust-html")], ROOT)
    return json.loads((OUT / "rust.json").read_text())


def python() -> dict:
    run([sys.executable, "-m", "pytest", "-q", "--cov=jeroo_engine", f"--cov-report=json:{OUT / 'python.json'}",
         f"--cov-report=html:{OUT / 'python-html'}"], ROOT / "engine")
    return json.loads((OUT / "python.json").read_text())


def pct(covered: int, total: int) -> str:
    return f"{100 * covered / total:.1f}%" if total else "-"


def main() -> None:
    r = rust()
    p = python()
    lines = ["# Coverage", "",
             f"Made by `python tools/coverage.py` on {datetime.date.today().isoformat()}. "
             "CI uploads the full HTML reports (`coverage` artifact).", "",
             "Some code is exercised through the built programs rather than in-process tests "
             "(the UI suites drive `jeroo api`, `tools/diff_sims.py` drives `jeroo batch`); "
             "that use is not counted here.", "",
             "## Rust (line coverage, by crate)", "", "| crate | lines | covered |", "|---|---|---|"]
    per: dict[str, list[int]] = {}
    for f in r["data"][0]["files"]:
        name = pathlib.Path(f["filename"]).relative_to(ROOT / "crates").parts[0]
        c = f["summary"]["lines"]
        acc = per.setdefault(name, [0, 0])
        acc[0] += c["covered"]
        acc[1] += c["count"]
    for name, (cov, tot) in sorted(per.items()):
        lines.append(f"| {name} | {tot} | {pct(cov, tot)} |")
    t = r["data"][0]["totals"]["lines"]
    lines.append(f"| **all** | {t['count']} | **{pct(t['covered'], t['count'])}** |")
    lines += ["", "## Python engine (statement coverage, by package)", "", "| package | statements | covered |", "|---|---|---|"]
    pkg: dict[str, list[int]] = {}
    for fn, f in p["files"].items():
        parts = pathlib.Path(fn).parts
        name = "/".join(parts[:2]) if len(parts) > 2 else parts[0]
        acc = pkg.setdefault(name, [0, 0])
        acc[0] += f["summary"]["covered_lines"]
        acc[1] += f["summary"]["num_statements"]
    for name, (cov, tot) in sorted(pkg.items()):
        lines.append(f"| {name} | {tot} | {pct(cov, tot)} |")
    s = p["totals"]
    lines.append(f"| **all** | {s['num_statements']} | **{pct(s['covered_lines'], s['num_statements'])}** |")
    (ROOT / "docs" / "COVERAGE.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
