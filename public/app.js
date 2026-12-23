const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const names = { foot: 'Pěšky', tram: 'Autobus', boat: 'Loď' };
const errors = {
  UNAUTHORIZED: 'Přihlášení vypršelo. Založ nebo zvol novou partii.',
  STALE_STATE: 'Partie se mezitím změnila. Zvol tah znovu.',
  INVALID_ROSTER: 'Potřebujete jednoho Fantoma a 1–4 detektivy.',
  ROLES_NOT_LOCKED: 'Všichni hráči musí potvrdit svou roli.',
  PHANTOM_TAKEN: 'Role Fantoma už je obsazená jiným hráčem.',
  DETECTIVES_FULL: 'Všechna místa detektivů (4) už jsou obsazená.',
  ROOM_UNAVAILABLE: 'Partie neexistuje, je plná nebo již začala.',
  OCCUPIED_START: 'Na tomto místě stojí detektiv.',
  INVALID_NAME: 'Vyplň své jméno.',
  NOT_YOUR_TURN: 'Nyní hraje někdo jiný.',
};

let token = localStorage.getItem('fantom-token');
let state = null;
let map = null;
let route = [];
let size = 1;
let transport = 'foot';
let station = null;
let busy = false;
let offset = 0;
let activeTab = 'map';

// Stabilní SVG reference a mapy prvků
let svgEl = null;
let viewportEl = null;
let nodeById = new Map();
let nodeEls = new Map();
let edgeEls = [];
let boardInitialized = false;

// Stav pan & zoomu v souřadnicích viewBoxu mapy
const view = { scale: 1, tx: 0, ty: 0, minScale: 1, maxScale: 4 };
const pointers = new Map();
let dragMoved = false;
let panStart = null;
let pinchStart = null;

function edgeKey(a, b, type) {
  return `${Math.min(a, b)}-${Math.max(a, b)}-${type}`;
}

function stationLabel(id) {
  return String(id);
}

// Převod bodů na plynulou Catmull-Rom -> Cubic Bézier SVG cestu
function buildEdgePath(fromNode, toNode, extraPoints) {
  const pts = [
    { x: fromNode.x, y: fromNode.y },
    ...(Array.isArray(extraPoints) ? extraPoints : []),
    { x: toNode.x, y: toNode.y },
  ];
  if (pts.length === 2) {
    return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  }
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function clampView() {
  if (!map) return;
  view.scale = Math.max(view.minScale, Math.min(view.maxScale, view.scale));
  const minTx = map.width * (1 - view.scale);
  const minTy = map.height * (1 - view.scale);
  view.tx = Math.max(minTx, Math.min(0, view.tx));
  view.ty = Math.max(minTy, Math.min(0, view.ty));
}

function applyTransform() {
  if (!viewportEl) return;
  clampView();
  viewportEl.setAttribute(
    'transform',
    `translate(${view.tx.toFixed(2)} ${view.ty.toFixed(2)}) scale(${view.scale.toFixed(4)})`
  );
}

function clientToSvg(clientX, clientY) {
  const rect = svgEl.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * map.width,
    y: ((clientY - rect.top) / rect.height) * map.height,
  };
}

function zoomAt(factor, svgX, svgY) {
  const oldScale = view.scale;
  const nextScale = Math.max(view.minScale, Math.min(view.maxScale, oldScale * factor));
  const ratio = nextScale / oldScale;
  view.tx = svgX - (svgX - view.tx) * ratio;
  view.ty = svgY - (svgY - view.ty) * ratio;
  view.scale = nextScale;
  applyTransform();
}

function resetView() {
  view.scale = 1;
  view.tx = 0;
  view.ty = 0;
  applyTransform();
}

function centerOnNode(nodeId, targetScale = 2.1) {
  const node = nodeById.get(nodeId);
  if (!node || !map) return;
  view.scale = Math.max(view.minScale, Math.min(view.maxScale, targetScale));
  view.tx = map.width / 2 - node.x * view.scale;
  view.ty = map.height / 2 - node.y * view.scale;
  applyTransform();
}

function focusMe() {
  const g = state?.game;
  if (!g) {
    resetView();
    return;
  }
  const me = g.players.find(p => p.id === state.selfId);
  const targetId = route.at(-1)?.to ?? me?.position ?? station ?? g.lastReveal?.station;
  if (targetId != null) {
    centerOnNode(targetId, Math.max(view.scale, 2.0));
  } else {
    resetView();
  }
}

function bindPanZoom(svg) {
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const pt = clientToSvg(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    zoomAt(factor, pt.x, pt.y);
  }, { passive: false });

  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragMoved = false;
      panStart = { clientX: e.clientX, clientY: e.clientY, tx: view.tx, ty: view.ty };
      pinchStart = null;
    } else if (pointers.size === 2) {
      dragMoved = true;
      try { svg.setPointerCapture(e.pointerId); } catch {}
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const mid = clientToSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchStart = {
        dist,
        scale: view.scale,
        worldX: (mid.x - view.tx) / view.scale,
        worldY: (mid.y - view.ty) / view.scale,
      };
      panStart = null;
    }
  });

  svg.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2 && pinchStart) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const mid = clientToSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      view.scale = Math.max(view.minScale, Math.min(view.maxScale, pinchStart.scale * (dist / pinchStart.dist)));
      view.tx = mid.x - pinchStart.worldX * view.scale;
      view.ty = mid.y - pinchStart.worldY * view.scale;
      applyTransform();
      return;
    }

    if (pointers.size === 1 && panStart) {
      const dxClient = e.clientX - panStart.clientX;
      const dyClient = e.clientY - panStart.clientY;
      if (!dragMoved && Math.hypot(dxClient, dyClient) > 10) {
        dragMoved = true;
        try { svg.setPointerCapture(e.pointerId); } catch {}
      }
      if (dragMoved) {
        const rect = svg.getBoundingClientRect();
        view.tx = panStart.tx + (dxClient / rect.width) * map.width;
        view.ty = panStart.ty + (dyClient / rect.height) * map.height;
        applyTransform();
      }
    }
  });

  const endPointer = e => {
    if (svg.hasPointerCapture?.(e.pointerId)) {
      try { svg.releasePointerCapture(e.pointerId); } catch {}
    }
    pointers.delete(e.pointerId);
    if (pointers.size === 1) {
      const [remaining] = [...pointers.values()];
      panStart = { clientX: remaining.x, clientY: remaining.y, tx: view.tx, ty: view.ty };
      pinchStart = null;
    } else if (pointers.size === 0) {
      panStart = null;
      pinchStart = null;
    }
  };
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);
}

function handleNodeClick(nodeId) {
  if (dragMoved) return;

  const g = state?.game;
  if (!g || g.activePlayerId !== state.selfId) return;
  if (g.phase === 'placement') {
    station = nodeId;
    render();
    return;
  }
  if (g.phase === 'playing') {
    const available = options();
    const step = available.find(s => s.to === nodeId);
    if (step) {
      route.push(step);
      render();
    }
  }
}

function initBoard() {
  if (boardInitialized || !map) return;
  boardInitialized = true;
  nodeById = new Map(map.nodes.map(n => [n.id, n]));
  nodeEls = new Map();
  edgeEls = [];

  svgEl = document.createElementNS(NS, 'svg');
  svgEl.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
  svgEl.setAttribute('role', 'img');
  svgEl.setAttribute('aria-label', 'Herní mapa města');

  viewportEl = document.createElementNS(NS, 'g');
  viewportEl.setAttribute('id', 'viewport');

  const img = document.createElementNS(NS, 'image');
  img.setAttribute('href', '/map-night.jpg');
  img.setAttribute('width', map.width);
  img.setAttribute('height', map.height);
  viewportEl.append(img);

  const edgesLayer = document.createElementNS(NS, 'g');
  edgesLayer.setAttribute('class', 'edges-layer');

  for (const edge of map.edges) {
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) continue;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', buildEdgePath(fromNode, toNode, edge.points));
    path.setAttribute('class', `edge edge-${edge.type}`);
    edgesLayer.append(path);
    edgeEls.push({ edge, key: edgeKey(edge.from, edge.to, edge.type), el: path });
  }
  viewportEl.append(edgesLayer);

  const nodesLayer = document.createElementNS(NS, 'g');
  nodesLayer.setAttribute('class', 'nodes-layer');

  for (const n of map.nodes) {
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('class', 'node');

    const hit = document.createElementNS(NS, 'circle');
    hit.setAttribute('class', 'hit');
    hit.setAttribute('cx', n.x);
    hit.setAttribute('cy', n.y);
    hit.setAttribute('r', '36');

    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('class', 'dot');
    dot.setAttribute('cx', n.x);
    dot.setAttribute('cy', n.y);
    dot.setAttribute('r', '18');

    const text = document.createElementNS(NS, 'text');
    text.setAttribute('x', n.x);
    text.setAttribute('y', n.y);
    text.textContent = n.id;

    const title = document.createElementNS(NS, 'title');
    title.textContent = stationLabel(n.id);

    group.append(hit, dot, text, title);
    group.addEventListener('click', () => handleNodeClick(n.id));

    nodesLayer.append(group);
    nodeEls.set(n.id, { group, title, node: n });
  }
  viewportEl.append(nodesLayer);

  svgEl.append(viewportEl);
  $('board').replaceChildren(svgEl);
  bindPanZoom(svgEl);
  applyTransform();
}

function updateBoard() {
  if (!boardInitialized) initBoard();
  if (!boardInitialized) return;

  const g = state?.game;
  const me = g?.players.find(p => p.id === state.selfId);
  const available = options();
  const availableTargets = new Set(available.map(s => s.to));
  const currentOrigin = route.at(-1)?.to ?? me?.position ?? null;

  const routeEdgeKeys = new Set();
  if (me?.position != null && route.length > 0) {
    let prev = me.position;
    for (const step of route) {
      routeEdgeKeys.add(edgeKey(prev, step.to, step.type));
      prev = step.to;
    }
  }

  const availableEdgeKeys = new Set();
  if (currentOrigin != null) {
    for (const step of available) {
      availableEdgeKeys.add(edgeKey(currentOrigin, step.to, step.type));
    }
  }

  for (const item of edgeEls) {
    const classes = ['edge', `edge-${item.edge.type}`];
    if (routeEdgeKeys.has(item.key)) classes.push('edge-route');
    else if (availableEdgeKeys.has(item.key)) classes.push('edge-available');
    else if (g?.phase === 'playing' && g.activePlayerId === state.selfId && item.edge.type === transport) {
      classes.push('edge-mode');
    }
    item.el.setAttribute('class', classes.join(' '));
  }

  const chosenNodes = new Set(route.map(s => s.to));
  const isMyPlacement = g?.phase === 'placement' && g.activePlayerId === state.selfId;

  for (const [id, entry] of nodeEls.entries()) {
    const playersHere = g?.players.filter(p => p.active && p.position === id) ?? [];
    const classes = ['node'];
    if (availableTargets.has(id)) classes.push('available');
    if (chosenNodes.has(id) || station === id) classes.push('chosen');
    if (playersHere.some(p => p.role === 'detective')) classes.push('detective');
    if (playersHere.some(p => p.role === 'phantom')) classes.push('phantom');
    if (me?.active && me.position === id) classes.push('self');
    if (g?.lastReveal?.station === id && !playersHere.some(p => p.role === 'phantom')) classes.push('last-reveal');
    if (isMyPlacement && !playersHere.some(p => p.role === 'detective' && me?.role === 'phantom')) {
      classes.push('placeable');
    }

    entry.group.setAttribute('class', classes.join(' '));
    const who = playersHere.length ? ` · ${playersHere.map(p => p.name).join(', ')}` : '';
    entry.title.textContent = `Stanoviště ${stationLabel(id)}${who}`;
  }
}

async function api(action, extra = {}) {
  const response = await fetch(action ? '/api/action' : '/api/state', {
    method: action ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(action ? { body: JSON.stringify({ action, revision: state?.revision, ...extra }) } : {}),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      resetSession();
    }
    throw Error(errors[data.error] ?? `Požadavek odmítnut: ${data.error}`);
  }
  return data;
}

async function refresh() {
  if (!token) return;
  try {
    const next = await api();
    offset = next.serverTime - Date.now();
    if (next.revision !== state?.revision) {
      route = [];
      station = null;
    }
    state = next;
    render();
  } catch (e) {
    $('error').textContent = e.message;
  }
}

function resetSession() {
  token = null;
  state = null;
  route = [];
  station = null;
  localStorage.removeItem('fantom-token');
  $('welcome').hidden = false;
  $('room').hidden = true;
  $('error').textContent = '';
  document.title = 'Fantom · honička po městě';
}

async function act(action, extra = {}) {
  if (busy) return;
  busy = true;
  $('error').textContent = '';
  try {
    const data = await api(action, extra);
    if (data.token) {
      token = data.token;
      localStorage.setItem('fantom-token', token);
      if (location.search) history.replaceState(null, '', location.pathname);
    }
    route = [];
    station = null;
    await refresh();
  } catch (e) {
    $('error').textContent = e.message;
    await refresh();
  } finally {
    busy = false;
  }
}

function button(label, fn, disabled = false, extraClass = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.disabled = disabled;
  if (extraClass) b.className = extraClass;
  b.onclick = fn;
  return b;
}

function options() {
  const g = state?.game;
  if (!g || g.activePlayerId !== state.selfId || g.phase !== 'playing' || route.length >= size) return [];
  const me = g.players.find(p => p.id === state.selfId);
  const from = route.at(-1)?.to ?? me.position;
  return map.edges
    .filter(e => e.type === transport && (e.from === from || e.to === from))
    .map(e => ({ to: e.from === from ? e.to : e.from, type: e.type }))
    .filter(s => me.role !== 'phantom' || !g.players.some(p => p.active && p.role === 'detective' && p.position === s.to));
}

function renderLobby(me) {
  $('invite-code').textContent = state.code;

  const members = state.members;
  const phantomOwner = members.find(p => p.id !== me.id && p.locked && p.role === 'phantom');
  const lockedDetectives = members.filter(p => p.id !== me.id && p.locked && p.role === 'detective').length;
  const phantomTaken = Boolean(phantomOwner);
  const detectivesFull = lockedDetectives >= 4;

  // Karty pro výběr role
  const rolesBox = $('lobby-roles');
  rolesBox.replaceChildren();

  const makeRoleCard = ({ role, title, desc, disabled, badgeText }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `role-choice ${role}${me.role === role ? ' selected' : ''}${disabled ? ' taken' : ''}`;
    btn.disabled = me.locked || disabled;
    btn.onclick = () => act('role', { role });

    const head = document.createElement('strong');
    head.textContent = title;
    const sub = document.createElement('span');
    sub.className = 'role-desc';
    sub.textContent = desc;
    btn.append(head, sub);

    if (badgeText) {
      const badge = document.createElement('span');
      badge.className = 'role-badge';
      badge.textContent = badgeText;
      btn.append(badge);
    }
    return btn;
  };

  rolesBox.append(
    makeRoleCard({
      role: 'phantom',
      title: 'Fantom',
      desc: 'Utíkáš nočním městem v utajení.',
      disabled: phantomTaken,
      badgeText: phantomTaken
        ? `Obsadil ${phantomOwner.name}`
        : me.role === 'phantom' ? (me.locked ? '✓ Potvrzeno' : 'Vybráno') : '',
    }),
    makeRoleCard({
      role: 'detective',
      title: 'Detektiv',
      desc: 'Spolupracuješ na dopadení Fantoma.',
      disabled: detectivesFull,
      badgeText: detectivesFull
        ? 'Obsazeno (4/4)'
        : me.role === 'detective' ? (me.locked ? '✓ Potvrzeno' : 'Vybráno') : '',
    }),
  );

  // Tlačítko pro potvrzení role
  const lockArea = $('lobby-lock-area');
  lockArea.replaceChildren();
  if (me.locked) {
    const ok = document.createElement('p');
    ok.className = 'ready-banner';
    ok.textContent = `✓ Jsi připraven jako ${me.role === 'phantom' ? 'Fantom' : 'Detektiv'}.`;
    lockArea.append(ok);
  } else {
    const blockedChoice = (me.role === 'phantom' && phantomTaken) || (me.role === 'detective' && detectivesFull);
    const label = blockedChoice
      ? 'Zvol volnou roli výše'
      : `Potvrdit roli: ${me.role === 'phantom' ? 'Fantom' : 'Detektiv'}`;
    lockArea.append(button(label, () => act('lock'), blockedChoice, 'btn-full'));
  }

  // Seznam hráčů v čekárně
  const playersBox = $('lobby-players');
  playersBox.replaceChildren();
  for (const p of members) {
    const row = document.createElement('div');
    row.className = `player ${p.role}${p.id === state.selfId ? ' is-self' : ''}`;
    const strong = document.createElement('strong');
    strong.textContent = `${p.id === state.selfId ? 'Ty · ' : ''}${p.name}`;
    const sub = document.createElement('small');
    const roleLabel = p.role === 'phantom' ? 'Fantom' : 'Detektiv';
    const hostTag = p.id === state.hostId ? ' · zakladatel' : '';
    sub.textContent = `${roleLabel}${hostTag} · ${p.locked ? '✓ připraven' : 'vybírá roli…'}`;
    row.append(strong, sub);
    playersBox.append(row);
  }

  // Tlačítko startu pro zakladatele s vysvětlením, co chybí
  const startArea = $('lobby-start-area');
  startArea.replaceChildren();

  const unlocked = members.filter(p => !p.locked);
  const phantoms = members.filter(p => p.role === 'phantom').length;
  const detectives = members.filter(p => p.role === 'detective').length;

  let startReason = '';
  if (members.length < 2) startReason = 'Čeká se alespoň na 2 hráče.';
  else if (unlocked.length > 0) startReason = `Čeká se na potvrzení: ${unlocked.map(p => p.name).join(', ')}.`;
  else if (phantoms !== 1) startReason = 'Ve hře musí být přesně 1 Fantom.';
  else if (detectives < 1) startReason = 'Ve hře musí být alespoň 1 detektiv.';

  if (state.hostId === state.selfId) {
    startArea.append(button('Zahájit hru', () => act('start'), Boolean(startReason), 'btn-full'));
    if (startReason) {
      const hint = document.createElement('p');
      hint.className = 'muted start-hint';
      hint.textContent = startReason;
      startArea.append(hint);
    }
  } else {
    const hint = document.createElement('p');
    hint.className = 'muted start-hint';
    hint.textContent = startReason || 'Všichni jsou připraveni. Čeká se, až zakladatel zahájí hru.';
    startArea.append(hint);
  }
}

function render() {
  $('welcome').hidden = true;
  $('room').hidden = false;
  $('title').textContent = `Partie ${state.code}`;

  const g = state.game;
  const me = (g?.players ?? state.members).find(p => p.id === state.selfId);
  $('room').className = `${g ? 'phase-game' : 'phase-lobby'} tab-${activeTab}`;

  const roleName = me.role === 'phantom' ? 'Fantom' : 'Detektiv';
  const identity = $('identity');
  identity.className = `identity ${me.role}`;
  identity.textContent = `${roleName} · ${me.name}`;
  document.title = `${roleName} - ${me.name} · ${state.code}`;

  if (!g) {
    $('status').textContent = 'Čekárna partie · pozvi hráče, vyberte role a zakladatel spustí hru.';
    $('turn-banner').hidden = true;
    renderLobby(me);
    countdown();
    return;
  }

  const controls = $('controls');
  controls.replaceChildren();
  $('players').replaceChildren();

  for (const p of g.players) {
    const el = document.createElement('div');
    el.className = `player ${p.role}${p.id === state.selfId ? ' is-self' : ''}${g.activePlayerId === p.id ? ' is-active' : ''}`;
    const label = document.createElement('strong');
    label.textContent = `${p.id === state.selfId ? 'Ty · ' : ''}${p.name} · ${p.role === 'phantom' ? 'Fantom' : 'Detektiv'}`;
    const sub = document.createElement('small');
    const posText = p.position != null ? stationLabel(p.position) : 'skryté';
    sub.textContent = `${p.active ? 'Ve hře' : 'Odešel'} · pole ${posText} · 2×: ${p.doubles}`;
    el.append(label, sub);
    $('players').append(el);
  }

  const current = g.players.find(p => p.id === g.activePlayerId);
  const reasonText = {
    capture: 'chycení',
    blocked: 'zablokování',
    escaped: '21 úspěšných tahů',
    'phantom-left': 'Fantom se vzdal',
    'detectives-left': 'detektivové odešli',
  };
  $('status').textContent = g.result
    ? `Vyhrává ${g.result.winner === 'phantom' ? 'Fantom' : 'tým detektivů'}! Důvod: ${reasonText[g.result.reason]}. Celá trasa je nyní v záznamu.`
    : `${g.phase === 'placement' ? 'Volí start' : 'Na tahu'}: ${current?.name}. Fantom unikl ${g.phantomMoves}/21 tahů.${g.lastReveal ? ` Poslední odhalení: ${stationLabel(g.lastReveal.station)} (tah ${g.lastReveal.turn}).` : ''}`;

  const banner = $('turn-banner');
  if (g.phase === 'placement') {
    banner.hidden = false;
    if (g.activePlayerId === state.selfId) {
      banner.className = 'turn-banner turn-action';
      banner.textContent = station != null
        ? `Vybráno startovní pole ${station} — klepni na „Potvrdit start“.`
        : 'VYBER SVŮJ START: Klepni na libovolné číslo na mapě!';
    } else {
      banner.className = 'turn-banner turn-wait';
      banner.textContent = `Rozmístění: čeká se, až ${current?.name} vybere startovní pole na mapě…`;
    }
  } else {
    banner.hidden = true;
  }

  if (g.activePlayerId === state.selfId) {
    if (g.phase === 'placement') {
      const info = document.createElement('p');
      info.className = 'route-summary';
      info.textContent = station != null
        ? `Vybraný start: pole ${station}`
        : 'Klepni na libovolné číslo na mapě.';
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      row.append(button('Potvrdit start', () => act('place', { station }), station === null));
      controls.append(info, row);
    } else {
      const sizeRow = document.createElement('div');
      sizeRow.className = 'ctrl-row';
      for (const n of [1, 2]) {
        const disabled = n === 2 && !me.doubles;
        sizeRow.append(button(`${n}×${size === n ? ' ✓' : ''}`, () => { size = n; route = []; render(); }, disabled, size === n ? 'active-choice' : 'secondary'));
      }
      const transportRow = document.createElement('div');
      transportRow.className = 'ctrl-row';
      for (const [key, label] of Object.entries(names)) {
        transportRow.append(button(label + (transport === key ? ' ✓' : ''), () => { transport = key; render(); }, false, `transport-${key} ${transport === key ? 'active-choice' : 'secondary'}`));
      }
      const summary = document.createElement('p');
      summary.className = 'route-summary';
      summary.textContent = `Trasa (${route.length}/${size}): ${me.position}${route.map(s => ` → ${s.to} (${names[s.type]})`).join('')}`;
      const actionRow = document.createElement('div');
      actionRow.className = 'ctrl-row';
      actionRow.append(
        button('Zpět', () => { route.pop(); render(); }, !route.length, 'secondary'),
        button('Potvrdit tah', () => act('move', { move: { size, steps: route } }), route.length !== size),
      );
      controls.append(sizeRow, transportRow, summary, actionRow);
    }
  }

  const extraRow = document.createElement('div');
  extraRow.className = 'ctrl-row ctrl-extra';
  if (g.phase !== 'finished' && me.active) {
    extraRow.append(button('Vzdát / opustit', () => {
      if (confirm('Opravdu opustit hru? Odchod Fantoma ukončí partii.')) act('leave');
    }, false, 'danger'));
  }
  if (g.phase === 'finished' && state.hostId === state.selfId) {
    extraRow.append(button('Hrát znovu', () => act('replay')));
  }
  if (g.phase === 'finished') {
    extraRow.append(button('Zpět do menu', () => resetSession(), false, 'secondary'));
  }
  if (extraRow.childElementCount > 0) controls.append(extraRow);

  $('history').replaceChildren();
  for (const e of g.history ?? []) {
    const li = document.createElement('li');
    const who = g.players.find(p => p.id === e.playerId)?.name ?? '';
    li.textContent = e.kind === 'move'
      ? `${who}: ${e.transports.map(t => names[t]).join(' → ')}${e.steps ? ` · ${e.from} → ${e.steps.map(s => s.to).join(' → ')}` : ''}${e.reveal ? ` · odhalen na ${stationLabel(e.reveal.station)}` : ''}`
      : e.kind === 'placed' ? `${who}: start ${stationLabel(e.station)}`
      : e.kind === 'timeout' ? `${who}: vypršel čas${e.reveal ? ` · odhalen na ${stationLabel(e.reveal.station)}` : ''}`
      : e.kind === 'left' ? `${who}: odešel`
      : 'Konec partie';
    $('history').prepend(li);
  }

  updateBoard();
  countdown();
}

function countdown() {
  const deadline = state?.game?.deadline;
  const seconds = Math.max(0, Math.ceil((deadline - Date.now() - offset) / 1000));
  $('clock').textContent = deadline ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '';
}

// Přepínání záložek na úvodní obrazovce (Založit / Připojit se)
function setWelcomeTab(tab) {
  $('welcome').className = `welcome-${tab}`;
  for (const btn of document.querySelectorAll('.wtab-btn')) {
    btn.classList.toggle('active', btn.dataset.wtab === tab);
  }
}

for (const btn of document.querySelectorAll('.wtab-btn')) {
  btn.addEventListener('click', () => setWelcomeTab(btn.dataset.wtab));
}

// Předvyplnění pozvánkového kódu z URL (?code=K7M4)
const urlCode = new URLSearchParams(location.search).get('code')?.trim().toUpperCase();
if (urlCode) {
  $('code').value = urlCode;
  setWelcomeTab('join');
  const banner = $('invite-banner');
  banner.textContent = `Pozvánka do partie ${urlCode} – zadej své jméno a klikni na Připojit se.`;
  banner.hidden = false;
  $('name').focus();
}

$('code').addEventListener('input', () => {
  $('code').value = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

// Sdílení a kopírování pozvánky v čekárně
let feedbackTimer = null;
function showInviteFeedback(msg) {
  $('invite-feedback').textContent = msg;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { $('invite-feedback').textContent = ''; }, 3000);
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

$('share-invite').onclick = async () => {
  if (!state?.code) return;
  const url = `${location.origin}/?code=${encodeURIComponent(state.code)}`;
  if (navigator.share) {
    try {
      await navigator.share({
        title: `Fantom · partie ${state.code}`,
        text: `Připoj se ke mně do hry Fantom! Kód partie: ${state.code}`,
        url,
      });
      showInviteFeedback('Pozvánka odeslána.');
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  try {
    await copyText(url);
    showInviteFeedback('Pozvánkový odkaz zkopírován do schránky!');
  } catch {
    showInviteFeedback(`Odkaz: ${url}`);
  }
};

$('copy-code').onclick = async () => {
  if (!state?.code) return;
  try {
    await copyText(state.code);
    showInviteFeedback(`Kód ${state.code} zkopírován!`);
  } catch {
    showInviteFeedback(`Kód: ${state.code}`);
  }
};

// Přepínání mobilních záložek (Mapa / Hráči / Záznam)
for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    if (state) {
      $('room').className = `${state.game ? 'phase-game' : 'phase-lobby'} tab-${activeTab}`;
    }
    for (const b of document.querySelectorAll('.tab-btn')) {
      b.classList.toggle('active', b === btn);
    }
  });
}

// Tlačítka ovládání mapy
$('zoom-in').onclick = () => map && zoomAt(1.3, map.width / 2, map.height / 2);
$('zoom-out').onclick = () => map && zoomAt(1 / 1.3, map.width / 2, map.height / 2);
$('zoom-reset').onclick = () => resetView();
$('zoom-me').onclick = () => focusMe();

$('create').onclick = () => act('create', { name: $('name').value, mode: $('mode').value });
$('join').onclick = () => act('join', { name: $('name').value, code: $('code').value });

try {
  map = await (await fetch('/api/map')).json();
  initBoard();
  await refresh();
} catch (e) {
  $('error').textContent = 'Server není dostupný: ' + e.message;
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

setInterval(() => { if (!busy) refresh(); }, 1500);
setInterval(countdown, 250);
