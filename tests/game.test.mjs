import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Game, GameError } from '../dist/game.js';

const roster = [
  { id: 'p', name: 'Fantom', role: 'phantom' },
  { id: 'd', name: 'Detektiv', role: 'detective' },
];
function completeMap() {
  const nodes = Array.from({ length: 8 }, (_, i) => ({ id: i + 1 }));
  const edges = nodes.flatMap(a => nodes.filter(b => b.id > a.id).map(b => ({ from: a.id, to: b.id, type: 'foot' })));
  return { id: 'test-map', nodes, edges };
}
function create(options = {}) {
  return new Game({ id: 'test', map: completeMap(), players: roster, mode: 'quick', now: 0, ...options });
}
function started(options = {}, detective = 7, phantom = 1) {
  const game = create(options);
  game.place('d', detective, 0);
  game.place('p', phantom, 0);
  return game;
}
const move = (...targets) => ({ size: targets.length, steps: targets.map(to => ({ to, type: 'foot' })) });
const player = (game, id, viewer = id) => game.view(viewer).players.find(p => p.id === id);
const code = expected => error => error instanceof GameError && error.code === expected;

test('rozmístění: detektivové první, Fantom poslední; časovač až po rozmístění', () => {
  const game = create();
  assert.equal(game.view('p').deadline, null);
  assert.throws(() => game.place('p', 1, 0), code('NOT_YOUR_TURN'));
  game.place('d', 7, 0);
  assert.throws(() => game.place('p', 7, 0), code('OCCUPIED_START'));
  assert.throws(() => game.place('p', 40, 0), code('UNKNOWN_STATION'));
  game.place('p', 1, 100);
  assert.equal(game.view('d').activePlayerId, 'p');
  assert.equal(game.view('d').deadline, 300100);
  assert.equal(player(game, 'p', 'd').position, 1);
  assert.deepEqual(game.view('d').lastReveal, { station: 1, turn: 0 });
});

test('detektivové mohou začít na stejném místě, zůstává pevné pořadí', () => {
  const game = create({ players: [...roster, { id: 'e', name: 'Eva', role: 'detective' }] });
  game.place('d', 7, 0);
  game.place('e', 7, 0);
  game.place('p', 1, 0);
  game.move('p', move(2), 1);
  game.move('d', move(8), 2);
  assert.equal(game.view('e').activePlayerId, 'e');
});

test('neplatná poslední část vícetahu nezmění polohu, historii ani zásoby', () => {
  const game = started();
  const before = game.view('p');
  assert.throws(() => game.move('p', move(2, 99), 1), code('NO_CONNECTION'));
  assert.deepEqual(game.view('p'), before);
  assert.throws(() => game.move('p', { size: 3, steps: [{ to: 2, type: 'foot' }] }, 1), code('INVALID_MOVE_LENGTH'));
  assert.deepEqual(game.view('p'), before);
  assert.throws(() => game.move('p', { size: 1, steps: [{ to: 2, type: 'plane' }] }, 1), code('INVALID_STEP'));
  assert.throws(() => game.move('d', move(8), 1), code('NOT_YOUR_TURN'));
});

test('smíšená doprava a návrat: dvojtah i trojtah jsou jeden odehraný tah', () => {
  const map = completeMap();
  map.edges.push({ from: 2, to: 3, type: 'tram' }, { from: 3, to: 1, type: 'boat' });
  const game = started({ map });
  game.move('p', { size: 3, steps: [{ to: 2, type: 'foot' }, { to: 3, type: 'tram' }, { to: 1, type: 'boat' }] }, 1);
  assert.equal(game.view('p').phantomMoves, 1);
  assert.equal(player(game, 'p').triples, 1);
  assert.equal(player(game, 'p').position, 1);
  const event = game.view('d').history.at(-1);
  assert.deepEqual(event.transports, ['foot', 'tram', 'boat']);
  assert.equal('steps' in event, false);
});

test('každý hráč má přesně dva dvojtahy a dva trojtahy', () => {
  for (const actor of ['p', 'd']) {
    const game = started();
    let time = 0, pTarget = 2, dTarget = 8;
    function otherTurn() {
      if (actor === 'p') { game.move('d', move(dTarget), ++time); dTarget = dTarget === 8 ? 7 : 8; }
      else { game.move('p', move(pTarget), ++time); pTarget = pTarget === 2 ? 1 : 2; }
    }
    if (actor === 'd') otherTurn();
    const start = actor === 'p' ? 1 : 7, other = actor === 'p' ? 3 : 6, third = actor === 'p' ? 4 : 5;
    for (let i = 0; i < 2; i++) { game.move(actor, move(other, start), ++time); otherTurn(); }
    assert.throws(() => game.move(actor, move(other, start), ++time), code('NO_DOUBLE_MOVES'));
    for (let i = 0; i < 2; i++) { game.move(actor, move(other, third, start), ++time); otherTurn(); }
    assert.throws(() => game.move(actor, move(other, third, start), ++time), code('NO_TRIPLE_MOVES'));
    assert.equal(player(game, actor).doubles, 0);
    assert.equal(player(game, actor).triples, 0);
  }
});

test('detektiv přes Fantoma projede bez chycení; chycení je jen v cíli tahu', () => {
  const game = started({}, 4, 1);
  game.move('p', move(2), 1);
  game.move('d', move(2, 3, 4), 2);
  assert.equal(game.view('d').phase, 'playing');
  game.move('p', move(1), 3);
  game.move('d', move(3, 1), 4);
  assert.deepEqual(game.view('d').result, { winner: 'detectives', reason: 'capture' });
});

test('Fantomův kontakt s detektivem v mezikroku znamená prohru na místě kontaktu', () => {
  const game = started({}, 2, 1);
  game.move('p', move(2, 3), 1);
  assert.deepEqual(game.view('p').result, { winner: 'detectives', reason: 'capture' });
  assert.equal(player(game, 'p').position, 2);
  assert.deepEqual(game.view('d').history.find(e => e.kind === 'move').steps, [{ to: 2, type: 'foot' }]);
});

test('Fantom bez volného souseda prohraje na začátku tahu', () => {
  const map = { id: 'trap', nodes: [1,2,3,4].map(id => ({ id })), edges: [
    { from: 1, to: 2, type: 'foot' }, { from: 2, to: 3, type: 'foot' },
    { from: 4, to: 1, type: 'foot' },
  ] };
  const game = started({ map }, 4, 1);
  game.move('p', move(2), 1);
  game.move('d', move(1), 2);
  // Ještě má volné stanoviště 3.
  assert.equal(game.view('d').phase, 'playing');
  game.move('p', move(3), 3);
  game.move('d', move(2), 4);
  assert.deepEqual(game.view('d').result, { winner: 'detectives', reason: 'blocked' });
  assert.equal(game.view('d').deadline, null);
});

test('zablokování se kontroluje i při prvním tahu po rozmístění', () => {
  const map = { id: 'trap', nodes: [{ id: 1 }, { id: 2 }], edges: [{ from: 1, to: 2, type: 'foot' }] };
  const game = started({ map }, 2, 1);
  assert.deepEqual(game.view('d').result, { winner: 'detectives', reason: 'blocked' });
});

test('21. skutečně odehraný Fantomův tah okamžitě vítězí', () => {
  const game = started();
  let time = 0;
  for (let turn = 1; turn <= 21; turn++) {
    game.move('p', move(turn % 2 ? 2 : 1), ++time);
    if (turn < 21) game.move('d', move(turn % 2 ? 8 : 7), ++time);
  }
  assert.equal(game.view('d').phantomMoves, 21);
  assert.deepEqual(game.view('d').result, { winner: 'phantom', reason: 'escaped' });
  assert.equal(game.view('d').history.filter(e => e.kind === 'move' && e.playerId === 'p' && e.steps).length, 21);
  assert.throws(() => game.move('d', move(8), ++time), code('NOT_PLAYING'));
});

test('časový limit obou režimů a přesná hranice vypršení', () => {
  for (const [mode, duration] of [['quick', 300000], ['relaxed', 900000]]) {
    const game = started({ mode });
    assert.equal(game.view('p').deadline, duration);
    assert.equal(game.expireTurn(duration - 1), false);
    assert.equal(game.expireTurn(duration), true);
    assert.equal(game.expireTurn(duration), false);
    assert.equal(game.view('d').activePlayerId, 'd');
    assert.equal(game.view('d').deadline, duration * 2);
    assert.equal(game.view('p').phantomTurns, 1);
    assert.equal(game.view('p').phantomMoves, 0);
    assert.equal(player(game, 'p').doubles, 2);
  }
});

test('pozdní příkaz se neprovede, ale autoritativně přeskočí vypršelý tah', () => {
  const game = started();
  assert.throws(() => game.move('p', move(2), 300000), code('TURN_EXPIRED'));
  assert.equal(player(game, 'p').position, 1);
  assert.equal(game.view('d').activePlayerId, 'd');
  assert.equal(game.view('d').phantomMoves, 0);
});

test('čtvrtý tah odhalí i při vypršení; skip nepočítá výhru', () => {
  const game = started();
  let time = 1;
  game.move('p', move(2), time++);
  game.move('d', move(8), time++);
  time = game.view('p').deadline;
  game.expireTurn(time++);
  game.move('d', move(7), time++);
  game.move('p', move(1), time++);
  game.move('d', move(8), time++);
  time = game.view('p').deadline;
  game.expireTurn(time);
  assert.equal(game.view('d').phantomMoves, 2);
  assert.equal(game.view('d').phantomTurns, 4);
  assert.deepEqual(game.view('d').lastReveal, { station: 1, turn: 4 });
  assert.equal(player(game, 'p', 'd').position, 1);
});

test('odhalení ukazuje konec celého vícetahu, další pohyb polohu znovu skryje', () => {
  const game = started();
  let time = 0;
  for (let turn = 1; turn <= 3; turn++) {
    game.move('p', move(turn % 2 ? 2 : 1), ++time);
    game.move('d', move(turn % 2 ? 8 : 7), ++time);
  }
  game.move('p', move(3, 4, 5), ++time);
  assert.deepEqual(game.view('d').lastReveal, { station: 5, turn: 4 });
  assert.equal(player(game, 'p', 'd').position, 5);
  game.move('d', move(7), ++time);
  game.move('p', move(6), ++time);
  assert.equal(player(game, 'p', 'd').position, null);
  assert.deepEqual(game.view('d').lastReveal, { station: 5, turn: 4 });
});

test('dvě různé skryté polohy dávají detektivovi totožný celý JSON pohled', () => {
  const a = started(), b = started();
  a.move('p', move(2), 1);
  b.move('p', move(3), 1);
  assert.deepEqual(a.view('d'), b.view('d'));
  assert.notDeepEqual(a.view('p'), b.view('p'));
  assert.equal(player(a, 'p', 'd').position, null);
  assert.equal(a.view('d').legalSteps.length, 7);
  assert.throws(() => a.view('stranger'), code('UNKNOWN_PLAYER'));
  assert.equal(JSON.stringify(a).includes('"position"'), false);
});

test('změna vráceného pohledu, mapy ani původní mapy nemění stav partie', () => {
  const map = completeMap(), game = started({ map });
  const view = game.view('p');
  view.players[0].position = 99;
  view.history.length = 0;
  game.getMap().edges.length = 0;
  map.edges.length = 0;
  game.move('p', move(2), 1);
  assert.equal(player(game, 'p').position, 2);
  assert(game.view('p').history.length > 0);
});

test('odchody detektivů: další hráči pokračují, poslední odchod dává výhru Fantomovi', () => {
  const game = create({ players: [...roster, { id: 'e', name: 'Eva', role: 'detective' }] });
  game.place('d', 7, 0); game.place('e', 7, 0); game.place('p', 1, 0);
  game.move('p', move(2), 1);
  game.leave('d', 2);
  assert.equal(game.view('e').activePlayerId, 'e');
  assert.equal(game.view('e').deadline, 300002);
  game.leave('e', 3);
  assert.deepEqual(game.view('p').result, { winner: 'phantom', reason: 'detectives-left' });
});

test('Fantomův odchod ukončí hru a zpřístupní jeho historii', () => {
  const game = started();
  game.move('p', move(2), 1);
  game.leave('p', 2);
  assert.deepEqual(game.view('d').result, { winner: 'detectives', reason: 'phantom-left' });
  assert.equal(player(game, 'p', 'd').position, 2);
  assert.deepEqual(game.view('d').history.find(e => e.kind === 'move').steps, [{ to: 2, type: 'foot' }]);
});

test('odchod při rozmístění neponechá partii čekat na opuštěného hráče', () => {
  const game = create({ players: [...roster, { id: 'e', name: 'Eva', role: 'detective' }] });
  game.leave('d', 0);
  assert.equal(game.view('e').activePlayerId, 'e');
  game.place('e', 7, 0); game.place('p', 1, 0);
  assert.equal(game.view('p').phase, 'playing');
});

test('neplatné role, duplicitní identity a zpětný čas jsou odmítnuty', () => {
  assert.throws(() => create({ players: [roster[0], roster[0]] }), code('INVALID_PLAYER_ID'));
  assert.throws(() => create({ players: roster.map(p => ({ ...p, role: 'detective' })) }), code('INVALID_ROSTER'));
  const game = started();
  game.move('p', move(2), 10);
  assert.throws(() => game.move('d', move(8), 9), code('INVALID_TIME'));
});

test('integrace se skutečnou mapou v2: volitelná pole a dvojtah po síti', async () => {
  const map = JSON.parse(await readFile(new URL('../data/maps/river-city-v2.json', import.meta.url), 'utf8'));
  const game = started({ map }, 40, 1);
  game.move('p', move(5, 6), 1);
  assert.equal(player(game, 'p').position, 6);
  assert.equal(game.view('p').phantomMoves, 1);
  const stored = game.getMap();
  assert(stored.nodes.length >= 40);
  assert.equal(stored.nodes.find(n => n.id === 1).name, 'U Rozbité Lucerny');
  assert(stored.edges.some(e => Array.isArray(e.points) && e.points.length > 0));
});
