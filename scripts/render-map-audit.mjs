import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const map = JSON.parse(await readFile(resolve(root, 'data/maps/river-city-v1.json'), 'utf8'));
const nodes = new Map(map.nodes.map(node => [node.id, node]));
const colors = { foot: '#28733b', tram: '#c82828', boat: '#007fba' };
const names = { foot: 'Pěšky', tram: 'Tramvaj', boat: 'Loď' };
const edges = map.edges.map(edge => {
  const a = nodes.get(edge.from), b = nodes.get(edge.to);
  const points = [[a.x, a.y], ...(edge.via ?? []), [b.x, b.y]];
  const color = edge.type === 'foot' && edge.review === 'user-confirmed' ? '#a020c0' : colors[edge.type];
  return '<polyline class="edge ' + edge.type + '" data-from="' + a.id + '" data-to="' + b.id +
    '" points="' + points.map(p => p.join(',')).join(' ') + '" fill="none" stroke="' + color +
    '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><title>' +
    names[edge.type] + ': ' + a.id + '–' + b.id + '</title></polyline>';
}).join('\n');
const labels = map.nodes.map(node =>
  '<g class="station" data-node="' + node.id + '" tabindex="0" role="button" aria-label="Stanoviště ' + node.id + '">' +
  '<circle cx="' + node.x + '" cy="' + node.y + '" r="11" fill="#fff8df" stroke="#34271d" stroke-width="1.2"/>' +
  '<text x="' + node.x + '" y="' + (node.y + 3.8) + '" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#19130f">' + node.id + '</text></g>'
).join('\n');
const image = '<image class="illustration" href="map-original.jpg" width="' + map.width + '" height="' + map.height + '"/>';
const openSvg = height => '<svg xmlns="http://www.w3.org/2000/svg" width="' + map.width + '" height="' + height +
  '" viewBox="0 0 ' + map.width + ' ' + height + '">';
const mapBody = image + '\n<g class="routes">' + edges + '</g>\n' + labels;
const legend =
  '<g transform="translate(0 ' + map.height + ')" font-family="Arial,sans-serif">' +
  '<rect width="1029" height="76" fill="#fff8e7"/>' +
  '<text x="16" y="23" font-size="15" fill="#28733b">Pěší: 88 spojů (zeleně podle kresby, fialově zadání 68–61)</text>' +
  '<text x="16" y="45" font-size="13">Tramvaj: červeně, 15 spojů · Loď: modře, 7 spojů · 70 stanovišť</text>' +
  '<text x="16" y="65" font-size="12">Pěší lomené čáry sledují cestu přibližně. Tramvaje a lodě jsou schematické. ID 40 vyřazeno – nebyl zde kruh.</text></g>';
await writeFile(resolve(root, 'assets/map-routes-audit.svg'),
  '<?xml version="1.0" encoding="UTF-8"?>\n' + openSvg(map.height + 76) + mapBody + legend + '</svg>\n', 'utf8');

// Číslování je stále samostatná vrstva nad nezměněným originálem.
const numberLabels = map.nodes.map(node => {
  const badge = [39, 44, 45].includes(node.id)
    ? '<circle cx="' + node.x + '" cy="' + node.y + '" r="11" fill="#fff4d7"/>\n' : '';
  return badge + '<text x="' + node.x + '" y="' + node.y +
    '" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#251d15" stroke="#fff4d7" stroke-width="0.8" paint-order="stroke">' + node.id + '</text>';
}).join('\n');
await writeFile(resolve(root, 'assets/map-numbered.svg'),
  '<?xml version="1.0" encoding="UTF-8"?>\n' + openSvg(map.height) + image + '\n' + numberLabels + '</svg>\n', 'utf8');

const html = '<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Fantom – mapa spojů</title><style>' +
  '*{box-sizing:border-box}body{margin:0;background:#f4efdf;color:#251d15;font:16px system-ui,sans-serif}' +
  'header{padding:16px 22px;background:#fffaf0;border-bottom:1px solid #d8ccb0}h1{font-size:22px;margin:0 0 8px}' +
  'p{margin:6px 0;font-size:14px}nav{display:flex;flex-wrap:wrap;align-items:center;gap:16px;margin:12px 0}' +
  'label,button{cursor:pointer}button{padding:7px 12px;border:1px solid #b4a888;border-radius:6px;background:white;color:inherit}' +
  '#details{min-height:26px;font-weight:600}.viewport{overflow:auto;padding:12px}.canvas{width:100%;min-width:650px;max-width:none}' +
  '.canvas svg{display:block;width:100%;height:auto}.edge{opacity:.85}.station{cursor:pointer;outline:none}' +
  '.station:hover circle,.station:focus circle{stroke:#b50078;stroke-width:3}' +
  'svg.selected .edge{opacity:.12}svg.selected .edge.active{opacity:1;stroke-width:5}' +
  '.station.active circle{fill:#ffe177;stroke:#762b00;stroke-width:2.5}' +
  '.hide-foot .foot,.hide-tram .tram,.hide-boat .boat{display:none}.muted .illustration{opacity:.35}' +
  '</style><header><h1>Fantom · mapa spojů</h1>' +
  '<p>70 stanovišť · 88 pěších spojů · 15 tramvajových · 7 lodních. Kliknutím na číslo se zvýrazní sousedé.</p>' +
  '<nav><label><input type="checkbox" data-layer="foot" checked> Pěšky</label>' +
  '<label><input type="checkbox" data-layer="tram"> Tramvaj</label>' +
  '<label><input type="checkbox" data-layer="boat"> Loď</label>' +
  '<label><input type="checkbox" id="muted"> Zesvětlit ilustraci</label>' +
  '<label>Zvětšení <input id="zoom" type="range" min="70" max="220" value="100" aria-label="Zvětšení mapy"></label>' +
  '<button id="clear" type="button">Zrušit výběr</button></nav>' +
  '<p>Zeleně: pěší cesty odvozené z kresby. Fialově: doplněná cesta 68–61 podle zadání. Číslo 40 bylo mimo kruh a je vyřazené.</p>' +
  '<p id="details" aria-live="polite">Vyber stanoviště pro zobrazení spojů.</p></header>' +
  '<main class="viewport"><div class="canvas">' + openSvg(map.height) + mapBody + '</svg></div></main>' +
  '<script>const edges=' + JSON.stringify(map.edges) + ';' +
  'const svg=document.querySelector("svg"),details=document.querySelector("#details");' +
  'const names={foot:"pěšky",tram:"tramvaj",boat:"loď"};' +
  'function visible(e){return document.querySelector("[data-layer="+e.type+"]").checked}' +
  'let selected=null;' +
  'function select(id){selected=id;svg.classList.toggle("selected",id!==null);' +
  'const nearby=edges.filter(e=>visible(e)&&(e.from===id||e.to===id));' +
  'const ids=new Set(nearby.map(e=>e.from===id?e.to:e.from));ids.add(id);' +
  'svg.querySelectorAll(".edge").forEach(el=>el.classList.toggle("active",Number(el.dataset.from)===id||Number(el.dataset.to)===id));' +
  'svg.querySelectorAll(".station").forEach(el=>el.classList.toggle("active",ids.has(Number(el.dataset.node))));' +
  'details.textContent=id===null?"Vyber stanoviště pro zobrazení spojů.":"Stanoviště "+id+": "+(nearby.map(e=>(e.from===id?e.to:e.from)+" ("+names[e.type]+")").join(", ")||"žádný spoj v zapnutých vrstvách");}' +
  'svg.addEventListener("click",event=>{const n=event.target.closest("[data-node]");if(n)select(Number(n.dataset.node))});' +
  'svg.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){const n=event.target.closest("[data-node]");if(n){event.preventDefault();select(Number(n.dataset.node))}}});' +
  'document.querySelectorAll("[data-layer]").forEach(input=>{function update(){svg.classList.toggle("hide-"+input.dataset.layer,!input.checked);select(selected)}input.addEventListener("change",update);update()});' +
  'document.querySelector("#muted").addEventListener("change",e=>svg.classList.toggle("muted",e.target.checked));' +
  'document.querySelector("#zoom").addEventListener("input",e=>document.querySelector(".canvas").style.width=e.target.value+"%");' +
  'document.querySelector("#clear").addEventListener("click",()=>select(null));</script></html>';
await writeFile(resolve(root, 'assets/map-review.html'), html, 'utf8');
console.log('Vykresleno: ' + map.nodes.length + ' stanovišť, ' + map.edges.length + ' spojů; SVG a interaktivní přehled.');
