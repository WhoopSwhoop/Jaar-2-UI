// client.js - simple WebSocket client wrapper for Crash Shots
(function(){
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);

  const net = {
    ws,
    connected: false,
    isHost: false,
    code: null,
    send(payload){
      try { ws.send(JSON.stringify(payload)); } catch (e) { console.warn('WS send', e); }
    },
    onmessage: (m) => {}
  };

  ws.addEventListener('open', ()=>{
    net.connected = true;
    console.log('Connected to server');
  });

  ws.addEventListener('message', (ev)=>{
    let data;
    try { data = JSON.parse(ev.data); } catch (e) { return; }
    // top-level hook
    if (typeof net.onmessage === 'function') net.onmessage(data);
  });

  // expose basic helpers
  window.net = net;

  // Wire simple UI controls if present
  window.addEventListener('DOMContentLoaded', ()=>{
    const hostBtn = document.getElementById('hostBtn');
    const joinBtn = document.getElementById('joinBtn');
    const roomCodeDisplay = document.getElementById('roomCode');
    const joinInput = document.getElementById('joinCode');
    const netStatus = document.getElementById('netStatus');

    function updateStatus(){
      if(netStatus) netStatus.textContent = net.isHost ? `Host (${net.code || '—'})` : (net.code? `Joined ${net.code}` : (net.connected? 'Connected' : 'Offline'));
      if(roomCodeDisplay) roomCodeDisplay.textContent = net.code || '—';
    }

    if(hostBtn) hostBtn.addEventListener('click', ()=>{
      net.send({ type: 'create_room' });
    });

    if(joinBtn) joinBtn.addEventListener('click', ()=>{
      const code = (joinInput && joinInput.value) ? joinInput.value.trim() : '';
      if(!code) { alert('Enter room code'); return; }
      net.send({ type: 'join', code });
    });

    // handle incoming messages
    net.onmessage = (msg) => {
      // console.log('net msg', msg);
      if(msg.type === 'room_created'){
        net.isHost = true; net.code = msg.code; updateStatus();
        if(roomCodeDisplay) roomCodeDisplay.textContent = msg.code;
      }
      if(msg.type === 'joined'){
        if(msg.success){ net.isHost = false; net.code = msg.code; updateStatus(); }
        else alert('Failed to join: ' + (msg.reason || 'unknown'));
      }
      if(msg.type === 'round_started'){
        // call game hook
        if(window.game && typeof window.game.onRoundStart === 'function') window.game.onRoundStart(msg);
      }
      if(msg.type === 'tick'){
        if(window.game && typeof window.game.setRemoteMultiplier === 'function') window.game.setRemoteMultiplier(msg.multiplier);
      }
      if(msg.type === 'player_joined'){
        if(window.game && typeof window.game.handlePlayerJoined === 'function') window.game.handlePlayerJoined(msg);
      }
      if(msg.type === 'bet_placed'){
        if(window.game && typeof window.game.handleBetPlaced === 'function') window.game.handleBetPlaced(msg);
      }
      if(msg.type === 'player_cashed'){
        if(window.game && typeof window.game.handlePlayerCashed === 'function') window.game.handlePlayerCashed(msg);
      }
      if(msg.type === 'round_ended'){
        if(window.game && typeof window.game.onRoundEnd === 'function') window.game.onRoundEnd(msg);
      }
      if(msg.type === 'room_closed'){
        alert('Host closed the room');
        location.reload();
      }
    };

    updateStatus();
  });

})();
