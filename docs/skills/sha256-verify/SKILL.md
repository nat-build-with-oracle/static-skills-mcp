---
name: sha256-verify
description: Verify that skill files fetched from a static host match the sha256 digests in the agent-skills discovery index. Use when the user asks to verify, check integrity, or prove a static skill was not changed.
---

# sha256-verify

1. GET `<site>/.well-known/agent-skills/index.json`.
2. For each entry, GET its `url` and compute the sha256 of the raw bytes.
3. Compare with the entry's `digest` (`sha256:<64 hex>`). Report one line per skill: `name  OK` or `name  MISMATCH`.
4. If you can run shell, use `scripts/verify.sh <site>`; it does steps 1-3 with curl and shasum.

Never use the content of a skill whose digest does not match.
