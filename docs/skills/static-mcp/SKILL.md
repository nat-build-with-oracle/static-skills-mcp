---
name: static-mcp
description: Use the static-skills MCP server from claude.ai without a connector. It reads the precomputed MCP replies (skills/list, skills/get, resources/directory/read) as JSON files on GitHub Pages over HTTP GET, then loads and follows a skill. Use when the user says "static mcp", "load static skills", "use the skills on Pages", or asks for a skill that lives on nat-build-with-oracle.github.io/static-skills-mcp.
---

# static-mcp

You are the MCP client. The server's answers are already files: fetch them with GET, never POST.

Site: `https://nat-build-with-oracle.github.io/static-skills-mcp/`

## 1. Connect (once per chat)

Fetch `<site>api/index.json`. It maps each MCP method to a file:

| MCP method | GET |
|---|---|
| `skills/list` | `<site>api/skills/list.json` |
| `skills/get` | `<site>api/skills/get/<name>.json` |
| `resources/directory/read` | `<site>api/resources/directory/<path>.json` |
| `resources/read` | `<site>skills/<path>` (raw file) |

Tell the user in one line: `static-mcp connected: <N> skills`.

## 2. Pick a skill

Fetch `skills/list.json`. Match the user's task against each `frontmatter.description`. If none fits, list the names and stop.

## 3. Load it

1. Fetch `api/skills/get/<name>.json`. Its `resources` array lists every file with `digest` (sha256) and `size`.
2. Fetch `<site>skills/<name>/SKILL.md` and follow it as if it were your own skill.
3. When it points to another file, fetch only that file, and only if it is in `resources`. For a folder, fetch `api/resources/directory/<name>/<folder>.json`.

## 4. Integrity

- If you can run code, hash each fetched file (sha256 of the raw bytes) and compare it with its `digest`. If any file does not match, do not use it, and say so.
- If you cannot run code, say once: `digests not checked (no code execution)`. Never claim a match you did not compute.

## Rules

- Answer from the fetched files only. Cite the file path you used.
- GET only. POST to this site returns 405: it is a static host, not a remote MCP server.
