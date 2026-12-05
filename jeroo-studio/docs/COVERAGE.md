# Coverage

Made by `python tools/coverage.py` on 2026-12-04. CI uploads the full HTML reports (`coverage` artifact).

Some code is exercised through the built programs rather than in-process tests (the UI suites drive `jeroo api`, `tools/diff_sims.py` drives `jeroo batch`); that use is not counted here.

## Rust (line coverage, by crate)

| crate | lines | covered |
|---|---|---|
| jeroo-cli | 261 | 46.0% |
| jeroo-core | 2594 | 88.4% |
| jeroo-io | 2129 | 80.6% |
| jeroo-plan | 2371 | 95.0% |
| **all** | 7355 | **86.8%** |

## Python engine (statement coverage, by package)

| package | statements | covered |
|---|---|---|
| jeroo_engine | 209 | 76.6% |
| jeroo_engine/llm | 195 | 75.4% |
| jeroo_engine/sim | 985 | 84.0% |
| jeroo_engine/text | 327 | 94.8% |
| jeroo_engine/vision | 564 | 92.0% |
| **all** | 2280 | **86.1%** |
