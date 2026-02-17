const path = require('path');
const express = require('express');
const http = require('http');
const WebSocket = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve static files from current folder
app.use(express.static(path.join(__dirname)));

const PORT = process.env.PORT || 3000;

// Simple in-memory rooms map
const rooms = new Map();

function makeId() {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

function broadcastRoom(roomCode, data, exceptWs = null) {
  const room = rooms.get(roomCode);
  if (!room) return;
  [...room.clients, room.host].forEach((ws) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || ws === exceptWs) return;
    try { ws.send(JSON.stringify(data)); } catch (e) { }
  });
}

wss.on('connection', function connection(ws, req) {
  ws.id = Math.random().toString(36).slice(2, 10);
  ws.roomCode = null;

  ws.on('message', function incoming(message) {
    let data;
    try { data = JSON.parse(message); } catch (e) { return; }

    const type = data.type;

    if (type === 'create_room') {
      // create a room and register this ws as host
      let code;
      do { code = makeId(); } while (rooms.has(code));
      const room = { code, host: ws, clients: [], bets: {}, running: false };
      rooms.set(code, room);
      ws.roomCode = code;
      ws.isHost = true;
      ws.send(JSON.stringify({ type: 'room_created', code }));
      console.log('Room created', code);
      return;
    }

    if (type === 'join') {
      const code = String(data.code || '').trim();
      const room = rooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'joined', success: false, reason: 'Room not found' }));
        return;
      }
      room.clients.push(ws);
      ws.roomCode = code;
      ws.isHost = false;
      ws.playerId = ws.id;
      ws.send(JSON.stringify({ type: 'joined', success: true, code }));
      // notify everyone in room
      broadcastRoom(code, { type: 'player_joined', playerId: ws.playerId, count: room.clients.length });
      console.log(`Client ${ws.playerId} joined ${code}`);
      return;
    }

    // For other messages, require roomCode
    const roomCode = ws.roomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;

    if (type === 'place_bet') {
      const bet = Number(data.bet) || 0;
      room.bets[ws.playerId] = bet;
      // send to host and others
      broadcastRoom(roomCode, { type: 'bet_placed', playerId: ws.playerId, bet });
      return;
    }

    if (type === 'start_round') {
      // host starting the round
      if (ws !== room.host) return;
      room.running = true;
      room.bets = {}; // reset bets; host may include initial bets
      // broadcast the start with included payload (host pre-computed crashMultiplier, duration)
      broadcastRoom(roomCode, { type: 'round_started', crashMultiplier: data.crashMultiplier, duration: data.duration });
      return;
    }

    if (type === 'tick') {
      // host sends tick updates -> broadcast to players
      if (ws !== room.host) return;
      broadcastRoom(roomCode, { type: 'tick', multiplier: data.multiplier });
      return;
    }

    if (type === 'cashout') {
      // a player cashes out
      const playerId = ws.playerId || ws.id;
      broadcastRoom(roomCode, { type: 'player_cashed', playerId, multiplier: data.multiplier });
      return;
    }

    if (type === 'round_end') {
      // host notifies round end
      if (ws !== room.host) return;
      room.running = false;
      broadcastRoom(roomCode, { type: 'round_ended', crashAt: data.crashAt });
      return;
    }
  });

  ws.on('close', function() {
    const code = ws.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    if (ws === room.host) {
      // close room and notify clients
      broadcastRoom(code, { type: 'room_closed' });
      room.clients.forEach(c => { try { c.close(); } catch (e) {} });
      rooms.delete(code);
      console.log('Room closed', code);
      return;
    }
    // remove from clients
    room.clients = room.clients.filter(c => c !== ws);
    broadcastRoom(code, { type: 'player_left', playerId: ws.playerId, count: room.clients.length });
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
