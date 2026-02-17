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
    const playersListEl = document.getElementById('playersList');
    const displayNameInput = document.getElementById('displayName');
    const setNameBtn = document.getElementById('setNameBtn');
    const restartBtnNet = document.getElementById('restartBtnNet');
    const scoreModal = document.getElementById('scoreModal');
    const scoreList = document.getElementById('scoreList');
    const scoreRestart = document.getElementById('scoreRestart');
    const closeScore = document.getElementById('closeScore');

    function updateStatus(){
      if(netStatus) netStatus.textContent = net.isHost ? `Host (${net.code || '—'})` : (net.code? `Joined ${net.code}` : (net.connected? 'Connected' : 'Offline'));
      if(roomCodeDisplay) roomCodeDisplay.textContent = net.code || '—';
      if(restartBtnNet) restartBtnNet.style.display = net.isHost ? 'inline-flex' : 'none';
    }

    if(hostBtn) hostBtn.addEventListener('click', ()=>{
      net.send({ type: 'create_room' });
    });

    if(joinBtn) joinBtn.addEventListener('click', ()=>{
      const code = (joinInput && joinInput.value) ? joinInput.value.trim() : '';
      if(!code) { alert('Enter room code'); return; }
      net.send({ type: 'join', code });
    });

    if(setNameBtn){ setNameBtn.addEventListener('click', ()=>{ const n = (displayNameInput.value||'').trim().slice(0,32); if(!n) return; net.send({ type: 'change_name', name: n }); }); }
    if(restartBtnNet){ restartBtnNet.addEventListener('click', ()=>{ if(!net.isHost){ alert('Only host can restart'); return; } net.send({ type: 'restart_game' }); }); }
    if(scoreRestart){ scoreRestart.addEventListener('click', ()=>{ if(!net.isHost){ alert('Only host can restart'); return; } net.send({ type: 'restart_game' }); if(scoreModal) scoreModal.hidden = true; }); }
    if(closeScore){ closeScore.addEventListener('click', ()=>{ if(scoreModal) scoreModal.hidden = true; }); }


    // QR / sharing
    const qrBtn = document.getElementById('qrBtn');
    const qrModal = document.getElementById('qrModal');
    const qrImage = document.getElementById('qrImage');
    const shareUrlInput = document.getElementById('shareUrl');
    const copyShare = document.getElementById('copyShare');
    const closeQr = document.getElementById('closeQr');

    if(qrBtn){
      qrBtn.addEventListener('click', async ()=>{
        try{
          const res = await fetch('/host-ip');
          const info = await res.json();
          const ip = info.ip || location.hostname;
          const port = location.port || '3000';
          const url = `http://${ip}:${port}/crash.html`;
          const qrUrl = `/qr?data=${encodeURIComponent(url)}`;

          // prepare UI
          if(document.getElementById('qrCanvas')) document.getElementById('qrCanvas').innerHTML = '';
          if(qrImage){ qrImage.style.display = 'none'; qrImage.src = qrUrl; }
          if(shareUrlInput) shareUrlInput.value = url;

          // image load handlers: show/hide fallback
          if(qrImage){
            qrImage.onerror = ()=>{
              qrImage.style.display = 'none';
              if(document.getElementById('qrCanvas')) document.getElementById('qrCanvas').textContent = 'QR unavailable — copy URL below';
            };
            qrImage.onload = ()=>{
              if(document.getElementById('qrCanvas')) document.getElementById('qrCanvas').innerHTML = '';
              qrImage.style.display = 'block';
            };
          }

          // also render a client-side canvas QR if library present (optional)
          if(typeof QRCode === 'function' && document.getElementById('qrCanvas')){
            try{ new QRCode(document.getElementById('qrCanvas'), { text: url, width: 220, height: 220 }); }catch(e){ /* ignore */ }
          }

          if(qrModal) qrModal.hidden = false;
        }catch(err){
          alert('Could not determine host IP — make sure server is running.');
        }
      });
    }

    if(copyShare){
      copyShare.addEventListener('click', async ()=>{
        const url = shareUrlInput.value;
        try{ await navigator.clipboard.writeText(url); alert('Copied'); }
        catch(e){ shareUrlInput.select(); document.execCommand('copy'); alert('Copied'); }
      });
    }
    if(closeQr){ closeQr.addEventListener('click', ()=>{ if(qrModal) qrModal.hidden = true; }); }
    if(qrModal){ qrModal.addEventListener('click', (ev)=>{ if(ev.target === qrModal) qrModal.hidden = true; }); }

    // handle incoming messages
    net.onmessage = (msg) => {
      // console.log('net msg', msg);
      if(msg.type === 'room_created'){
        net.isHost = true; net.code = msg.code; net.playerId = msg.playerId; updateStatus();
        if(roomCodeDisplay) roomCodeDisplay.textContent = msg.code;
      }
      if(msg.type === 'joined'){
        if(msg.success){ net.isHost = false; net.code = msg.code; net.playerId = msg.playerId; updateStatus(); }
        else alert('Failed to join: ' + (msg.reason || 'unknown'));
      }

      if(msg.type === 'player_list'){
        // update UI player list
        if(typeof window.game?.handlePlayerList === 'function') window.game.handlePlayerList(msg);
        // prefill local display name input if available
        try{ if(net.playerId && msg.players){ const me = msg.players.find(p=>p.id===net.playerId); if(me && displayNameInput) displayNameInput.value = me.name; } }catch(e){}
      }

      if(msg.type === 'round_started'){
        if(window.game && typeof window.game.onRoundStart === 'function') window.game.onRoundStart(msg);
      }
      if(msg.type === 'tick'){
        if(window.game && typeof window.game.setRemoteMultiplier === 'function') window.game.setRemoteMultiplier(msg.multiplier);
      }
      if(msg.type === 'player_cashed'){
        if(window.game && typeof window.game.handlePlayerCashed === 'function') window.game.handlePlayerCashed(msg);
      }
      if(msg.type === 'round_ended'){
        if(window.game && typeof window.game.onRoundEnd === 'function') window.game.onRoundEnd(msg);
      }

      if(msg.type === 'game_over'){
        // show scoreboard
        if(scoreList){ scoreList.innerHTML = ''; msg.scoreboard.forEach((s,i)=>{ const row = document.createElement('div'); row.style.display='flex'; row.style.justifyContent='space-between'; row.style.padding='6px 0'; row.innerHTML = `<div>${i+1}. ${s.name}</div><div>${s.balance} shots</div>`; scoreList.appendChild(row); }); }
        if(scoreModal) scoreModal.hidden = false;
        if(scoreRestart) scoreRestart.style.display = net.isHost ? 'inline-flex' : 'none';
      }

      if(msg.type === 'game_reset'){
        if(scoreModal) scoreModal.hidden = true;
        if(window.game && typeof window.game.resetGame === 'function') window.game.resetGame();
      }

      if(msg.type === 'room_closed'){
        alert('Host closed the room');
        location.reload();
      }
    };

    updateStatus();
  });

})();
