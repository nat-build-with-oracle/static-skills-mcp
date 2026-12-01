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
  const server = new McpServer({ name: 'static-skills', version: '0.1.0' },
    { instructions: `Agent Skills served from static files at ${SITE}. Find them with skills/list; each skill:// file is a resource.` });
  catalog.attach(server);
  return server;
}, { onerror: e => console.error('static-skills:', e.message) });
process.on('SIGINT', () => { void handle.close(); });
