"""What is sent to the model for each task. The request built here is
also the preview the user sees, so the two cannot differ."""

from __future__ import annotations

import re

SYSTEM = (
    "You help a student tool read Jeroo lab handouts. Jeroo is a teaching "
    "language: Jeroos hop on a 24x24 island with water, nets and flowers. "
    "Answer only with what the handout or picture actually shows. When unsure, "
    "give a low confidence instead of guessing. Never write program code."
)

RULES_TASK = """Read the lab handout text below and list every rule the student's code must follow.

Kinds:
- max_uses: item (while, if, elif, else, hop, turn, pick, plant, toss, give, or a sensor such as isFlower) and max
- ban_construct / require_construct: item (while, if, elif, else)
- max_lines_main, max_lines_method, flower_budget, max_jeroos: max
- required_method_name: item is the method name
- pick_at / plant_at: row and col of the flower
- map_files: names of the .jev maps
- single_loop_entry, start_end_positions, stop_at_end, same_code_all_maps: no value
- custom: anything else; put the sentence in source_text
tier is the credit level (80, 90 or 100) the rule is listed under, or null.
source_text is the exact sentence from the handout. page is its page number.
Leave unused fields null (names: empty list)."""

FIGURE_TASK = """The image is page {page} of a Jeroo lab handout. It shows a starting picture of the island and the ending picture beside it.
The map file {map} is the island at the start (rows top to bottom, columns left to right, 0-based):
. clear, W water, N net, F flower.

{map_text}

Give the Jeroos in the starting picture (row, col, facing), the Jeroos in the ending picture,
and the ending island as 24 rows of 24 characters in the same alphabet (put . under a Jeroo)."""

EXPLAIN_TASK = """A planner tried to write code for this lab and could not meet every rule.
Explain in plain words, for a student, why the closest plan fails and what to change.
Keep each step to one sentence. Do not write code.

Rules:
{rules}

Problems the checker found:
{problems}

Closest plan:
{code}"""

# Words that mark a page as holding rules worth sending.
RULE_WORDS = re.compile(
    r"\b(must|should|only|cannot|can't|do not|don't|no more than|at most|exactly|"
    r"method|loop|while|if|lines?|credit|points?|%|use|uses|map)\b",
    re.I,
)


def rule_pages(pages: list[dict]) -> list[int]:
    """Pages to send for rule reading: those with rule words, or every page
    with text when none match."""
    hit = [p["page"] for p in pages if RULE_WORDS.search(p.get("text") or "")]
    return hit or [p["page"] for p in pages if (p.get("text") or "").strip()]
