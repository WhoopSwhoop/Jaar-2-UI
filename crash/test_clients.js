const WebSocket = require('ws');

function wait(ms){ return new Promise(r=>setTimeout(r, ms)); }

(async ()=>{
  const host = new WebSocket('ws://127.0.0.1:3000');
  host.on('open', ()=>{ console.log('host connected'); host.send(JSON.stringify({type:'create_room'})); });
  host.on('message', (m)=>{ const msg=JSON.parse(m); console.log('host <-', msg); if(msg.type==='room_created'){ const code=msg.code; setTimeout(()=>{
      const p = new WebSocket('ws://127.0.0.1:3000');
      p.on('open', ()=>{ p.send(JSON.stringify({type:'join', code})); });
      p.on('message', (mm)=>{ const mmj=JSON.parse(mm); console.log('player <-', mmj); if(mmj.type==='joined' && mmj.success){ p.send(JSON.stringify({type:'change_name', name:'Alice'})); p.send(JSON.stringify({type:'place_bet', bet:1})); host.send(JSON.stringify({type:'place_bet', bet:2})); setTimeout(()=>{ host.send(JSON.stringify({type:'start_round'})); }, 500);
      }
      if(mmj.type==='tick'){ /* ignore */ }
      if(mmj.type==='player_cashed'){ console.log('player cashed', mmj); }
      if(mmj.type==='round_ended'){ console.log('round_end', mmj); }
      });
    },300);
  }});
  host.on('message', (m)=>{ const msg = JSON.parse(m); if(msg.type==='round_started'){ console.log('server started round'); }
  if(msg.type==='tick'){ if(msg.multiplier>1.2){ console.log('host auto cash'); host.send(JSON.stringify({type:'cashout'})); } }
  if(msg.type==='game_over'){ console.log('GAME OVER', msg.scoreboard); process.exit(0); }
  });

})();
