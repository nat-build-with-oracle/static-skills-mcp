// node build.mjs [skills dir] [out dir]   (defaults: skills -> docs)
// Writes a site any GET-only host can serve:
//   skills/<name>/**                          the raw files
//   files.json                                the folder tree (what the stdio shim lists)
//   .well-known/agent-skills/index.json       Agent Skills discovery 0.2.0, sha256 digests
//   .well-known/agent-skills/<name>.tar.gz    deterministic archive, for skills with more than SKILL.md
//   llms.txt, index.html, .nojekyll
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync, cpSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
const [src = 'skills', out = 'docs'] = process.argv.slice(2);
const sha = b => 'sha256:' + createHash('sha256').update(b).digest('hex');
// Membership = what git tracks, never a filesystem walk: an ignored __pycache__/*.pyc would otherwise be published
// and hashed, and a second machine or CI would build a different index from the same commit (arra-oracle-skills-cli#551).
const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', src], { encoding: 'utf8' }).split('\0').filter(Boolean));
const walk = d => readdirSync(d).sort().flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : tracked.has(p) ? [p] : []; });
const front = md => Object.fromEntries([...(md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '').matchAll(/^(\w[\w-]*):\s*(.*)$/gm)].map(m => [m[1], m[2].trim()]));

// ustar, fixed metadata (mode 0644/0755, uid/gid 0, mtime 0), sorted paths: same bytes every build
function tar(files) {
  const blocks = [];
  for (const [name, data, exec] of files) {
    const h = Buffer.alloc(512);
    const put = (s, off, len) => h.write(s, off, len, 'ascii');
    const oct = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
    put(name, 0, 100); put(oct(exec ? 0o755 : 0o644, 8), 100, 8); put(oct(0, 8), 108, 8); put(oct(0, 8), 116, 8);
    put(oct(data.length, 12), 124, 12); put(oct(0, 12), 136, 12); put('        ', 148, 8); put('0', 156, 1);
    put('ustar\0', 257, 6); put('00', 263, 2);
    let sum = 0; for (const b of h) sum += b; put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    blocks.push(h, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks), { level: 9 });   // node's gzip header has mtime 0: same input, same bytes
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, '.well-known/agent-skills'), { recursive: true });
for (const f of walk(src)) cpSync(f, join(out, 'skills', relative(src, f)));   // tracked files only
const tree = {};
for (const f of walk(src)) {
  const parts = relative(src, f).split('/');
  for (let i = 0; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/'); (tree[dir] ??= {})[parts[i]] = i === parts.length - 1 ? 'file' : 'directory';
  }
}
writeFileSync(join(out, 'files.json'), JSON.stringify(Object.fromEntries(Object.entries(tree).sort().map(([d, e]) => [d, Object.entries(e).sort().map(([name, kind]) => ({ name, kind }))])), null, 1));

const index = { $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json', skills: [] };
const rows = [];
for (const name of readdirSync(src).sort()) {
  const dir = join(src, name); if (!statSync(dir).isDirectory()) continue;
  const md = readFileSync(join(dir, 'SKILL.md')); const fm = front(md.toString());
  if (fm.name !== name) throw new Error(`${name}: frontmatter name is "${fm.name}"`);
  const files = walk(dir);
  if (files.length === 1) {
    index.skills.push({ name, type: 'skill-md', description: fm.description, url: `../../skills/${name}/SKILL.md`, digest: sha(md) });
  } else {
    // SKILL.md first on purpose: code-unit order would put e.g. HOSTS.md ahead of it (arra-oracle-skills-cli#551)
    const ordered = [...files].sort((a, b) => (relative(dir, a) === 'SKILL.md' ? -1 : relative(dir, b) === 'SKILL.md' ? 1 : 0));
    const gz = tar(ordered.map(f => [relative(dir, f), readFileSync(f), (statSync(f).mode & 0o111) !== 0]));
    writeFileSync(join(out, '.well-known/agent-skills', `${name}.tar.gz`), gz);
    index.skills.push({ name, type: 'archive', description: fm.description, url: `${name}.tar.gz`, digest: sha(gz) });
  }
  rows.push({ name, description: fm.description, files: files.map(f => relative(dir, f)) });
}
writeFileSync(join(out, '.well-known/agent-skills/index.json'), JSON.stringify(index, null, 1));
writeFileSync(join(out, '.nojekyll'), '');
const site = 'https://nat-build-with-oracle.github.io/static-skills-mcp';
writeFileSync(join(out, 'llms.txt'), `# static-skills-mcp\n\n> Agent Skills served from static files. Discovery index: ${site}/.well-known/agent-skills/index.json (sha256 digests). Each skill's files: ${site}/skills/<name>/...\n\n## Skills\n\n` +
  rows.map(r => `- [${r.name}](${site}/skills/${r.name}/SKILL.md): ${r.description}`).join('\n') + '\n');
writeFileSync(join(out, 'index.html'), `<!doctype html><meta charset=utf-8><title>static-skills-mcp</title><h1>static-skills-mcp</h1><p>Agent Skills over MCP from static files. <a href=.well-known/agent-skills/index.json>discovery index</a> · <a href=llms.txt>llms.txt</a> · <a href=files.json>files.json</a> · <a href=https://github.com/nat-build-with-oracle/static-skills-mcp>source</a><ul>` +
  rows.map(r => `<li><a href=skills/${r.name}/SKILL.md>${r.name}</a>: ${r.description.replace(/</g, '&lt;')} (${r.files.length} files)`).join('') + '</ul>');
console.log(`${rows.length} skills, ${rows.reduce((n, r) => n + r.files.length, 0)} files -> ${out}/`);
for (const s of index.skills) console.log(`  ${s.type.padEnd(8)} ${s.name.padEnd(18)} ${s.digest.slice(0, 23)}…`);

// Static API: every MCP answer that depends only on its URI, precomputed as a JSON file.
// GET <site>/api/... returns the same `result` object the stdio server sends (test.mjs checks they are equal).
//   api/index.json                         the map: method -> URL pattern
//   api/skills/list.json                   skills/list result
//   api/skills/get/<name>.json             skills/get result
//   api/resources/directory/<path>.json    resources/directory/read result, one per folder
const { skillEntry } = await import('@modelcontextprotocol/server/ext/skills');
const api = join(out, 'api'); const cache = { ttlMs: 300000, cacheScope: 'public' };
const put = (p, o) => { mkdirSync(join(api, p, '..'), { recursive: true }); writeFileSync(join(api, p), JSON.stringify(o, null, 1)); };
const entries = [];
for (const r of rows) {
  const e = await skillEntry(r.name, Object.fromEntries(r.files.map(f => [f, readFileSync(join(src, r.name, f))])));
  entries.push(e); put(`skills/get/${r.name}.json`, { skill: e, ...cache, resultType: 'complete' });
}
put('skills/list.json', { skills: entries, ...cache, resultType: 'complete' });
const mime = n => n.endsWith('.md') ? 'text/markdown' : n.endsWith('.sh') ? 'application/x-sh' : 'application/octet-stream';
for (const [dir, kids] of Object.entries(tree).sort()) {
  if (!dir) continue;                                          // the root lists skills, not a skill folder
  put(`resources/directory/${dir}.json`, { resources: Object.entries(kids).sort().map(([name, kind]) => kind === 'directory'
    ? { uri: `skill://${dir}/${name}`, name, mimeType: 'inode/directory' }
    : { uri: `skill://${dir}/${name}`, name, mimeType: mime(name), size: statSync(join(src, dir, name)).size }), ...cache, resultType: 'complete' });
}
put('index.json', {
  about: 'MCP Skills extension (SEP-2640) answers, precomputed. Each file is the JSON-RPC `result` for that request.',
  methods: {
    'skills/list': 'api/skills/list.json',
    'skills/get': 'api/skills/get/{name}.json   (uri skill://{name}/SKILL.md)',
    'resources/read': 'skills/{path}   (uri skill://{path}; raw bytes, check digest + size from skills/get)',
    'resources/directory/read': 'api/resources/directory/{path}.json   (uri skill://{path})',
  },
  ...cache,
});
console.log(`static api: ${entries.length} skills/get, ${Object.keys(tree).filter(Boolean).length} directory reads -> ${out}/api/`);

// claude.ai: Settings > Capabilities > Skills > Upload takes a zip with the skill folder at its root.
// Stored (no compression), fixed 1980-01-01 timestamps, sorted: same bytes every build.
{
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const zip = files => {
    const parts = [], central = []; let off = 0;
    for (const [name, data] of files) {
      const n = Buffer.from(name), c = crc(data);
      const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
      h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(c, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
      const ce = Buffer.alloc(46); ce.writeUInt32LE(0x02014b50, 0); ce.writeUInt16LE(20, 4); ce.writeUInt16LE(20, 6); ce.writeUInt16LE(0x0800, 8);
      ce.writeUInt16LE(0, 12); ce.writeUInt16LE(0x21, 14); ce.writeUInt32LE(c, 16); ce.writeUInt32LE(data.length, 20); ce.writeUInt32LE(data.length, 24); ce.writeUInt16LE(n.length, 28); ce.writeUInt32LE(off, 42);
      parts.push(h, n, data); central.push(ce, n); off += 30 + n.length + data.length;
    }
    const cd = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
    return Buffer.concat([...parts, cd, end]);
  };
  mkdirSync(join(out, 'claude-ai'), { recursive: true });
  for (const r of rows) writeFileSync(join(out, 'claude-ai', `${r.name}.zip`), zip(r.files.map(f => [`${r.name}/${f}`, readFileSync(join(src, r.name, f))])));
  console.log(`claude.ai upload zips: ${rows.map(r => `claude-ai/${r.name}.zip`).join(', ')}`);
}
