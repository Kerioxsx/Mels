"""Optional L2 assist (docs/PLAN.md §7.10): structured suggestions from
Claude through the Anthropic API. Off by default; everything it returns
is a suggestion marked `provenance: "llm"` that the user reviews and the
verifier checks. See docs/IPC.md (`llm.assist`)."""
