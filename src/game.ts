/** Pouze server: tento modul ani interní stav nepatří do klientského balíčku. */
export type Transport = 'foot' | 'tram' | 'boat';
export type Role = 'phantom' | 'detective';
export type Mode = 'quick' | 'relaxed';
export type Step = { to: number; type: Transport };
export type MapPoint = { x: number; y: number };
export type MapNode = { id: number; x?: number; y?: number; name?: string };
export type MapEdge = { from: number; to: number; type: Transport; points?: MapPoint[] };
export type MapData = {
  id: string;
  width?: number;
  height?: number;
  nodes: MapNode[];
  edges: MapEdge[];
};
export type PlayerInput = { id: string; name: string; role: Role };
export type Move = { size: 1 | 2 | 3; steps: Step[] };
type Player = PlayerInput & { active: boolean; position: number | null; doubles: number; triples: number };
type Reveal = { station: number; turn: number };
type Winner = 'phantom' | 'detectives';
type Reason = 'capture' | 'blocked' | 'escaped' | 'phantom-left' | 'detectives-left';
type Event =
  | { kind: 'placed'; playerId: string; station: number }
  | { kind: 'move'; playerId: string; from: number; size: number; steps: Step[]; turn: number | null; reveal: Reveal | null }
  | { kind: 'timeout'; playerId: string; turn: number | null; reveal: Reveal | null }
  | { kind: 'left'; playerId: string }
  | { kind: 'finished'; winner: Winner; reason: Reason };

export class GameError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'GameError'; this.code = code; }
}
function requireRule(condition: unknown, code: string): asserts condition {
  if (!condition) throw new GameError(code);
}
const transports: Transport[] = ['foot', 'tram', 'boat'];

export class Game {
  readonly id: string;
  readonly rulesVersion = '1.0';
  readonly mode: Mode;
  #map: MapData;
  #adjacency = new Map<number, Step[]>();
  #players: Player[];
  #history: Event[] = [];
  #phase: 'placement' | 'playing' | 'finished' = 'placement';
  #turnIndex = 0;
  #deadline: number | null = null;
  #lastTime: number;
  #phantomTurns = 0;
  #phantomMoves = 0;
  #publicPosition: number | null = null;
  #lastReveal: Reveal | null = null;
  #result: { winner: Winner; reason: Reason } | null = null;

  constructor(config: { id: string; map: MapData; players: PlayerInput[]; mode: Mode; now: number }) {
    requireRule(typeof config.id === 'string' && config.id.length > 0, 'INVALID_GAME_ID');
    requireRule(config.mode === 'quick' || config.mode === 'relaxed', 'INVALID_MODE');
    requireRule(Number.isSafeInteger(config.now) && config.now >= 0, 'INVALID_TIME');
    requireRule(Array.isArray(config.players) && config.players.length >= 2 && config.players.length <= 5, 'INVALID_ROSTER');
    const ids = new Set<string>();
    for (const player of config.players) {
      requireRule(typeof player.id === 'string' && player.id.length > 0 && !ids.has(player.id), 'INVALID_PLAYER_ID');
      requireRule(typeof player.name === 'string' && player.name.trim().length > 0 && player.name.length <= 64, 'INVALID_NAME');
      requireRule(player.role === 'phantom' || player.role === 'detective', 'INVALID_ROLE');
      ids.add(player.id);
    }
    requireRule(config.players.filter(p => p.role === 'phantom').length === 1, 'INVALID_ROSTER');
    this.id = config.id;
    this.mode = config.mode;
    this.#lastTime = config.now;
    this.#map = structuredClone(config.map);
    requireRule(typeof this.#map.id === 'string' && this.#map.id.length > 0, 'INVALID_MAP');
    requireRule(Array.isArray(this.#map.nodes) && this.#map.nodes.length > 0 && Array.isArray(this.#map.edges), 'INVALID_MAP');
    for (const node of this.#map.nodes) {
      requireRule(Number.isInteger(node.id) && node.id > 0 && !this.#adjacency.has(node.id), 'INVALID_MAP');
      requireRule(node.name === undefined || typeof node.name === 'string', 'INVALID_MAP');
      this.#adjacency.set(node.id, []);
    }
    const edges = new Set<string>();
    for (const edge of this.#map.edges) {
      requireRule(this.#adjacency.has(edge.from) && this.#adjacency.has(edge.to) &&
        edge.from !== edge.to && transports.includes(edge.type), 'INVALID_MAP');
      requireRule(
        edge.points === undefined ||
        (Array.isArray(edge.points) && edge.points.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))),
        'INVALID_MAP',
      );
      const key = [Math.min(edge.from, edge.to), Math.max(edge.from, edge.to), edge.type].join(':');
      requireRule(!edges.has(key), 'INVALID_MAP');
      edges.add(key);
      this.#adjacency.get(edge.from)!.push({ to: edge.to, type: edge.type });
      this.#adjacency.get(edge.to)!.push({ to: edge.from, type: edge.type });
    }
    // Fantom začíná, pořadí detektivů odpovídá uzamčenému seznamu z čekárny.
    this.#players = [...config.players.filter(p => p.role === 'phantom'), ...config.players.filter(p => p.role === 'detective')]
      .map(p => ({ id: p.id, name: p.name.trim(), role: p.role, active: true, position: null, doubles: 2, triples: 2 }));
  }

  #player(id: string): Player {
    const player = this.#players.find(p => p.id === id);
    requireRule(player, 'UNKNOWN_PLAYER');
    return player;
  }
  #time(now: number): void {
    // Parametr now dodává výhradně server, nikdy tělo klientského požadavku.
    requireRule(Number.isSafeInteger(now) && now >= this.#lastTime, 'INVALID_TIME');
    this.#lastTime = now;
  }
  #duration(): number { return (this.mode === 'quick' ? 5 : 15) * 60_000; }
  #phantom(): Player { return this.#players[0]!; }
  #current(): Player { return this.#players[this.#turnIndex]!; }
  #nextPlacer(): Player | undefined {
    return [...this.#players.slice(1), this.#phantom()].find(p => p.active && p.position === null);
  }
  #occupied(): Set<number | null> {
    return new Set(this.#players.filter(p => p.active && p.role === 'detective').map(p => p.position));
  }
  #options(player: Player): Step[] {
    if (player.position === null) return [];
    const occupied = this.#occupied();
    return this.#adjacency.get(player.position)!.filter(s => player.role !== 'phantom' || !occupied.has(s.to));
  }
  #finish(winner: Winner, reason: Reason): void {
    this.#phase = 'finished';
    this.#deadline = null;
    this.#result = { winner, reason };
    this.#history.push({ kind: 'finished', winner, reason });
  }
  #checkBlocked(): void {
    if (this.#phase === 'playing' && this.#current().role === 'phantom' && this.#options(this.#phantom()).length === 0) {
      this.#finish('detectives', 'blocked');
    }
  }
  #advance(now: number): void {
    do { this.#turnIndex = (this.#turnIndex + 1) % this.#players.length; } while (!this.#current().active);
    this.#deadline = now + this.#duration();
    this.#checkBlocked();
  }
  #reveal(): Reveal | null {
    if (this.#phantomTurns % 4 !== 0) return null;
    this.#publicPosition = this.#phantom().position!;
    this.#lastReveal = { station: this.#publicPosition, turn: this.#phantomTurns };
    return { ...this.#lastReveal };
  }

  place(playerId: string, station: number, now: number): void {
    this.#time(now);
    requireRule(this.#phase === 'placement', 'NOT_PLACEMENT');
    const player = this.#player(playerId);
    requireRule(player.active && this.#nextPlacer()?.id === playerId, 'NOT_YOUR_TURN');
    requireRule(Number.isInteger(station) && this.#adjacency.has(station), 'UNKNOWN_STATION');
    requireRule(player.role !== 'phantom' || !this.#occupied().has(station), 'OCCUPIED_START');
    player.position = station;
    this.#history.push({ kind: 'placed', playerId, station });
    if (!this.#nextPlacer()) {
      this.#phase = 'playing';
      this.#turnIndex = 0;
      this.#publicPosition = this.#phantom().position!;
      this.#lastReveal = { station: this.#publicPosition, turn: 0 };
      this.#deadline = now + this.#duration();
      this.#checkBlocked();
    }
  }

  move(playerId: string, move: Move, now: number): void {
    this.#time(now);
    const player = this.#player(playerId);
    requireRule(player.active && this.#phase === 'playing', 'NOT_PLAYING');
    if (this.expireTurn(now)) throw new GameError('TURN_EXPIRED');
    requireRule(this.#current().id === playerId, 'NOT_YOUR_TURN');
    requireRule(move && [1, 2, 3].includes(move.size) && Array.isArray(move.steps) &&
      move.steps.length === move.size, 'INVALID_MOVE_LENGTH');
    requireRule(move.size !== 2 || player.doubles > 0, 'NO_DOUBLE_MOVES');
    requireRule(move.size !== 3 || player.triples > 0, 'NO_TRIPLE_MOVES');

    // Celá trasa se ověří před změnou polohy, historie i zásoby vícetahů.
    let from = player.position!;
    for (const step of move.steps) {
      requireRule(step && Number.isInteger(step.to) && transports.includes(step.type), 'INVALID_STEP');
      requireRule(this.#adjacency.get(from)!.some(e => e.to === step.to && e.type === step.type), 'NO_CONNECTION');
      from = step.to;
    }
    const start = player.position!;
    const occupied = this.#occupied();
    const executed: Step[] = [];
    let contact = false;
    if (move.size === 2) player.doubles--;
    if (move.size === 3) player.triples--;
    for (const step of move.steps) {
      player.position = step.to;
      executed.push({ to: step.to, type: step.type });
      if (player.role === 'phantom' && occupied.has(step.to)) { contact = true; break; }
    }
    let reveal: Reveal | null = null;
    if (player.role === 'phantom') {
      this.#phantomTurns++;
      this.#phantomMoves++;
      this.#publicPosition = null;
      reveal = this.#reveal();
    }
    this.#history.push({ kind: 'move', playerId, from: start, size: move.size, steps: executed,
      turn: player.role === 'phantom' ? this.#phantomTurns : null, reveal });
    if (contact || (player.role === 'detective' && player.position === this.#phantom().position)) {
      this.#finish('detectives', 'capture');
    } else if (this.#phantomMoves >= 21) {
      this.#finish('phantom', 'escaped');
    } else {
      this.#advance(now);
    }
  }

  /** Volá serverový časovač i při odpojených klientech. Jeden vypršelý tah na volání. */
  expireTurn(now: number): boolean {
    this.#time(now);
    if (this.#phase !== 'playing' || this.#deadline === null || now < this.#deadline) return false;
    const player = this.#current();
    let reveal: Reveal | null = null;
    if (player.role === 'phantom') { this.#phantomTurns++; reveal = this.#reveal(); }
    this.#history.push({ kind: 'timeout', playerId: player.id,
      turn: player.role === 'phantom' ? this.#phantomTurns : null, reveal });
    this.#advance(now);
    return true;
  }

  /** Výslovný odchod/vzdání. Výpadek spojení tuto metodu NESMÍ volat. */
  leave(playerId: string, now: number): void {
    this.#time(now);
    requireRule(this.#phase !== 'finished', 'GAME_FINISHED');
    const player = this.#player(playerId);
    requireRule(player.active, 'PLAYER_LEFT');
    this.expireTurn(now);
    if (this.#result) return;
    player.active = false;
    this.#history.push({ kind: 'left', playerId });
    if (player.role === 'phantom') this.#finish('detectives', 'phantom-left');
    else if (!this.#players.some(p => p.active && p.role === 'detective')) this.#finish('phantom', 'detectives-left');
    else if (this.#phase === 'playing' && this.#current().id === playerId) this.#advance(now);
  }

  getMap(): MapData { return structuredClone(this.#map); }

  /** Jediná projekce určená klientům. Viewer ID musí pocházet ze serverové autentizace. */
  view(viewerId: string) {
    this.#player(viewerId);
    const phantomId = this.#phantom().id;
    const revealSecrets = viewerId === phantomId || this.#phase === 'finished';
    const activePlayerId = this.#phase === 'placement' ? this.#nextPlacer()?.id ?? null
      : this.#phase === 'playing' ? this.#current().id : null;
    const history = this.#history.map(event => {
      switch (event.kind) {
        case 'placed': return { kind: event.kind, playerId: event.playerId, station: event.station };
        case 'left': return { kind: event.kind, playerId: event.playerId };
        case 'finished': return { kind: event.kind, winner: event.winner, reason: event.reason };
        case 'timeout': return { kind: event.kind, playerId: event.playerId, turn: event.turn, reveal: event.reveal };
        case 'move': {
          const publicEvent = { kind: event.kind, playerId: event.playerId, size: event.size,
            transports: event.steps.map(s => s.type), turn: event.turn, reveal: event.reveal };
          return event.playerId !== phantomId || revealSecrets
            ? { ...publicEvent, from: event.from, steps: event.steps }
            : publicEvent;
        }
      }
    });
    return structuredClone({
      id: this.id, mapId: this.#map.id, rulesVersion: this.rulesVersion, mode: this.mode,
      phase: this.#phase, activePlayerId, deadline: this.#deadline,
      phantomTurns: this.#phantomTurns, phantomMoves: this.#phantomMoves,
      lastReveal: this.#lastReveal, result: this.#result,
      players: this.#players.map(p => ({
        id: p.id, name: p.name, role: p.role, active: p.active, doubles: p.doubles, triples: p.triples,
        position: p.role !== 'phantom' || revealSecrets ? p.position : this.#publicPosition,
      })),
      legalSteps: this.#phase === 'playing' && activePlayerId === viewerId ? this.#options(this.#player(viewerId)) : [],
      history,
    });
  }
}
