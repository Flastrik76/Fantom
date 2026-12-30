const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const names = { foot: 'Pěšky', tram: 'Autobus', boat: 'Loď' };
const icons = { foot: '🚶', tram: '🚌', boat: '⛵' };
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
let sheetOpen = false;

// Stabilní SVG reference a mapy prvků
let svgEl = null;
let viewportEl = null;
let fxLayer = null;
let nodeById = new Map();
let nodeEls = new Map();
let edgeEls = [];
let edgeByKey = new Map();
let boardInitialized = false;

// Sledování událostí pro efekty, zvuk a animace
let seenGameSignature = null;
let seenHistoryLen = -1;
let seenRevealTurn = 0;
let wasMyTurn = false;
let recentEdgeKeys = new Set();
let recentTimer = null;
let toastTimer = null;
let overlayTimer = null;

// Stav přehrávání záznamu (Replay)
let replayActive = false;
let replayRunId = 0;
let replayPositions = null;
let replayPhantomEdges = new Set();
let replayStatusText = '';
let resultOverlayDismissed = false;

// Stav pan & zoomu v souřadnicích dynamického viewBoxu (přizpůsobeno rozlišení displeje)
const view = {
  scale: 1,
  tx: 0,
  ty: 0,
  minScale: 0.2,
  maxScale: 4,
  vw: 900,
  vh: 1600,
  fitScale: 1,
  coverScale: 1,
  initialized: false,
};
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
  const sw = map.width * view.scale;
  const sh = map.height * view.scale;
  view.tx = sw <= view.vw
    ? (view.vw - sw) / 2
    : Math.max(view.vw - sw, Math.min(0, view.tx));
  view.ty = sh <= view.vh
    ? (view.vh - sh) / 2
    : Math.max(view.vh - sh, Math.min(0, view.ty));
}

function applyTransform() {
  if (!viewportEl) return;
  clampView();
  viewportEl.setAttribute(
    'transform',
    `translate(${view.tx.toFixed(2)} ${view.ty.toFixed(2)}) scale(${view.scale.toFixed(4)})`
  );
}

function syncViewportSize(forceReset = false) {
  if (!svgEl || !map) return;
  const rect = $('board').getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;

  const nextW = rect.width;
  const nextH = rect.height;
  const prevCenterX = view.initialized ? (view.vw / 2 - view.tx) / view.scale : map.width / 2;
  const prevCenterY = view.initialized ? (view.vh / 2 - view.ty) / view.scale : map.height / 2;

  view.vw = nextW;
  view.vh = nextH;
  svgEl.setAttribute('viewBox', `0 0 ${nextW.toFixed(1)} ${nextH.toFixed(1)}`);

  view.fitScale = Math.min(nextW / map.width, nextH / map.height);
  view.coverScale = Math.max(nextW / map.width, nextH / map.height);
  view.minScale = view.fitScale;
  view.maxScale = Math.max(view.coverScale * 3.5, view.fitScale * 4.5);

  if (!view.initialized || forceReset) {
    view.initialized = true;
    const isMobile = window.innerWidth <= 850;
    view.scale = isMobile ? view.coverScale : view.fitScale;
    view.tx = (nextW - map.width * view.scale) / 2;
    view.ty = (nextH - map.height * view.scale) / 2;
  } else {
    view.scale = Math.max(view.minScale, Math.min(view.maxScale, view.scale));
    view.tx = nextW / 2 - prevCenterX * view.scale;
    view.ty = nextH / 2 - prevCenterY * view.scale;
  }
  applyTransform();
}

function clientToSvg(clientX, clientY) {
  const ctm = svgEl.getScreenCTM();
  if (ctm) {
    const pt = svgEl.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const mapped = pt.matrixTransform(ctm.inverse());
    return { x: mapped.x, y: mapped.y };
  }
  const rect = svgEl.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * view.vw,
    y: ((clientY - rect.top) / rect.height) * view.vh,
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
  syncViewportSize(true);
}

function centerOnNode(nodeId, zoomFactor = 1.45) {
  const node = nodeById.get(nodeId);
  if (!node || !map) return;
  if (!view.initialized) syncViewportSize(true);
  const desired = Math.max(view.scale, view.coverScale * zoomFactor);
  view.scale = Math.max(view.minScale, Math.min(view.maxScale, desired));
  view.tx = view.vw / 2 - node.x * view.scale;
  view.ty = view.vh / 2 - node.y * view.scale;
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
    centerOnNode(targetId, 1.45);
  } else {
    resetView();
  }
}

// Krátký syntetizovaný tón (Web Audio API) a vibrace při přechodu tahu
function playTurnChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const playTone = (freq, start, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };
    playTone(523.25, now, 0.14);
    playTone(659.25, now + 0.11, 0.2);
    setTimeout(() => ctx.close().catch(() => {}), 450);
  } catch {}
}

function notifyMyTurn() {
  playTurnChime();
  try { navigator.vibrate?.([120, 60, 120]); } catch {}
  const overlay = $('turn-overlay');
  if (overlay) {
    overlay.classList.add('show');
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => overlay.classList.remove('show'), 2000);
  }
}

function showPhantomToast(text, isReveal = false) {
  const toast = $('phantom-toast');
  if (!toast) return;
  toast.textContent = text;
  toast.className = `phantom-toast visible${isReveal ? ' is-reveal' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('visible');
  }, 4500);
}

// Radarový efekt a automatické vycentrování při odhalení Fantoma
function triggerRadar(nodeId, autoCenter = true) {
  const node = nodeById.get(nodeId);
  if (!node || !fxLayer) return;
  if (autoCenter) centerOnNode(nodeId, 1.35);
  const ring = document.createElementNS(NS, 'circle');
  ring.setAttribute('class', 'radar-ring');
  ring.setAttribute('cx', node.x);
  ring.setAttribute('cy', node.y);
  ring.setAttribute('r', '22');
  fxLayer.append(ring);
  setTimeout(() => ring.remove(), 3500);
}

// Plynulý přesun figurky po křivce trasy (SVG atributy, plně kompatibilní s CSP)
function animateMove(fromId, steps, role, durationPerStep = 520) {
  if (!fxLayer || !Array.isArray(steps) || steps.length === 0) return Promise.resolve();
  const segments = [];
  let prev = fromId;
  for (const step of steps) {
    const item = edgeByKey.get(edgeKey(prev, step.to, step.type));
    if (item) {
      const reversed = item.edge.to === prev && item.edge.from === step.to;
      segments.push({ path: item.el, reversed });
    }
    prev = step.to;
  }
  if (segments.length === 0) return Promise.resolve();

  const tokenEl = document.createElementNS(NS, 'circle');
  tokenEl.setAttribute('class', `mover-token ${role}`);
  tokenEl.setAttribute('r', '16');
  const startNode = nodeById.get(fromId);
  if (startNode) {
    tokenEl.setAttribute('cx', startNode.x);
    tokenEl.setAttribute('cy', startNode.y);
  }
  fxLayer.append(tokenEl);

  return new Promise(resolve => {
    let segIndex = 0;
    let segStart = 0;

    function frame(ts) {
      if (segIndex >= segments.length) {
        tokenEl.remove();
        resolve();
        return;
      }
      if (!segStart) segStart = ts;
      const t = Math.min(1, (ts - segStart) / durationPerStep);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const seg = segments[segIndex];
      const total = seg.path.getTotalLength();
      const dist = seg.reversed ? total * (1 - eased) : total * eased;
      const pt = seg.path.getPointAtLength(dist);
      tokenEl.setAttribute('cx', pt.x.toFixed(1));
      tokenEl.setAttribute('cy', pt.y.toFixed(1));

      if (t >= 1) {
        segIndex++;
        segStart = 0;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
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
      const startSvg = clientToSvg(e.clientX, e.clientY);
      panStart = { clientX: e.clientX, clientY: e.clientY, startSvg, tx: view.tx, ty: view.ty };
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
        const curSvg = clientToSvg(e.clientX, e.clientY);
        view.tx = panStart.tx + (curSvg.x - panStart.startSvg.x);
        view.ty = panStart.ty + (curSvg.y - panStart.startSvg.y);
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
      const startSvg = clientToSvg(remaining.x, remaining.y);
      panStart = { clientX: remaining.x, clientY: remaining.y, startSvg, tx: view.tx, ty: view.ty };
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
  if (dragMoved || replayActive) return;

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
  edgeByKey = new Map();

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
    const key = edgeKey(edge.from, edge.to, edge.type);
    const item = { edge, key, el: path };
    edgeEls.push(item);
    edgeByKey.set(key, item);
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

  fxLayer = document.createElementNS(NS, 'g');
  fxLayer.setAttribute('class', 'fx-layer');
  viewportEl.append(fxLayer);

  svgEl.append(viewportEl);
  $('board').replaceChildren(svgEl);
  bindPanZoom(svgEl);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => syncViewportSize(false)).observe($('board'));
  }
  window.addEventListener('resize', () => syncViewportSize(false));
  syncViewportSize(true);
}

function updateBoard() {
  if (!boardInitialized) initBoard();
  if (!boardInitialized) return;

  const g = state?.game;
  const me = g?.players.find(p => p.id === state.selfId);
  const available = replayActive ? [] : options();
  const availableTargets = new Set(available.map(s => s.to));
  const currentOrigin = route.at(-1)?.to ?? me?.position ?? null;

  const routeEdgeKeys = new Set();
  if (!replayActive && me?.position != null && route.length > 0) {
    let prev = me.position;
    for (const step of route) {
      routeEdgeKeys.add(edgeKey(prev, step.to, step.type));
      prev = step.to;
    }
  }

  const availableEdgeKeys = new Set();
  if (!replayActive && currentOrigin != null) {
    for (const step of available) {
      availableEdgeKeys.add(edgeKey(currentOrigin, step.to, step.type));
    }
  }

  for (const item of edgeEls) {
    const classes = ['edge', `edge-${item.edge.type}`];
    if (replayActive && replayPhantomEdges.has(item.key)) classes.push('edge-replay-phantom');
    else if (routeEdgeKeys.has(item.key)) classes.push('edge-route');
    else if (availableEdgeKeys.has(item.key)) classes.push('edge-available');
    else if (!replayActive && recentEdgeKeys.has(item.key)) classes.push('edge-recent');
    else if (!replayActive && g?.phase === 'playing' && g.activePlayerId === state.selfId && item.edge.type === transport) {
      classes.push('edge-mode');
    }
    item.el.setAttribute('class', classes.join(' '));
  }

  const chosenNodes = replayActive ? new Set() : new Set(route.map(s => s.to));
  const isMyPlacement = !replayActive && g?.phase === 'placement' && g.activePlayerId === state.selfId;

  for (const [id, entry] of nodeEls.entries()) {
    let playersHere;
    if (replayActive && replayPositions) {
      playersHere = g.players.filter(p => replayPositions.get(p.id) === id);
    } else {
      playersHere = g?.players.filter(p => p.active && p.position === id) ?? [];
    }

    const classes = ['node'];
    if (availableTargets.has(id)) classes.push('available');
    if (chosenNodes.has(id) || (!replayActive && station === id)) classes.push('chosen');
    if (playersHere.some(p => p.role === 'detective')) classes.push('detective');
    if (playersHere.some(p => p.role === 'phantom')) classes.push('phantom');
    if (!replayActive && me?.active && me.position === id) classes.push('self');
    if (!replayActive && g?.lastReveal?.station === id && !playersHere.some(p => p.role === 'phantom')) {
      classes.push('last-reveal');
    }
    if (isMyPlacement && !playersHere.some(p => p.role === 'detective' && me?.role === 'phantom')) {
      classes.push('placeable');
    }

    entry.group.setAttribute('class', classes.join(' '));
    const who = playersHere.length ? ` · ${playersHere.map(p => p.name).join(', ')}` : '';
    entry.title.textContent = `Stanoviště ${stationLabel(id)}${who}`;
  }
}

// Přehrávání animovaného záznamu celé honičky na konci partie
function stopReplay() {
  if (!replayActive) return;
  replayRunId++;
  replayActive = false;
  replayPositions = null;
  replayPhantomEdges = new Set();
  replayStatusText = '';
  if (fxLayer) fxLayer.replaceChildren();
  render();
}

async function startReplay() {
  const g = state?.game;
  if (!g || g.phase !== 'finished') return;
  const runId = ++replayRunId;
  replayActive = true;
  replayPositions = new Map();
  replayPhantomEdges = new Set();
  replayStatusText = 'Záznam honičky: příprava rozmístění…';
  resetView();
  render();

  const wait = ms => new Promise(r => setTimeout(r, ms));
  const playerMap = new Map(g.players.map(p => [p.id, p]));
  const moves = g.history.filter(e => e.kind === 'placed' || e.kind === 'move' || e.kind === 'timeout');
  let stepNo = 0;

  for (const e of moves) {
    if (runId !== replayRunId) return;
    const p = playerMap.get(e.playerId);
    if (!p) continue;
    stepNo++;

    if (e.kind === 'placed') {
      replayPositions.set(p.id, e.station);
      replayStatusText = `Záznam (${stepNo}/${moves.length}): ${p.name} začíná na poli ${e.station}`;
      $('turn-banner').textContent = replayStatusText;
      updateBoard();
      await wait(420);
      continue;
    }

    if (e.kind === 'timeout') {
      replayStatusText = `Záznam (${stepNo}/${moves.length}): ${p.name} vypršel čas${e.reveal ? ` · odhalen na ${e.reveal.station}` : ''}`;
      $('turn-banner').textContent = replayStatusText;
      if (e.reveal) triggerRadar(e.reveal.station, false);
      await wait(650);
      continue;
    }

    if (e.kind === 'move' && Array.isArray(e.steps)) {
      const via = e.transports.map(t => `${icons[t]} ${names[t]}`).join(' → ');
      const endStation = e.steps.at(-1)?.to ?? e.from;
      replayStatusText = `Záznam (${stepNo}/${moves.length}): ${p.name} · ${via} (${e.from} → ${endStation})`;
      $('turn-banner').textContent = replayStatusText;
      updateBoard();

      await animateMove(e.from, e.steps, p.role, 500);
      if (runId !== replayRunId) return;

      if (p.role === 'phantom') {
        let prev = e.from;
        for (const s of e.steps) {
          replayPhantomEdges.add(edgeKey(prev, s.to, s.type));
          prev = s.to;
        }
      }
      replayPositions.set(p.id, endStation);
      updateBoard();
      if (e.reveal) triggerRadar(e.reveal.station, false);
      await wait(380);
    }
  }

  if (runId === replayRunId) {
    replayStatusText = 'Záznam dokončen. Fialová čára ukazuje celou trasu Fantoma.';
    $('turn-banner').textContent = replayStatusText;
  }
}

function renderPhantomStrip(g) {
  const strip = $('phantom-strip');
  if (!g || g.phase === 'placement') {
    strip.hidden = true;
    return;
  }
  strip.hidden = false;

  const phantom = g.players.find(p => p.role === 'phantom');
  const cd = $('reveal-countdown');
  if (g.phase === 'finished') {
    cd.className = 'reveal-pill is-now';
    cd.textContent = 'Konec partie · celá trasa odhalena';
  } else if (g.phantomTurns > 0 && g.phantomTurns % 4 === 0 && phantom?.position != null) {
    cd.className = 'reveal-pill is-now';
    cd.textContent = `Odhalen na poli ${phantom.position}!`;
  } else {
    const rem = 4 - (g.phantomTurns % 4);
    const word = rem === 1 ? 'tah' : rem < 5 ? 'tahy' : 'tahů';
    cd.className = 'reveal-pill';
    cd.textContent = `Odhalení za ${rem} ${word}`;
  }

  const trail = $('phantom-trail');
  trail.replaceChildren();
  const phantomEvents = g.history.filter(
    e => e.playerId === phantom?.id && (e.kind === 'move' || e.kind === 'timeout')
  );
  const recent = phantomEvents.slice(-8);
  if (recent.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent = 'Zatím žádné tahy Fantoma';
    trail.append(empty);
    return;
  }
  for (const e of recent) {
    const chip = document.createElement('span');
    if (e.kind === 'timeout') {
      chip.className = `trail-chip timeout${e.reveal ? ' reveal' : ''}`;
      chip.textContent = `⏱${e.reveal ? ` 📍${e.reveal.station}` : ''}`;
    } else {
      const mainType = e.transports[0] ?? 'foot';
      chip.className = `trail-chip ${mainType}${e.reveal ? ' reveal' : ''}`;
      chip.textContent = e.transports.map(t => icons[t]).join('→') + (e.reveal ? ` 📍${e.reveal.station}` : '');
      chip.title = e.transports.map(t => names[t]).join(' → ') + (e.reveal ? ` (odhalen na ${e.reveal.station})` : '');
    }
    trail.append(chip);
  }
}

function handleNewGameEvents(g) {
  const sig = `${g.id}:${g.history[0]?.kind ?? ''}:${g.history[0]?.station ?? ''}`;
  const isFreshGame = seenGameSignature !== sig || g.history.length < seenHistoryLen;
  if (isFreshGame) {
    seenGameSignature = sig;
    seenHistoryLen = g.history.length;
    seenRevealTurn = g.lastReveal?.turn ?? 0;
    recentEdgeKeys = new Set();
    resultOverlayDismissed = false;
    if (replayActive) stopReplay();
    return;
  }

  if (g.history.length > seenHistoryLen) {
    const added = g.history.slice(seenHistoryLen);
    seenHistoryLen = g.history.length;
    const phantom = g.players.find(p => p.role === 'phantom');

    for (const e of added) {
      if (e.kind === 'move') {
        const isPhantom = e.playerId === phantom?.id;
        if (isPhantom) {
          const via = e.transports.map(t => `${icons[t]} ${names[t]}`).join(' → ');
          const rev = e.reveal ? ` · ODHALEN na poli ${e.reveal.station}!` : '';
          showPhantomToast(`Fantom jel: ${via}${rev}`, Boolean(e.reveal));
        }
        // Animace figurky pro viditelný pohyb (detektivové vždy, Fantom pro sebe)
        if (Array.isArray(e.steps) && e.from != null) {
          animateMove(e.from, e.steps, isPhantom ? 'phantom' : 'detective');
          if (!isPhantom) {
            const keys = new Set();
            let prev = e.from;
            for (const s of e.steps) {
              keys.add(edgeKey(prev, s.to, s.type));
              prev = s.to;
            }
            recentEdgeKeys = keys;
            clearTimeout(recentTimer);
            recentTimer = setTimeout(() => {
              recentEdgeKeys = new Set();
              updateBoard();
            }, 3500);
          }
        }
      } else if (e.kind === 'timeout' && e.playerId === phantom?.id) {
        const rev = e.reveal ? ` · ODHALEN na poli ${e.reveal.station}!` : '';
        showPhantomToast(`Fantomovi vypršel čas${rev}`, Boolean(e.reveal));
      }
    }
  }

  if (g.lastReveal && g.lastReveal.turn > seenRevealTurn) {
    seenRevealTurn = g.lastReveal.turn;
    triggerRadar(g.lastReveal.station, true);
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
  if (replayActive) stopReplay();
  token = null;
  state = null;
  route = [];
  station = null;
  seenGameSignature = null;
  seenHistoryLen = -1;
  seenRevealTurn = 0;
  wasMyTurn = false;
  resultOverlayDismissed = false;
  localStorage.removeItem('fantom-token');
  document.body.classList.add('on-welcome');
  document.body.classList.remove('in-game');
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
  document.body.classList.remove('on-welcome');
  $('welcome').hidden = true;
  $('room').hidden = false;
  $('title').textContent = `Partie ${state.code}`;

  const g = state.game;
  const me = (g?.players ?? state.members).find(p => p.id === state.selfId);
  document.body.classList.toggle('in-game', Boolean(g));
  $('room').className = `${g ? 'phase-game' : 'phase-lobby'} tab-${activeTab}`;

  const roleName = me.role === 'phantom' ? 'Fantom' : 'Detektiv';
  const identity = $('identity');
  identity.className = `identity ${me.role}`;
  identity.textContent = `${roleName} · ${me.name}`;

  if (!g) {
    wasMyTurn = false;
    document.title = `${roleName} - ${me.name} · ${state.code}`;
    $('status').textContent = 'Čekárna partie · pozvi hráče, vyberte role a zakladatel spustí hru.';
    $('turn-banner').hidden = true;
    $('phantom-strip').hidden = true;
    $('result-overlay').hidden = true;
    renderLobby(me);
    countdown();
    return;
  }

  handleNewGameEvents(g);
  renderPhantomStrip(g);

  const isMyTurn = g.phase !== 'finished' && g.activePlayerId === state.selfId;
  if (isMyTurn && !wasMyTurn) {
    notifyMyTurn();
  }
  wasMyTurn = isMyTurn;
  document.title = isMyTurn
    ? `(Tvůj tah!) Fantom · ${state.code}`
    : `${roleName} - ${me.name} · ${state.code}`;

  const controlsPanel = document.querySelector('.panel-controls');
  if (controlsPanel) {
    controlsPanel.classList.toggle('my-turn', isMyTurn);
    if (!isMyTurn && g.phase !== 'finished') sheetOpen = false;
    controlsPanel.classList.toggle('sheet-open', sheetOpen);
  }

  const controls = $('controls');
  controls.replaceChildren();
  const sheetQuick = $('sheet-quick');
  sheetQuick.replaceChildren();
  const sheetToggle = $('sheet-toggle');
  const playerActions = $('player-actions');
  playerActions.replaceChildren();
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
    : `${g.phase === 'placement' ? 'Volí start' : 'Na tahu'}: ${current?.name}. Fantom unikl ${g.phantomMoves}/21 tahů.${g.lastReveal ? ` Poslední odhalení: pole ${stationLabel(g.lastReveal.station)} (tah ${g.lastReveal.turn}).` : ''}`;

  const banner = $('turn-banner');
  if (replayActive) {
    banner.hidden = false;
    banner.className = 'turn-banner turn-wait';
    banner.textContent = replayStatusText;
  } else if (g.phase === 'finished') {
    banner.hidden = false;
    banner.className = 'turn-banner turn-action';
    banner.textContent = `Vyhrává ${g.result.winner === 'phantom' ? 'Fantom' : 'tým detektivů'} (${reasonText[g.result.reason]})!`;
  } else if (g.phase === 'placement') {
    banner.hidden = false;
    if (g.activePlayerId === state.selfId) {
      banner.className = 'turn-banner turn-action';
      banner.textContent = station != null
        ? `Vybráno pole ${station} — potvrď start dole.`
        : 'VYBER START: Klepni na číslo na mapě!';
    } else {
      banner.className = 'turn-banner turn-wait';
      banner.textContent = `Čeká se, až ${current?.name} vybere start…`;
    }
  } else {
    banner.hidden = true;
  }

  const resultOverlay = $('result-overlay');
  if (g.phase === 'finished' && g.result && !resultOverlayDismissed && !replayActive) {
    const titles = {
      capture: 'FANTOM CHYCEN!',
      blocked: 'FANTOM ZABLOKOVÁN!',
      escaped: 'FANTOM UNIKL!',
      'phantom-left': 'FANTOM SE VZDAL!',
      'detectives-left': 'DETEKTIVOVÉ ODEŠLI!',
    };
    const phantomPos = g.players.find(p => p.role === 'phantom')?.position;
    const descs = {
      capture: `Detektivové vyhrávají! Fantom byl dopaden${phantomPos != null ? ` na poli ${phantomPos}` : ''}.`,
      blocked: 'Detektivové vyhrávají — Fantom nemá žádný volný tah.',
      escaped: 'Fantom unikl všech 21 tahů a vyhrává partii!',
      'phantom-left': 'Detektivové vyhrávají, Fantom opustil hru.',
      'detectives-left': 'Fantom vyhrává, všichni detektivové odešli.',
    };
    resultOverlay.className = `result-overlay winner-${g.result.winner}`;
    $('result-title').textContent = titles[g.result.reason] ?? 'KONEC PARTIE';
    $('result-desc').textContent = descs[g.result.reason] ?? '';
    const actions = $('result-actions');
    actions.replaceChildren(
      button('Přehrát partii', () => { resultOverlayDismissed = true; startReplay(); }),
      button('Zobrazit mapu', () => { resultOverlayDismissed = true; render(); }, false, 'secondary'),
    );
    if (state.hostId === state.selfId) {
      actions.append(button('Hrát znovu', () => { resultOverlayDismissed = false; stopReplay(); act('replay'); }, false, 'secondary'));
    }
    resultOverlay.hidden = false;
  } else {
    resultOverlay.hidden = true;
  }

  // Rychlý jednořádkový panel pro mobil + detailní vysouvací panel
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

      const qText = document.createElement('span');
      qText.className = 'sheet-status';
      qText.textContent = station != null ? `Start: pole ${station}` : 'Klepni na mapu';
      sheetQuick.append(qText, button('Potvrdit start', () => act('place', { station }), station === null, 'sheet-confirm'));
      sheetToggle.hidden = true;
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
        transportRow.append(button(`${icons[key]} ${label}${transport === key ? ' ✓' : ''}`, () => { transport = key; render(); }, false, `transport-${key} ${transport === key ? 'active-choice' : 'secondary'}`));
      }
      const summary = document.createElement('p');
      summary.className = 'route-summary';
      summary.textContent = `Trasa (${route.length}/${size}): ${me.position}${route.map(s => ` → ${s.to} (${names[s.type]})`).join('')}`;
      const actionRow = document.createElement('div');
      actionRow.className = 'ctrl-row';
      actionRow.append(
        button('Zpět', () => { route.pop(); render(); }, !route.length, 'secondary'),
        button('Potvrdit tah', () => { sheetOpen = false; act('move', { move: { size, steps: route } }); }, route.length !== size),
      );
      controls.append(sizeRow, transportRow, summary, actionRow);

      // Rychlá mobilní lišta (1 řádek): ikony dopravy + Potvrdit
      for (const key of Object.keys(names)) {
        sheetQuick.append(
          button(icons[key], () => { transport = key; render(); }, false, `sheet-icon transport-${key} ${transport === key ? 'active-choice' : 'secondary'}`)
        );
      }
      const confirmLabel = route.length === size ? 'Potvrdit' : `${route.length}/${size}`;
      sheetQuick.append(
        button(confirmLabel, () => { sheetOpen = false; act('move', { move: { size, steps: route } }); }, route.length !== size, 'sheet-confirm')
      );
      sheetToggle.hidden = false;
      sheetToggle.textContent = sheetOpen ? '▼ Skrýt' : '▲ Tah';
      sheetToggle.setAttribute('aria-expanded', String(sheetOpen));
    }
  } else if (g.phase === 'finished') {
    const extraRow = document.createElement('div');
    extraRow.className = 'ctrl-row';
    extraRow.append(
      replayActive
        ? button('Zastavit záznam', () => stopReplay(), false, 'secondary')
        : button('Přehrát partii', () => startReplay(), false, 'secondary')
    );
    if (state.hostId === state.selfId) {
      extraRow.append(button('Hrát znovu', () => { stopReplay(); act('replay'); }));
    }
    extraRow.append(button('Zpět do menu', () => resetSession(), false, 'secondary'));
    controls.append(extraRow);

    sheetQuick.append(
      replayActive
        ? button('Zastavit', () => stopReplay(), false, 'secondary')
        : button('Přehrát', () => startReplay(), false, 'secondary')
    );
    if (state.hostId === state.selfId) {
      sheetQuick.append(button('Hrát znovu', () => { stopReplay(); act('replay'); }));
    }
    sheetToggle.hidden = false;
    sheetToggle.textContent = sheetOpen ? '▼' : '▲ Více';
    sheetToggle.setAttribute('aria-expanded', String(sheetOpen));
  } else {
    const waitText = document.createElement('span');
    waitText.className = 'sheet-status';
    waitText.textContent = `Na tahu: ${current?.name ?? '…'} · tahy Fantoma ${g.phantomMoves}/21`;
    sheetQuick.append(waitText);
    sheetToggle.hidden = true;
  }

  // Tlačítko Vzdát / opustit patří do panelu Hráči, ne pod mapu
  if (g.phase !== 'finished' && me.active) {
    playerActions.append(button('Vzdát / opustit hru', () => {
      if (confirm('Opravdu opustit hru? Odchod Fantoma ukončí partii.')) act('leave');
    }, false, 'danger btn-full'));
  }

  $('history').replaceChildren();
  for (const e of g.history ?? []) {
    const li = document.createElement('li');
    const who = g.players.find(p => p.id === e.playerId)?.name ?? '';
    li.textContent = e.kind === 'move'
      ? `${who}: ${e.transports.map(t => `${icons[t]} ${names[t]}`).join(' → ')}${e.steps ? ` · ${e.from} → ${e.steps.map(s => s.to).join(' → ')}` : ''}${e.reveal ? ` · odhalen na ${stationLabel(e.reveal.station)}` : ''}`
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

// Přepínač vysouvacího spodního panelu na mobilu
$('sheet-toggle').onclick = () => {
  sheetOpen = !sheetOpen;
  const panel = document.querySelector('.panel-controls');
  if (panel) panel.classList.toggle('sheet-open', sheetOpen);
  $('sheet-toggle').textContent = sheetOpen ? '▼ Skrýt' : '▲ Tah';
  $('sheet-toggle').setAttribute('aria-expanded', String(sheetOpen));
};

// Tlačítka ovládání mapy
$('zoom-in').onclick = () => map && zoomAt(1.3, view.vw / 2, view.vh / 2);
$('zoom-out').onclick = () => map && zoomAt(1 / 1.3, view.vw / 2, view.vh / 2);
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
