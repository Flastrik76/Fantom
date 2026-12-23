import { readFile } from 'node:fs/promises';
import { Game } from '../dist/game.js';

const map = JSON.parse(await readFile(new URL('../data/maps/river-city-v1.json', import.meta.url), 'utf8'));
const game = new Game({
  id: 'ukazka', map, mode: 'quick', now: 0,
  players: [
    { id: 'fantom', name: 'Fantom', role: 'phantom' },
    { id: 'detektiv', name: 'Detektiv', role: 'detective' },
  ],
});
game.place('detektiv', 65, 0);
game.place('fantom', 35, 0);
game.move('fantom', { size: 2, steps: [{ to: 44, type: 'foot' }, { to: 37, type: 'foot' }] }, 1000);
const privateView = game.view('fantom');
const detectiveView = game.view('detektiv');
console.log('Ukázka serverového jádra – skutečná mapa Fantom');
console.log('Fantom použil dvojtah přes most: 35 → 44 → 37.');
console.log('Jeho soukromý pohled: ' + privateView.players.find(p => p.id === 'fantom').position);
console.log('Poloha v detektivově pohledu: ' + detectiveView.players.find(p => p.id === 'fantom').position + ' (skrytá)');
console.log('Veřejná historie posledního tahu:');
console.log(JSON.stringify(detectiveView.history.at(-1), null, 2));
console.log('Odehrané Fantomovy tahy: ' + detectiveView.phantomMoves);
console.log('Nyní hraje: ' + detectiveView.activePlayerId);
