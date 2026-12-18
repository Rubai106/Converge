// COURT + CORRECTION case creation, evidence filing/verification and
// case export — the product-completion pass. Before this, only HAGGLE
// cases could be created (COURT/CORRECTION were seeded demo only),
// evidence was read-only after creation, and there was no way to take
// the audited record out of the app. Spawns the real server against a
// scratch data file, like tests/case-creation.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedData } from '../server/store.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scratchDir = mkdtempSync(join(tmpdir(), 'converge-workflows-'));
const dataFile = join(scratchDir, 'converge.json');
writeFileSync(dataFile, JSON.stringify(seedData()));
const PORT = 3197;
const base = `http://localhost:${PORT}`;
let child; let token;

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${base}/api/status`); if (r.ok) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}
async function post(path, body) {
  return fetch(`${base}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Converge-Session': token },
    body: JSON.stringify(body),
  });
}
test.before(async () => {
  child = spawn('node', ['server/server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), CONVERGE_DATA_FILE: dataFile }, stdio: 'ignore' });
  await waitForServer();
  token = (await (await fetch(`${base}/api/session`, { method: 'POST' })).json()).token;
});
test.after(() => { child?.kill(); rmSync(scratchDir, { recursive: true, force: true }); });

let courtId;
test('COURT creation: readers + versions create a blind, non-demo case', async () => {
  const r = await post('/api/cases', {
    workflow: 'COURT', title: "Grandma's biryani — which version is canonical?",
    readers: 'Reader A, Reader B',
    versions: [
      { author: 'Amma', ingredients: { salt: 'a pinch', fat: 'ghee' } },
      { author: 'Khala', ingredients: { salt: '1 tsp', fat: 'mustard oil' } },
    ],
  });
  assert.equal(r.status, 201);
  const c = await r.json();
  courtId = c.id;
  assert.match(c.id, /^CRT-\d{3}$/);
  assert.equal(c.demo, false);
  assert.equal(c.state, 'DISCUSSION');
  assert.deepEqual(c.readers, ['Reader A', 'Reader B']);
  // Blindness: the creation response must not leak the mapping.
  assert.deepEqual(c.samples, [{ code: 'S1' }, { code: 'S2' }]);
  assert.equal(c.switchRoomSimulated, true);
  // Detail: conflicts computed, tally hidden until ratings complete.
  const d = await (await fetch(`${base}/api/cases/${c.id}`)).json();
  assert.equal(d.conflicts.length, 2);
  assert.equal(d.tally, null);
  assert.equal(d.ratingsExpected, 4);
});

test('COURT creation: invalid payloads 400 with field names', async () => {
  for (const [payload, pattern] of [
    [{ workflow: 'COURT', readers: ['A'], versions: [] }, /title/],
    [{ workflow: 'COURT', title: 'x', readers: [], versions: [] }, /readers/],
    [{ workflow: 'COURT', title: 'x', readers: ['A', 'A'], versions: [] }, /unique/],
    [{ workflow: 'COURT', title: 'x', readers: ['A'], versions: [{ author: 'A', ingredients: {} }] }, /ingredients/],
  ]) {
    const r = await post('/api/cases', payload);
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, pattern);
  }
});

let correctionId;
test('CORRECTION creation: transcript claims extracted, evidence starts Unverified', async () => {
  const r = await post('/api/cases', {
    workflow: 'CORRECTION', title: 'Episode 4 — correction review', guestName: 'Dr Rahman',
    transcript: 'We surveyed 120 sites in 2024. I think the river is beautiful.',
    evidence: [{ source: 'Survey report', note: 'Lists 118 sites.', status: 'Verified' }],
  });
  assert.equal(r.status, 201);
  const c = await r.json();
  correctionId = c.id;
  assert.match(c.id, /^COR-\d{3}$/);
  assert.equal(c.demo, false);
  assert.equal(c.state, 'INVESTIGATING');
  // Creator cannot self-verify evidence at filing time.
  assert.equal(c.evidence[0].status, 'Unverified');
  assert.ok(c.claims.length >= 1, 'numeric claim extracted');
  assert.ok(c.participants.some((p) => p.role === 'guest' && p.name === 'Dr Rahman'));
  const bad = await post('/api/cases', { workflow: 'CORRECTION', title: 'x', guestName: 'G' });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /transcript/);
});

test('evidence: file (Unverified, audited) then verify (audited, idempotent)', async () => {
  const r = await post(`/api/cases/${correctionId}/evidence`, { type: 'link', source: 'Journal page', note: 'Errata policy.' });
  assert.equal(r.status, 201);
  const item = await r.json();
  assert.equal(item.id, 'E2');
  assert.equal(item.status, 'Unverified');
  assert.ok(item.filedBy);
  const badType = await post(`/api/cases/${correctionId}/evidence`, { type: 'rumour', source: 'x' });
  assert.equal(badType.status, 400);
  const v = await post(`/api/cases/${correctionId}/evidence/E2/verify`, {});
  assert.equal(v.status, 200);
  const verified = await v.json();
  assert.equal(verified.status, 'Verified');
  assert.ok(verified.verifiedBy && verified.verifiedAt);
  const again = await post(`/api/cases/${correctionId}/evidence/E2/verify`, {});
  assert.equal((await again.json()).verifiedAt, verified.verifiedAt, 're-verify is a no-op');
  const missing = await post(`/api/cases/${correctionId}/evidence/E99/verify`, {});
  assert.equal(missing.status, 404);
  const d = await (await fetch(`${base}/api/cases/${correctionId}`)).json();
  const events = d.audit.map((a) => a.event);
  assert.ok(events.includes('evidence-filed') && events.includes('evidence-verified'));
});

test('export: JSON download, COURT blindness preserved, demo labelled', async () => {
  const r = await fetch(`${base}/api/cases/${courtId}/export`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition') || '', /attachment; filename="converge-CRT-/);
  const rec = await r.json();
  assert.equal(rec.case.id, courtId);
  assert.deepEqual(rec.case.samples, [{ code: 'S1' }, { code: 'S2' }], 'export must not leak blind mapping');
  assert.match(rec.note, /User-created/);
  const demo = await (await fetch(`${base}/api/cases/HAG-014/export`)).json();
  assert.match(demo.note, /fictional demo/);
  assert.equal((await fetch(`${base}/api/cases/NOPE-1/export`)).status, 404);
});

test('UI: creation entry points for all three workflows + evidence form exist', () => {
  const src = readFileSync(join(root, 'app/app.js'), 'utf8');
  for (const label of ['New supplier case', 'New recipe court', 'New correction case', 'File evidence', 'Export JSON']) {
    assert.ok(src.includes(label), `app.js should contain "${label}"`);
  }
});
