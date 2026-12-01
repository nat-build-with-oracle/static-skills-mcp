# static-skills-mcp

Agent Skills over MCP ([SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension), `io.modelcontextprotocol/skills`) served from **static files**. The data sits on GitHub Pages and there is no backend.

Site: https://nat-build-with-oracle.github.io/static-skills-mcp/

```
skills/<name>/**            source: one folder per skill, SKILL.md + any supporting files
      │ node build.mjs      one pass, same bytes every build
      ▼
docs/  (GitHub Pages, GET only)
  skills/<name>/**                          the raw files
  files.json                                the folder tree
  .well-known/agent-skills/index.json       discovery index 0.2.0, sha256 digests
  .well-known/agent-skills/<name>.tar.gz    deterministic archive (skills with supporting files)
  llms.txt  index.html  .nojekyll
      │
      ├── plain GET ──────► npx skills add <site>, or any agent that can fetch + sha256
      └── node mcp.mjs ───► stdio MCP: skills/list, skills/get, resources/read,
                            resources/directory/read  (official SDK 2.4, SkillsExtension)
```

## Static API: JSON replies without a server

Every MCP answer that depends only on its URI is also a file. A GET returns the same `result` object the MCP server would send, and `test.mjs` checks that they deep-equal.

```
GET api/index.json                              method -> URL map
GET api/skills/list.json                        = skills/list
GET api/skills/get/<name>.json                  = skills/get  (digest + size per file)
GET api/resources/directory/<path>.json         = resources/directory/read
GET skills/<path>                               = resources/read (raw bytes; check the digest)
```

```sh
curl -s https://nat-build-with-oracle.github.io/static-skills-mcp/api/skills/get/thai-green-curry.json
```

The files are static, so the "API" is read-only and the same for everyone. That is all a skills server has to be.

## Tools (read-only)

The server also has two tools, `skills_index` and `skills_read`, both with `readOnlyHint`. Every MCP client lists tools at startup: Codex CLI aborted with `-32601 Method not found` when there were none. They also let clients without the skills extension read the same files. `skills_read` refuses any path with `..`.

## claude.ai: the `static-mcp` skill

claude.ai cannot add a static site as an MCP connector, because a connector needs POST. The skill `skills/static-mcp` makes Claude the MCP client instead. It reads the static API over GET (`api/index.json` -> `skills/list.json` -> `skills/get/<name>.json` -> the files), then loads and follows the skill that fits the task.

Install: download `https://nat-build-with-oracle.github.io/static-skills-mcp/claude-ai/static-mcp.zip`, then upload it in claude.ai under Settings > Capabilities > Skills. Every skill has its own zip in `claude-ai/`, built byte-identical every time.

## Install in Claude Code

```sh
git clone https://github.com/nat-build-with-oracle/static-skills-mcp && cd static-skills-mcp && npm install
claude mcp add -s user static-skills -- node "$PWD/mcp.mjs"
codex mcp add static-skills -- node "$PWD/mcp.mjs"          # Codex CLI
```

In an interactive session, `/skills` lists `static-skills:hello-static`, `static-skills:sha256-verify` and `static-skills:thai-green-curry`. MCP skills need Claude Code 2.1.331 or later and are not loaded under `claude -p`.

`node mcp.mjs <folder>` serves a local build (`docs`) instead of the Pages site. Point it at your own site to serve your own skills.

## just

`just` lists recipes: `build`, `test`, `test-live`, `serve`, `mcp-add`, `new <name>`, `deploy`, `status`, `verify-get`.

## Test

```sh
node build.mjs && node test.mjs                                                   # local build
node test.mjs https://nat-build-with-oracle.github.io/static-skills-mcp/          # live Pages
```

The test spawns `mcp.mjs` over stdio and checks the server the way a host must:
- every file's sha256 and size against its entry and against the static file
- SKILL.md frontmatter against the entry
- a directory read
- `-32602` for an unknown skill
- the cache hints
- a legacy `initialize`
- every digest in the GET-only discovery index

## What a static host cannot do

GitHub Pages answers GET only. POST returns 405, so it cannot be a remote (Streamable HTTP) MCP server. Clients that only take a remote connector URL (claude.ai custom connectors, ChatGPT) cannot use it as MCP. They can still read the GET layer: the discovery index, `llms.txt` and the raw files, all checked by sha256. A remote MCP would need a small stateless function in front of the same files, and that is a backend.

## Proof (2026-12-01)

- **Claude Code / any stdio MCP client**: `node test.mjs https://nat-build-with-oracle.github.io/static-skills-mcp/` passed every check against live Pages:
  - 3 skills, 7 files, 3,231 bytes
  - every sha256 and size matches both the MCP entry and the static file
  - `directoryRead` works, an unknown skill returns `-32602`, legacy `initialize` works
  - every digest in the discovery index matches
- **claude.ai (web, incognito chat)**: asked to use real tools, it fetched `index.json` and listed all 3 skills with digests identical to the build. It fetched `hello-static/SKILL.md`, followed it, and ended with `static skill ok`. It answered the curry questions from `SKILL.md` + `references/paste.md` only. It could not compute sha256 itself: the chat had no code execution, and its fetch tool returns processed text, not raw bytes. It said so instead of guessing a hash.
- **Codex CLI 0.172** (`codex mcp add static-skills -- node mcp.mjs <Pages URL>`, MCP only, no shell): it called:
  - `skills_index`: 3 skills
  - `resources/list`: 3 `skill://` URIs
  - `resources/read skill://hello-static/SKILL.md`: it followed the skill and ended with `static skill ok`
  - `skills_read thai-green-curry references/sides/khanom-jeen.md`: it answered in Thai from that file

  In a separate run with shell, it hashed the index files: 3 OK, 0 MISMATCH. Before v0.2 the server had no tools, and Codex aborted startup with `-32601`.
- **claude.ai with the `static-mcp` skill** (uploaded under Plugins > Add > Upload plugin, shown as "Static mcp, By you, v1, Only adds instructions for Claude"): the chat panel shows `Skills: static-mcp`. Claude followed the MCP flow over GET:
  - `api/index.json` -> `api/skills/list.json` -> `api/skills/get/thai-green-curry.json`
  - then `SKILL.md` and `references/sides/khanom-jeen.md`
  - it answered in Thai from those files only

  It did not hash the files. Its sandbox shell got 403 from the egress proxy for this domain, and web fetch returns text, not raw bytes. It said so and listed the digests it could not check. Allowing the domain in Settings > Capabilities > Allowed websites should let it hash; this is not yet tested.
- **Remote MCP**: `curl -X POST <site>` returns `405`, so the site cannot be a claude.ai custom connector. This is expected for any static host.

## Add a skill

Make `skills/<name>/SKILL.md` with frontmatter `name: <name>` (it must equal the folder name) and `description:`. Add any supporting files next to it, run `node build.mjs && node test.mjs`, then commit `docs/`.

MIT
