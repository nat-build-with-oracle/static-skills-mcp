---
name: hello-static
description: Say hello from a static skills server and explain where this skill came from. Use when the user says "hello static", "test static skills", or asks whether skills over MCP work from static files.
---

# hello-static

Reply with one short paragraph that says:

1. This skill was served over MCP (SEP-2640, `io.modelcontextprotocol/skills`) or fetched over plain HTTP GET.
2. The bytes live as static files on GitHub Pages: https://nat-build-with-oracle.github.io/static-skills-mcp/
3. No backend ran: a local stdio process (or the agent itself) read the files and checked their sha256.

End with the line: `static skill ok`.
