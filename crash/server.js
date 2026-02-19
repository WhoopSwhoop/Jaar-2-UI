const path = require('path');
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const os = require('os');
const QRCodeLib = require('qrcode');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve static files from current folder
app.use(express.static(path.join(__dirname)));

// Return the host machine's LAN IPv4 address (best-effort)
function getHostIp(){
  const ifaces = os.networkInterfaces();
  // prefer private ranges
  for(const name of Object.keys(ifaces)){
    for(const iface of ifaces[name]){
      if(iface.family === 'IPv4' && !iface.internal){
        if(/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(iface.address)) return iface.address;
      }
    }
  }
  // fallback to any non-internal IPv4
  for(const name of Object.keys(ifaces)){
    for(const iface of ifaces[name]){
      if(iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return null;
}

app.get('/host-ip', (req, res) => {
  const ip = getHostIp();
  res.json({ ip: ip || req.socket.localAddress || null });
});

// QR generation endpoint (returns PNG)
app.get('/qr', async (req, res) => {
  const data = String(req.query.data || '');
  if (!data) return res.status(400).send('missing data');
  try {
    const dataUrl = await QRCodeLib.toDataURL(data, { width: 300, margin: 1 });
    const base64 = dataUrl.split(',')[1];
    const buf = Buffer.from(base64, 'base64');
    res.setHeader('Content-Type', 'image/png');
    res.send(buf);
  } catch (err) {
    res.status(500).send('qr failed');
  }
});

const PORT = process.env.PORT || 3000;

// Simple in-memory rooms map
const rooms = new Map();

const COLOR_PALETTE = ['#e6194b','#3cb44b','#ffe119','#4363d8','#f58231','#911eb4','#46f0f0','#f032e6','#bcf60c','#fabebe','#008080','#e6beff','#9a6324','#fffac8','#800000','#aaffc3','#808000','#ffd8b1','#000075','#808080'];
function pickColorForRoom(room){
  const used = new Set(Object.values(room.players || {}).map(p => p.color).filter(Boolean));
  for(const c of COLOR_PALETTE) if(!used.has(c)) return c;
  return COLOR_PALETTE[Math.floor(Math.random()*COLOR_PALETTE.length)];
}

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

// send canonical player list for the room
function broadcastPlayerList(roomCode){
  const room = rooms.get(roomCode);
  if(!room) return;
  const players = Object.values(room.players || {}).map(p=>({
    id: p.id, name: p.name, balance: p.balance, bet: p.bet || 0, cashed: !!p.cashed, isHost: !!p.isHost, color: p.color || null
  }));
  const payload = { type: 'player_list', players, round: room.roundsPlayed || 0, maxRounds: room.maxRounds || 5, running: !!room.running };
  broadcastRoom(roomCode, payload);
}

wss.on('connection', function connection(ws, req) {
  ws.id = Math.random().toString(36).slice(2, 10);
  ws.roomCode = null;

  ws.on('message', function incoming(message) {
    let data;
    try { data = JSON.parse(message); } catch (e) { return; }

    const type = data.type;

    if (type === 'create_room') {
      // create a room and register this ws as host + host player entry
      let code; do { code = makeId(); } while (rooms.has(code));
      const START_BALANCE = 10;
      const room = {
        code,
        host: ws,
        clients: [],
        players: {},
        running: false,
        roundsPlayed: 0,
        maxRounds: 5,
        timer: null,
        crashMultiplier: 1,
        duration: 0,
        growthRate: 0,
        startTime: 0
      };
      // add host as a player (assign a color)
      ws.playerId = ws.id;
      const hostColor = pickColorForRoom(room);
      room.players[ws.playerId] = { id: ws.playerId, name: 'Host', balance: START_BALANCE, bet:0, cashed:false, isHost:true, color: hostColor };
      rooms.set(code, room);
      ws.roomCode = code; ws.isHost = true;
      ws.send(JSON.stringify({ type: 'room_created', code, playerId: ws.playerId }));
      broadcastPlayerList(code);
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
      ws.roomCode = code;
      ws.playerId = ws.id;
      ws.isHost = false;
      // create a player record (assign color)
      const START_BALANCE = 10;
      const playerColor = pickColorForRoom(room);
      room.players[ws.playerId] = { id: ws.playerId, name: `Player-${ws.playerId.slice(0,4)}`, balance: START_BALANCE, bet:0, cashed:false, isHost:false, color: playerColor };
      room.clients.push(ws);
      ws.send(JSON.stringify({ type: 'joined', success: true, code, playerId: ws.playerId }));
      broadcastPlayerList(code);
      console.log(`Client ${ws.playerId} joined ${code}`);
      return;
    }

    // For other messages, require roomCode
    const roomCode = ws.roomCode; if (!roomCode) return; const room = rooms.get(roomCode); if (!room) return;

    if (type === 'change_name'){
      const name = String(data.name || '').trim().slice(0,32) || room.players[ws.playerId].name;
      room.players[ws.playerId].name = name;
      broadcastPlayerList(roomCode);
      return;
    }

    if (type === 'place_bet') {
      const bet = Math.floor(Number(data.bet) || 0);
      const player = room.players[ws.playerId];
      if (!player) return;
      if (room.running) { ws.send(JSON.stringify({ type: 'error', message: 'Round already running' })); return; }
      if (bet <= 0) { ws.send(JSON.stringify({ type: 'error', message: 'Invalid bet' })); return; }
      if (bet > player.balance){ ws.send(JSON.stringify({ type:'error', message:'Not enough balance' })); return; }
      // set bet and deduct balance
      player.bet = bet; player.balance -= bet; player.cashed = false;
      broadcastPlayerList(roomCode);
      broadcastRoom(roomCode, { type: 'bet_placed', playerId: ws.playerId, bet });
      return;
    }

    if (type === 'start_round') {
      if (ws !== room.host) return;
      if (room.running) return;
      if ((room.roundsPlayed || 0) >= room.maxRounds) return;
      // prepare round server-side
      const min = 1.01, max = 25; const u = Math.random();
      const crashMultiplier = Math.exp(Math.log(min) + u * (Math.log(max) - Math.log(min)));
      const crashMul = Math.max(1.01, Math.round(crashMultiplier * 100) / 100);
      const duration = 2 + Math.random() * 5;
      room.crashMultiplier = crashMul; room.duration = duration; room.growthRate = Math.log(crashMul) / duration; room.startTime = Date.now();
      room.running = true; room.roundsPlayed = (room.roundsPlayed || 0) + 1;
      // broadcast start and player list (bets are already deducted on place_bet)
      broadcastRoom(roomCode, { type: 'round_started', crashMultiplier: room.crashMultiplier, duration: room.duration, round: room.roundsPlayed });
      broadcastPlayerList(roomCode);
      // tick loop
      if (room.timer) clearInterval(room.timer);
      room.timer = setInterval(()=>{
        const t = (Date.now() - room.startTime)/1000;
        let m = Math.exp(room.growthRate * t); if (m < 1) m = 1;
        broadcastRoom(roomCode, { type: 'tick', multiplier: Number(m.toFixed(3)) });
        if (t >= room.duration){
          // round end
          clearInterval(room.timer); room.timer = null; room.running = false;
          // players who didn't cash lose their bet (already deducted)
          Object.values(room.players).forEach(p=>{ p.bet = 0; p.cashed = false; });
          broadcastRoom(roomCode, { type: 'round_ended', crashAt: room.crashMultiplier });
          broadcastPlayerList(roomCode);
          // check for game end
          if ((room.roundsPlayed || 0) >= room.maxRounds){
            const scoreboard = Object.values(room.players).map(p=>({ id:p.id, name:p.name, balance:p.balance }));
            scoreboard.sort((a,b)=>b.balance - a.balance);
            broadcastRoom(roomCode, { type: 'game_over', scoreboard });
          }
        }
      }, 100);
      return;
    }

    if (type === 'cashout'){
      const player = room.players[ws.playerId]; if(!player || !room.running || !player.bet) return;
      // compute current multiplier server-side
      const t = (Date.now() - room.startTime)/1000; let m = Math.exp(room.growthRate * t); if (m < 1) m = 1; if(t>=room.duration) m = room.crashMultiplier;
      if (player.cashed) return;
      const winShots = Math.floor(player.bet * m);
      player.balance += winShots; player.cashed = true; player.bet = 0;
      broadcastRoom(roomCode, { type: 'player_cashed', playerId: player.id, multiplier: Number(m.toFixed(2)), win: winShots });
      broadcastPlayerList(roomCode);
      return;
    }

    if (type === 'restart_game'){
      if (ws !== room.host) return;
      // reset rounds and balances
      Object.values(room.players).forEach(p=>{ p.balance = 10; p.bet = 0; p.cashed = false; });
      room.roundsPlayed = 0; room.running = false;
      broadcastRoom(roomCode, { type: 'game_reset' });
      broadcastPlayerList(roomCode);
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
    // remove from clients and player list
    room.clients = room.clients.filter(c => c !== ws);
    if (ws.playerId && room.players && room.players[ws.playerId]) delete room.players[ws.playerId];
    broadcastPlayerList(code);
  });
});

const { exec } = require('child_process');

server.listen(PORT, () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
  const hostIp = getHostIp();
  if (hostIp) {
    const url = `http://${hostIp}:${PORT}/crash.html`;
    console.log(`Open this on your phone: ${url}`);
    // try to open default browser (Windows)
    try { exec(`start "" "${url}"`); } catch (e) { }
  }
});
