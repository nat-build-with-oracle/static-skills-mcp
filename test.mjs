// node test.mjs [site URL or folder]   default: docs (the local build); pass the Pages URL to test live
// Spawns mcp.mjs over real stdio and checks SEP-2640 as a host must: every file's sha256 and size,
// SKILL.md frontmatter vs the entry, directory reads, errors, cache hints; then the GET-only discovery index.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const SITE = process.argv[2] ?? 'docs';
const remote = /^https?:\/\//.test(SITE);
const base = remote ? SITE.replace(/\/?$/, '/') : SITE + '/';
const V = '2026-07-28';
const META = { 'io.modelcontextprotocol/protocolVersion': V, 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
const sha = b => 'sha256:' + createHash('sha256').update(b).digest('hex');
const ok = s => console.log('PASS', s);

const p = spawn('node', ['mcp.mjs', SITE], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '', id = 0; const wait = new Map();
p.stdout.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.get(m.id)?.(m); } });
const raw = (method, params) => new Promise(r => { wait.set(++id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const rpc = (method, params = {}) => raw(method, { ...params, _meta: META });
console.log('site:', SITE);
try {
  const d = (await rpc('server/discover')).result;
  assert.ok(d.supportedVersions.includes(V)); assert.ok(d.capabilities.resources);
  assert.deepEqual(d.capabilities.extensions['io.modelcontextprotocol/skills'], { directoryRead: true });
  ok(`server/discover: ${V}, skills extension with directoryRead`);

  const l = (await rpc('skills/list')).result;
  assert.equal(l.resultType, 'complete'); assert.equal(l.ttlMs, 300000); assert.equal(l.cacheScope, 'public');
  assert.equal(l.skills.length, readdirSync(new URL('./skills', import.meta.url)).length);  // one per skills/ folder
  ok(`skills/list: ${l.skills.map(s => s.frontmatter.name).join(', ')}; ttlMs ${l.ttlMs} ${l.cacheScope}`);

  let n = 0, bytes = 0;
  for (const s of l.skills) {
    const name = s.frontmatter.name;
    assert.equal(s.uri, `skill://${name}/SKILL.md`);
    const g = (await rpc('skills/get', { uri: s.uri })).result; assert.deepEqual(g.skill, s);
    for (const f of s.resources) {
      const r = (await rpc('resources/read', { uri: f.uri })).result.contents[0];
      const b = r.blob !== undefined ? Buffer.from(r.blob, 'base64') : Buffer.from(r.text, 'utf8');
      assert.equal(sha(b), f.digest, f.uri); assert.equal(b.length, f.size, f.uri);
      const disk = remote ? Buffer.from(await (await fetch(new URL(f.uri.replace('skill://', 'skills/'), base))).arrayBuffer()) : readFileSync(base + f.uri.replace('skill://', 'skills/'));
      assert.equal(sha(disk), f.digest, `${f.uri} vs the static file`);
      if (f.uri === s.uri) { const fm = b.toString().match(/^name:\s*(.+)$/m)[1].trim(); assert.equal(fm, name); }
      n++; bytes += b.length;
    }
  }
  ok(`skills/get + resources/read: ${n} files, ${bytes} bytes, every sha256 + size matches the entry AND the static file`);

  const dir = (await rpc('resources/directory/read', { uri: 'skill://thai-green-curry/references' })).result;
  assert.deepEqual(dir.resources.map(r => [r.name, r.mimeType ?? '']), [['paste.md', 'text/markdown'], ['sides', 'inode/directory']]);
  ok('resources/directory/read: references/ -> paste.md + sides/ (inode/directory)');

  // static API: each precomputed file must equal the live MCP result (minus _meta)
  const strip = o => { const { _meta, ...r } = o; return r; };
  const getJ = async path => JSON.parse(remote ? await (await fetch(new URL(path, base))).text() : readFileSync(base + path, 'utf8'));
  assert.deepEqual(await getJ('api/skills/list.json'), strip(l)); let napi = 1;
  for (const s of l.skills) { const nm = s.frontmatter.name; assert.deepEqual(await getJ(`api/skills/get/${nm}.json`), strip((await rpc('skills/get', { uri: s.uri })).result)); napi++; }
  for (const d of ['thai-green-curry', 'thai-green-curry/references', 'thai-green-curry/references/sides', 'sha256-verify/scripts', 'hello-static', 'static-mcp']) {
    assert.deepEqual(await getJ(`api/resources/directory/${d}.json`), strip((await rpc('resources/directory/read', { uri: `skill://${d}` })).result), d); napi++; }
  ok(`static api: ${napi} JSON files under api/ deep-equal the result objects the MCP server returns`);

  const tl = (await rpc('tools/list')).result.tools;
  assert.deepEqual(tl.map(t => t.name).sort(), ['skills_index', 'skills_read']); assert.ok(tl.every(t => t.annotations.readOnlyHint));
  const rd = (await rpc('tools/call', { name: 'skills_read', arguments: { skill: 'thai-green-curry', path: 'references/paste.md' } })).result;
  assert.match(rd.content[0].text, /Green curry paste/);
  const esc = (await rpc('tools/call', { name: 'skills_read', arguments: { skill: 'x', path: '../../files.json' } })).result;
  assert.equal(esc.isError, true);
  ok('tools/list: skills_index + skills_read, readOnlyHint; skills_read returns paste.md, refuses ../');

  const bad = await rpc('skills/get', { uri: 'skill://nope/SKILL.md' });
  assert.equal(bad.error.code, -32602); ok('skills/get unknown uri -> -32602');

} finally { p.kill(); }

{ // a connection picks its era on the first request, so the legacy handshake gets its own process
  const q = spawn('node', ['mcp.mjs', SITE], { stdio: ['pipe', 'pipe', 'inherit'] });
  const line = new Promise(r => q.stdout.once('data', c => r(JSON.parse(c.toString().split('\n')[0]))));
  q.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'old', version: '1' } } }) + '\n');
  const old = await line; q.kill();
  assert.equal(old.result.protocolVersion, '2025-11-25');
  assert.ok(old.result.capabilities.extensions?.['io.modelcontextprotocol/skills'] ?? old.result.capabilities.experimental, 'skills advertised to legacy clients');
  ok('legacy initialize 2025-11-25 on a fresh process: answers, skills advertised');
}

// GET-only layer: what npx skills add / any agent reads with no MCP at all
const getB = async path => remote ? Buffer.from(await (await fetch(new URL(path, base))).arrayBuffer()) : readFileSync(base + path);
const ix = JSON.parse(await getB('.well-known/agent-skills/index.json'));
assert.equal(ix.$schema, 'https://schemas.agentskills.io/discovery/0.2.0/schema.json');
for (const s of ix.skills) {
  const b = await getB(new URL(s.url, 'http://x/.well-known/agent-skills/').pathname.slice(1));
  assert.equal(sha(b), s.digest, s.name);
  if (s.type === 'archive') assert.ok(gunzipSync(b).subarray(0, 100).toString().startsWith('SKILL.md'), `${s.name}: SKILL.md first, at the root`);
}
ok(`.well-known/agent-skills/index.json: ${ix.skills.map(s => `${s.name} (${s.type})`).join(', ')}; every digest matches`);
console.log('ALL PASS');
