import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../dist/server.js';

test('HTTP: dvě identity, lobby, tajný tah, revize, timeout a statická ochrana', async t => {
  let now = 1000;
  const server = await createApp(() => now);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(token, action, extra = {}) {
    const response = await fetch(base + (action ? '/api/action' : '/api/state'), {
      method: action ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(action ? { body: JSON.stringify({ action, ...extra }) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await request()).status, 401);
  const f = (await request(null, 'create', { name: 'F', mode: 'quick' })).body.token;
  let state = (await request(f)).body;
  assert.match(state.code, /^[A-HJ-NP-Z2-9]{4}$/);
  const d = (await request(null, 'join', { name: 'D', code: state.code })).body.token;
  async function act(token, action, extra = {}) {
    const view = (await request(token)).body;
    return request(token, action, { revision: view.revision, ...extra });
  }
  assert.equal((await act(f, 'role', { role: 'phantom' })).status, 200);
  await act(f, 'lock');
  await act(d, 'role', { role: 'phantom' });
  assert.equal((await act(d, 'lock')).body.error, 'PHANTOM_TAKEN');
  await act(d, 'role', { role: 'detective' });
  await act(d, 'lock');
  assert.equal((await act(f, 'role', { role: 'detective' })).body.error, 'ROLE_LOCKED');
  assert.equal((await act(d, 'start')).body.error, 'HOST_ONLY');
  assert.equal((await act(f, 'start')).body.game.phase, 'placement');
  await act(d, 'place', { station: 40 });
  await act(f, 'place', { station: 1 });
  state = (await request(f)).body;
  assert.equal((await act(d, 'move', { playerId: state.selfId, move: { size: 1, steps: [{ to: 5, type: 'foot' }] } })).body.error, 'NOT_YOUR_TURN');
  const moved = await request(f, 'move', { revision: state.revision, move: { size: 2, steps: [{ to: 5, type: 'foot' }, { to: 6, type: 'foot' }] } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.game.players[0].position, 6);
  const detective = (await request(d)).body;
  assert.equal(detective.game.players[0].position, null);
  assert.equal('steps' in detective.game.history.at(-1), false);
  assert.equal('from' in detective.game.history.at(-1), false);
  assert.equal((await request(f, 'move', { revision: state.revision })).body.error, 'STALE_STATE');
  now += 300001;
  const expired = (await request(d)).body;
  assert.equal(expired.game.history.at(-1).kind, 'timeout');
  assert.equal(expired.game.activePlayerId, state.selfId);
  for (const path of ['/src/game.ts', '/data/maps/river-city-v1.json', '/data/maps/river-city-v2.json', '/map.jpg', '/dist/server.js', '/package.json']) assert.equal((await fetch(base + path)).status, 404);
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/manifest.json')).status, 200);
  assert.equal((await fetch(base + '/sw.js')).status, 200);
  assert.equal((await fetch(base + '/icon.svg')).status, 200);
  assert.equal((await fetch(base + '/map-night.jpg')).status, 200);
  const mapRes = await (await fetch(base + '/api/map')).json();
  assert.equal(mapRes.id, 'river-city-v2');
  assert.equal((await fetch(base + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' })).status, 400);
  await act(f, 'leave');
  const finished = (await request(d)).body.game;
  assert.equal(finished.result.reason, 'phantom-left');
  assert.equal(finished.history.find(e => e.kind === 'move').steps.at(-1).to, 6);
  assert.equal((await act(d, 'replay')).body.error, 'HOST_ONLY');
  const replay = (await act(f, 'replay')).body;
  assert.equal(replay.code, state.code);
  assert.equal(replay.game.phase, 'placement');
  assert.equal(replay.game.players.every(player => player.position === null), true);
  assert.equal(replay.game.players.every(player => player.doubles === 2 && player.triples === 2), true);
  assert.deepEqual(replay.game.history, []);
});
