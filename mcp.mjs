#!/usr/bin/env node
// Agent Skills over MCP (SEP-2640) from static files. No backend: this process only reads files.
//   node mcp.mjs [site URL or local folder]     default: the GitHub Pages site
// The site is what build.mjs writes: files.json (the tree) + skills/<name>/**. Lists come from
// files.json, bytes from GET (or disk). The official SDK computes digests, sizes and frontmatter,
// and answers skills/list, skills/get, resources/read and resources/directory/read.
console.log = console.error;                                   // stdout carries JSON-RPC only
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { SkillsExtension } from '@modelcontextprotocol/server/ext/skills';
import * as z from 'zod/v4';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const SITE = process.argv[2] ?? process.env.STATIC_SKILLS_SITE ?? 'https://nat-build-with-oracle.github.io/static-skills-mcp/';
const remote = /^https?:\/\//.test(SITE);
const base = remote ? SITE.replace(/\/?$/, '/') : resolve(SITE);
const get = async path => {
  if (!remote) return new Uint8Array(await readFile(join(base, path)));
  const r = await fetch(new URL(path, base)); if (!r.ok) throw new Error(`GET ${path} -> ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

let tree = null;                                               // files.json: { "<dir>": [{name, kind}] }, '' = root
const files = {
  async list(dir) { if (dir === '') tree = JSON.parse(new TextDecoder().decode(await get('files.json'))); return tree[dir] ?? []; },
  read: path => { if (path.split('/').includes('..')) throw new TypeError('path leaves the site'); return get('skills/' + path); },
};

const catalog = await SkillsExtension.load(files, { cacheHint: { ttlMs: 300000, cacheScope: 'public' }, pageSize: 100 });
const handle = serveStdio(async () => {
  const server = new McpServer({ name: 'static-skills', version: '0.2.0' },
    { instructions: `Agent Skills served from static files at ${SITE}. Find them with skills/list; each skill:// file is a resource.` });
  catalog.attach(server);
  // Read-only tools: every client lists tools at startup (Codex aborts on -32601 without them), and clients
  // that do not speak the skills extension can still find and read the same static files.
  const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
  const text = t => ({ content: [{ type: 'text', text: t }] });
  server.registerTool('skills_index', { title: 'List skills', description: 'List every skill on the static site: name, description, files.', annotations: RO },
    async () => {
      const t = JSON.parse(new TextDecoder().decode(await get('files.json')));
      const out = [];
      for (const { name, kind } of t['']) if (kind === 'directory') {
        const md = new TextDecoder().decode(await files.read(`${name}/SKILL.md`));
        const desc = md.match(/^description:\s*(.+)$/m)?.[1] ?? '';
        const all = []; const walk = d => (t[d] ?? []).forEach(e => e.kind === 'file' ? all.push(`${d}/${e.name}`.slice(name.length + 1)) : walk(`${d}/${e.name}`));
        walk(name);
        out.push(`${name}: ${desc}\n  files: ${all.join(', ')}\n  uri: skill://${name}/SKILL.md`);
      }
      return text(out.join('\n\n'));
    });
  server.registerTool('skills_read', { title: 'Read a skill file', description: 'Read one file of a skill, e.g. skill="thai-green-curry" path="references/paste.md" (default SKILL.md). Follow SKILL.md like a loaded skill.',
    inputSchema: z.object({ skill: z.string(), path: z.string().optional() }), annotations: RO },
    async ({ skill, path = 'SKILL.md' }) => text(new TextDecoder().decode(await files.read(`${skill}/${path}`))));
  return server;
}, { onerror: e => console.error('static-skills:', e.message) });
process.on('SIGINT', () => { void handle.close(); });
