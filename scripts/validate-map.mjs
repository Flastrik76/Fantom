import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const map = JSON.parse(await readFile(new URL('../data/maps/river-city-v2.json', import.meta.url), 'utf8'));

assert(typeof map.id === 'string' && map.id.length > 0, 'Chybí ID mapy');
assert(Number.isFinite(map.width) && map.width > 0, 'Neplatná šířka mapy');
assert(Number.isFinite(map.height) && map.height > 0, 'Neplatná výška mapy');
assert(Array.isArray(map.nodes) && map.nodes.length > 0, 'Chybí stanoviště');
assert(Array.isArray(map.edges) && map.edges.length > 0, 'Chybí spoje');

const nodes = new Map();
let namedNodes = 0;
for (const node of map.nodes) {
  assert(Number.isInteger(node.id) && node.id > 0, 'Neplatné ID stanoviště');
  assert(!nodes.has(node.id), 'Duplicitní ID ' + node.id);
  assert(Number.isFinite(node.x) && node.x >= 0 && node.x <= map.width, 'Neplatné x u stanoviště ' + node.id);
  assert(Number.isFinite(node.y) && node.y >= 0 && node.y <= map.height, 'Neplatné y u stanoviště ' + node.id);
  if (node.name !== undefined) {
    assert(typeof node.name === 'string' && node.name.trim().length > 0, 'Neplatný název stanoviště ' + node.id);
    namedNodes++;
  }
  nodes.set(node.id, node);
}

const key = (a, b) => [Math.min(a, b), Math.max(a, b)].join('-');
const types = ['foot', 'tram', 'boat'];
const sets = Object.fromEntries(types.map(type => [type, new Set()]));
const adjacency = new Map(map.nodes.map(n => [n.id, []]));
let curvedEdges = 0;

for (const edge of map.edges) {
  assert(nodes.has(edge.from) && nodes.has(edge.to), 'Odkaz na neexistující stanoviště');
  assert(edge.from !== edge.to, 'Smyčka u stanoviště ' + edge.from);
  assert(types.includes(edge.type), 'Neznámá doprava: ' + edge.type);
  const id = key(edge.from, edge.to);
  assert(!sets[edge.type].has(id), 'Duplicitní spoj ' + id + ' (' + edge.type + ')');
  sets[edge.type].add(id);

  if (edge.points !== undefined) {
    assert(Array.isArray(edge.points), 'Neplatné pole points u spoje ' + id);
    if (edge.points.length > 0) curvedEdges++;
    for (const point of edge.points) {
      assert(point && typeof point === 'object', 'Neplatný bod trasy u spoje ' + id);
      assert(Number.isFinite(point.x) && point.x >= 0 && point.x <= map.width, 'Bod trasy mimo šířku mapy u spoje ' + id);
      assert(Number.isFinite(point.y) && point.y >= 0 && point.y <= map.height, 'Bod trasy mimo výšku mapy u spoje ' + id);
    }
  }

  adjacency.get(edge.from).push(edge.to);
  adjacency.get(edge.to).push(edge.from);
}

const seen = new Set([map.nodes[0].id]);
const queue = [...seen];
for (let i = 0; i < queue.length; i++) {
  for (const id of adjacency.get(queue[i])) {
    if (!seen.has(id)) {
      seen.add(id);
      queue.push(id);
    }
  }
}
assert.equal(seen.size, map.nodes.length, 'Nesouvislá síť: dosaženo ' + seen.size + ' z ' + map.nodes.length);

console.log(
  `OK (${map.id}, ${map.width}×${map.height}): ${nodes.size} stanovišť (${namedNodes} s názvem); ` +
  `pěší ${sets.foot.size}, tramvaj ${sets.tram.size}, loď ${sets.boat.size} (${curvedEdges} s body ohybu). Síť je souvislá.`
);
