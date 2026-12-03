"""Reference Jeroo simulator: same semantics as crates/jeroo-core.

`simulate(code, map_text)` returns the same JSON envelope as
`jeroo batch` in the Rust CLI, so the two can be diffed directly.
"""

from .run import RunOptions, run, simulate

__all__ = ["simulate", "run", "RunOptions"]
