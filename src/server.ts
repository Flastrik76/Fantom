import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { Game, GameError } from './game.js';
import type { MapData, Mode, Role, Move } from './game.js';

type Member = { id: string; name: string; role: Role; locked: boolean };
type Room = { code: string; mode: Mode; revision: number; members: Member[]; lastActivity: number; game?: Game };
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const root = fileURLToPath(new URL('../', import.meta.url));
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateRoomCode(): string {
  const bytes = randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[bytes[i]! & 31];
  return code;
}
export async function createApp(clock = Date.now) {
  const map = JSON.parse(await readFile(resolve(root, 'data/maps/river-city-v2.json'), 'utf8')) as MapData;
  const rooms = new Map<string, Room>();
  const sessions = new Map<string, { room: Room; member: Member }>();
  const files: Record<string, [string, string]> = {
    '/': ['public/index.html', 'text/html; charset=utf-8'],
    '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
    '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
    '/identity.css': ['public/identity.css', 'text/css; charset=utf-8'],
    '/map-night.jpg': ['public/map-night.jpg', 'image/jpeg'],
    '/manifest.json': ['public/manifest.json', 'application/manifest+json; charset=utf-8'],
    '/sw.js': ['public/sw.js', 'text/javascript; charset=utf-8'],
    '/icon.svg': ['public/icon.svg', 'image/svg+xml'],
  };
  function check(value: unknown, code: string): asserts value { if (!value) throw new GameError(code); }
  function tick(room: Room) { if (room.game?.expireTurn(clock())) room.revision++; }
  function cleanup() {
    const now = clock();
    for (const [code, room] of rooms) {
      if (now - room.lastActivity > ROOM_TTL_MS) {
        rooms.delete(code);
        for (const [token, s] of sessions) if (s.room === room) sessions.delete(token);
      }
    }
  }
  const timer = setInterval(() => { for (const room of rooms.values()) tick(room); cleanup(); }, 500);
  timer.unref();
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'");
    const json = (status: number, value: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    try {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (req.method === 'GET' && path === '/health') { json(200, { ok: true }); return; }
      if (req.method === 'GET' && files[path]) {
        const [file, mime] = files[path];
        res.setHeader('Content-Type', mime); res.end(await readFile(resolve(root, file))); return;
      }
      if (req.method === 'GET' && path === '/api/map') { json(200, map); return; }
      check(path === '/api/state' || path === '/api/action', 'NOT_FOUND');
      check((path === '/api/state' && req.method === 'GET') || (path === '/api/action' && req.method === 'POST'), 'METHOD_NOT_ALLOWED');
      let body: Record<string, unknown> = {};
      if (req.method === 'POST') {
        check(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON_REQUIRED');
        if (req.headers.origin) {
          const allowed = [`http://${req.headers.host}`, `https://${req.headers.host}`];
          check(allowed.includes(req.headers.origin), 'BAD_ORIGIN');
        }
        let raw = '';
        for await (const chunk of req) { raw += chunk; check(Buffer.byteLength(raw) <= 8192, 'BODY_TOO_LARGE'); }
        try { body = JSON.parse(raw); } catch { throw new GameError('INVALID_JSON'); }
        check(body && typeof body === 'object' && !Array.isArray(body), 'INVALID_JSON');
      }
      if (body.action === 'create' || body.action === 'join') {
        check(typeof body.name === 'string' && body.name.trim().length > 0 && body.name.length <= 64, 'INVALID_NAME');
        check(sessions.size < 500, 'SERVER_FULL');
        let room: Room;
        if (body.action === 'create') {
          check(body.mode === 'quick' || body.mode === 'relaxed', 'INVALID_MODE');
          let code: string; do { code = generateRoomCode(); } while (rooms.has(code));
          room = { code, mode: body.mode, revision: 0, members: [], lastActivity: clock() }; rooms.set(code, room);
        } else {
          const found = rooms.get(String(body.code).trim().toUpperCase());
          check(found && !found.game && found.members.length < 5, 'ROOM_UNAVAILABLE'); room = found;
        }
        const member: Member = { id: randomUUID(), name: body.name.trim(), role: 'detective', locked: false };
        room.members.push(member); room.revision++; room.lastActivity = clock();
        const token = randomBytes(32).toString('hex'); sessions.set(token, { room, member });
        json(201, { token }); return;
      }
      const session = sessions.get(req.headers.authorization?.replace(/^Bearer /, '') ?? '');
      check(session, 'UNAUTHORIZED');
      const { room, member } = session;
      tick(room);
      if (req.method === 'POST') {
        check(body.revision === room.revision, 'STALE_STATE');
        switch (body.action) {
          case 'role':
            check(!room.game && !member.locked, 'ROLE_LOCKED');
            check(body.role === 'phantom' || body.role === 'detective', 'INVALID_ROLE');
            member.role = body.role; break;
          case 'lock':
            check(!room.game, 'ALREADY_STARTED');
            check(member.role !== 'phantom' || !room.members.some(p => p.id !== member.id && p.locked && p.role === 'phantom'), 'PHANTOM_TAKEN');
            check(member.role !== 'detective' || room.members.filter(p => p.id !== member.id && p.locked && p.role === 'detective').length < 4, 'DETECTIVES_FULL');
            member.locked = true; break;
          case 'start':
            check(!room.game && room.members[0]?.id === member.id, 'HOST_ONLY');
            check(room.members.every(p => p.locked), 'ROLES_NOT_LOCKED');
            room.game = new Game({ id: room.code, map, players: room.members, mode: room.mode, now: clock() }); break;
          case 'replay':
            check(room.game && room.members[0]?.id === member.id, 'HOST_ONLY');
            check(room.game.view(member.id).phase === 'finished', 'GAME_NOT_FINISHED');
            room.game = new Game({ id: room.code, map, players: room.members, mode: room.mode, now: clock() }); break;
          case 'place': check(room.game, 'NOT_STARTED'); room.game.place(member.id, body.station as number, clock()); break;
          case 'move': check(room.game, 'NOT_STARTED'); room.game.move(member.id, body.move as Move, clock()); break;
          case 'leave': check(room.game, 'NOT_STARTED'); room.game.leave(member.id, clock()); break;
          default: throw new GameError('UNKNOWN_ACTION');
        }
        room.revision++;
        room.lastActivity = clock();
      }
      json(200, { code: room.code, mode: room.mode, revision: room.revision, selfId: member.id,
        hostId: room.members[0]!.id, members: room.members, serverTime: clock(), game: room.game?.view(member.id) ?? null });
    } catch (error) {
      const code = error instanceof GameError ? error.code : 'INTERNAL_ERROR';
      if (!(error instanceof GameError)) console.error(error);
      json(code === 'UNAUTHORIZED' ? 401 : code === 'NOT_FOUND' ? 404 : code === 'INTERNAL_ERROR' ? 500 : 400, { error: code });
    }
  });
  server.on('close', () => clearInterval(timer));
  server.requestTimeout = 10_000;
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createApp();
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  server.listen(port, host, () => console.log(`Fantom: http://${host}:${port}`));
}
