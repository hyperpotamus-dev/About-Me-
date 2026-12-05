(function(){
  var cv=document.getElementById('pitch'), ctx=cv.getContext('2d'), stage=document.getElementById('stage');
  var info=document.getElementById('kickinfo'), res=document.getElementById('result');
  var resTitle=document.getElementById('resTitle'), resSub=document.getElementById('resSub');
  var pad=document.getElementById('pad'), knob=document.getElementById('knob');
  var curveVal=document.getElementById('curveVal'), liftVal=document.getElementById('liftVal');
  var shootBtn=document.getElementById('shootBtn');
  // world units are yards. Goal line at z = K.dz, ball starts at (K.bx, 0)
  var GW=4, GH=2.67, BR=0.11, PW=0.55, PH=2.1, JUMP=0.65, TOUCH=1.65, CAMY=2.4, CAMB=6, MAXCURL=3.2;
  var WALL_KIT='#d63a2f', WALL_SHORTS='#ffffff', GK_KIT='#7b4fe0', GK_SHORTS='#1b1440';
  var SKINS=['#f1c6a0','#c98f62','#8d5a3b','#e8b48a','#a8714a'];
  var W=0,H=0,F=1,H0=0,dpr=1, time=0;
  var K=null, state='aim', power=0, aim={x:0,y:0}, shot=null, lastSpot=-1, dragging=false;
  var curve={x:0,y:0};
  var stats={goals:0,shots:0,streak:0,best:0};
  var crowd=[]; for(var i=0;i<320;i++) crowd.push([Math.random(),Math.random(),Math.floor(Math.random()*5)]);
  var CROWD=['#ffcc1a','#e23b2e','#f7fbf4','#3b6fd6','#1d2b22'];

  var SPOTS=[
    {name:'Central', bx:0, dz:20, n:function(){return 4}},
    {name:'Central', bx:0, dz:25, n:function(){return 3}},
    {name:'Half-left', bx:-12, dz:19, n:function(){return 2+Math.round(Math.random())}},
    {name:'Half-right', bx:12, dz:19, n:function(){return 2+Math.round(Math.random())}}
  ];

  function clamp(v,a,b){return v<a?a:v>b?b:v}

  /* ---------- curve box ---------- */
  function renderPad(){
    knob.style.left=((curve.x+1)/2*100)+'%';
    knob.style.top=((1-curve.y)/2*100)+'%';
    var ax=Math.abs(curve.x);
    curveVal.textContent = ax<0.08 ? 'Straight ahead' : 'Bends '+(curve.x>0?'right':'left')+(ax<0.5?' a little':' a lot');
    liftVal.textContent = curve.y>0.45 ? 'Aim high' : curve.y<-0.45 ? 'Aim low' : 'Middle height';
  }
  function padFromEvent(ev){
    var r=pad.getBoundingClientRect();
    var x=clamp((ev.clientX-r.left)/r.width*2-1,-1,1), y=clamp(1-(ev.clientY-r.top)/r.height*2,-1,1);
    if(Math.abs(x)<0.08) x=0; if(Math.abs(y)<0.08) y=0;
    curve.x=x; curve.y=y; renderPad();
  }
  var padDrag=false;
  pad.addEventListener('pointerdown',function(ev){ev.preventDefault(); padDrag=true; try{pad.setPointerCapture(ev.pointerId)}catch(e){} padFromEvent(ev);});
  pad.addEventListener('pointermove',function(ev){ if(padDrag) padFromEvent(ev); });
  pad.addEventListener('pointerup',function(){padDrag=false;});
  pad.addEventListener('pointercancel',function(){padDrag=false;});
  document.getElementById('centreBtn').addEventListener('click',function(){curve.x=0;curve.y=0;renderPad();});
  renderPad();

  function newKick(){
    var idx; do{idx=Math.floor(Math.random()*SPOTS.length)}while(idx===lastSpot);
    lastSpot=idx;
    var sp=SPOTS[idx], bx=sp.bx, dz=sp.dz, n=sp.n();
    var dist=Math.hypot(bx,dz);
    K={bx:bx,dz:dz,n:n,dist:dist,dx:-bx/dist,dzu:dz/dist,name:sp.name,camT:0};
    // wall lines up 10 yards away, covering one half (central) or the near post (wide)
    var wallAim = bx===0 ? (Math.random()<.5?-1:1)*1.6 : Math.sign(bx)*3.0;
    var lx=wallAim-bx, lz=dz, ll=Math.hypot(lx,lz); lx/=ll; lz/=ll;
    var C={x:bx+lx*10, z:lz*10}, u={x:lz, z:-lx};
    K.C=C; K.u=u; K.nrm={x:lx,z:lz}; K.players=[];
    for(var i=0;i<n;i++){
      var v=(i-(n-1)/2)*PW;
      K.players.push({x:C.x+u.x*v, z:C.z+u.z*v, v:v, skin:SKINS[(i+idx)%SKINS.length]});
    }
    // keeper stands in the middle of the part of the goal the wall does not cover
    var half=n*PW/2;
    function onGoal(E){return bx+(E.x-bx)*dz/E.z}
    var g1=onGoal({x:C.x+u.x*half,z:C.z+u.z*half}), g2=onGoal({x:C.x-u.x*half,z:C.z-u.z*half});
    var c0=clamp(Math.min(g1,g2),-GW,GW), c1=clamp(Math.max(g1,g2),-GW,GW);
    var L1=c0+GW, L2=GW-c1;
    K.kx=(L1>L2 ? (-GW+c0)/2 : (c1+GW)/2)*0.7;
    info.textContent=sp.name+' · '+Math.round(dist)+' yards · '+n+' in the wall';
    shot=null; state='aim'; power=0;
    res.classList.remove('show');
    setCam(0);
  }

  // camera looks from behind the ball at a point on the goal line; that point is "straight ahead"
  function setCam(t){
    K.camT=clamp(t,-7,7);
    var vx=K.camT-K.bx, l=Math.hypot(vx,K.dz);
    K.dx=vx/l; K.dzu=K.dz/l;
  }
  function turnCam(dir){ if(K && state==='aim') setCam(K.camT+dir*0.75); }
  // where the aim box sends the ball on the goal line
  function aimTarget(){
    var sc=K.dist/20;
    return {tx:K.camT+curve.x*5*sc, ty:Math.max(0.1,1.3+curve.y*1.45)};
  }

  // world -> screen. Camera sits behind the ball, looking at the goal centre
  function viewDepth(x,z){return (x-K.bx)*K.dx + z*K.dzu + CAMB}
  function P(x,y,z){
    var rx=x-K.bx, vx=rx*K.dzu - z*K.dx, d=rx*K.dx + z*K.dzu + CAMB;
    return {x:W/2+vx*F/d, y:H0+(CAMY-y)*F/d, d:d, s:F/d};
  }
  // screen -> point on the goal plane
  function unproject(sx,sy){
    var a=(sx-W/2)/F, b=-(sy-H0)/F;
    var cx=K.bx-CAMB*K.dx, cz=-CAMB*K.dzu;
    var dirx=a*K.dzu+K.dx, dirz=-a*K.dx+K.dzu;
    var t=(K.dz-cz)/dirz;
    return {x:cx+t*dirx, y:CAMY+t*b};
  }

  function resize(){
    W=cv.clientWidth; H=cv.clientHeight; if(!W||!H) return;
    dpr=Math.min(window.devicePixelRatio||1,2);
    cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    F=1.3*W; H0=0.24*H;
  }

  function rr(x,y,w,h,r){ctx.beginPath(); if(ctx.roundRect) ctx.roundRect(x,y,w,h,r); else ctx.rect(x,y,w,h); ctx.fill();}

  function line3(a,b,col,w){
    var da=viewDepth(a[0],a[2]), db=viewDepth(b[0],b[2]), m=0.6;
    if(da<m&&db<m) return;
    if(da<m||db<m){
      var t=(m-da)/(db-da), c=[a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
      if(da<m) a=c; else b=c;
    }
    var p=P(a[0],a[1],a[2]), q=P(b[0],b[1],b[2]);
    ctx.strokeStyle=col; ctx.lineWidth=w; ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(q.x,q.y); ctx.stroke();
  }

  function drawPerson(cx,cy,s,ang,kit,shorts,skin,keeper,num){
    var h=PH*s, w=0.52*s;
    ctx.save(); ctx.translate(cx,cy); ctx.rotate(ang);
    ctx.fillStyle='#1b1b1b';
    rr(-w*0.42,h*0.12,w*0.32,h*0.38,w*0.08); rr(w*0.1,h*0.12,w*0.32,h*0.38,w*0.08);
    ctx.fillStyle=shorts; rr(-w*0.5,-h*0.02,w,h*0.18,w*0.08);
    if(keeper){
      ctx.fillStyle=kit;
      rr(-w*0.95,-h*0.62,w*0.24,h*0.32,w*0.1); rr(w*0.71,-h*0.62,w*0.24,h*0.32,w*0.1);
      ctx.fillStyle='#f7fbf4';
      ctx.beginPath(); ctx.arc(-w*0.83,-h*0.64,w*0.2,0,7); ctx.fill();
      ctx.beginPath(); ctx.arc(w*0.83,-h*0.64,w*0.2,0,7); ctx.fill();
    }
    ctx.fillStyle=kit; rr(-w*0.5,-h*0.37,w,h*0.37,w*0.18);
    if(!keeper){ctx.fillStyle='rgba(0,0,0,.18)'; rr(-w*0.42,-h*0.2,w*0.84,h*0.08,w*0.05);}
    if(num && s>14){ctx.fillStyle='rgba(255,255,255,.85)'; ctx.font='400 '+Math.round(h*0.16)+'px Anton, Impact, sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(num,0,-h*0.19);}
    ctx.fillStyle=skin; ctx.beginPath(); ctx.arc(0,-h*0.44,h*0.072,0,7); ctx.fill();
    ctx.restore();
  }

  /* ---------- ball flight ---------- */
  // The ball leaves straight ahead (toward the camera's centre) and bends toward the aim point.
  function params(p){
    var t=aimTarget(), tx=t.tx, ty=t.ty;
    var yEnd=ty;
    if(p>0.85) yEnd+=(p-0.85)*14;
    if(p<0.35) yEnd=Math.max(BR,ty-(0.35-p)*4);
    var sc=K.dist/20;
    return {
      tx:tx, yEnd:yEnd, power:p,
      curl:(tx-K.camT)/4,
      lob:(0.3+p*1.1)*sc*(1+curve.y*0.5),
      dur:(1.15-p*0.6)*(1+curve.y*0.12)
    };
  }
  function pathWith(o,s){
    return {x:K.bx+(o.tx-K.bx)*s - o.curl*4*s*(1-s), z:K.dz*s, y:BR+(o.yEnd-BR)*s+o.lob*4*s*(1-s)};
  }

  function ballPos(){
    if(!shot) return {x:K.bx,y:BR,z:0};
    var tf=shot.dur*shot.sStop;
    if(shot.t<=tf) return pathWith(shot,shot.t/shot.dur);
    var p=Math.min((shot.t-tf)/0.7,1), e=pathWith(shot,shot.sStop), drop=e.y-(e.y-BR)*p*p;
    var dxs=((shot.tx-K.bx)+4*shot.curl)/K.dz;
    switch(shot.out){
      case 'goal': return {x:e.x+dxs*p*1.5, z:e.z+p*1.5, y:Math.max(BR,drop)};
      case 'saved': return {x:e.x+shot.side*p*1.8, z:e.z-p*1.6, y:Math.max(BR,e.y*(1-p)+BR*p+Math.sin(p*Math.PI)*0.7)};
      case 'wall': return {x:e.x+shot.side*p*0.8, z:e.z-p*3, y:Math.max(BR,e.y*(1-p)+BR*p+Math.sin(p*Math.PI)*0.6)};
      case 'post': return {x:e.x+shot.side*p*1.2, z:e.z-p*4, y:Math.max(BR,e.y*(1-p)+BR*p+Math.sin(p*Math.PI)*0.8)};
      default: return {x:e.x+dxs*p*6, z:e.z+p*6, y:Math.max(BR,e.y+(shot.out==='over'?p*1.2:-p*0.3))};
    }
  }

  function shoot(){
    shot=params(power);
    shot.t=0; shot.sStop=1; shot.out=''; shot.side=1; shot.shown=false;
    var tx=shot.tx, yEnd=shot.yEnd;
    // find where the (curved) path crosses the wall line
    var prevG=null, hitS=null, N=100;
    for(var i=0;i<=N;i++){
      var s=i/N, q=pathWith(shot,s), g=(q.x-K.C.x)*K.nrm.x+(q.z-K.C.z)*K.nrm.z;
      if(prevG!==null && prevG<0 && g>=0){ hitS=(i-1)/N+(1/N)*(-prevG)/(g-prevG); break; }
      prevG=g;
    }
    shot.sw = hitS || 10/K.dist;
    if(hitS){
      var q=pathWith(shot,hitS), v=(q.x-K.C.x)*K.u.x+(q.z-K.C.z)*K.u.z, hit=false;
      K.players.forEach(function(pl){ if(Math.abs(v-pl.v)<=PW/2+BR*0.6) hit=true; });
      if(hit && q.y<PH+JUMP+BR){ shot.out='wall'; shot.sStop=hitS; shot.side=v>=0?1:-1; }
    }
    if(!shot.out){
      var ax=Math.abs(tx);
      if((ax>GW-BR && ax<GW+BR && yEnd<GH+BR) || (yEnd>GH-BR && yEnd<GH+BR && ax<GW+BR)){ shot.out='post'; shot.side=tx>=0?-1:1; }
      else if(yEnd>GH) shot.out='over';
      else if(ax>GW) shot.out='wide';
      else {
        var reach=1.15+Math.max(0,shot.dur-0.22)*4.3+(Math.random()-0.5)*0.5-Math.abs(curve.x)*0.2;
        var d=Math.hypot(tx-K.kx,(yEnd-1.0)*0.85);
        var body=Math.hypot(tx-K.kx,yEnd-0.95);
        // if the ball would touch any part of him, it's always a save
        shot.out = (d<=reach || body<TOUCH) ? 'saved' : 'goal';
        shot.side = tx>=K.kx?1:-1;
      }
    }
    // keeper dive target
    var gx=clamp(tx,-GW,GW), gy=clamp(yEnd,0.3,GH), ddx=gx-K.kx, ddy=gy-0.95, len=Math.hypot(ddx,ddy)||1;
    // on a goal or a miss he dives but never gets a hand to it, so the ball never passes through him
    var maxR = shot.out==='saved' ? len : Math.max(0, Math.min(len-TOUCH-0.15, 2.7));
    if(shot.out==='wall') maxR=Math.min(len,0.4);
    shot.dive={x:K.kx+ddx/len*maxR, y:0.95+ddy/len*maxR};
    state='flying'; shootBtn.classList.remove('held');
  }

  function showResult(){
    var o=shot.out, title, sub, good=false;
    stats.shots++;
    if(o==='goal'){ stats.goals++; stats.streak++; good=true; title='GOAL!';
      sub = Math.abs(curve.x)>0.5 ? ['What a curler!','Bent it like a pro!','Around the wall and in!'][Math.floor(Math.random()*3)]
          : ['Top bins!','What a strike!','The keeper had no chance.','Right where you aimed it.'][Math.floor(Math.random()*4)]; }
    else {
      stats.streak=0;
      if(o==='saved'){ title='SAVED!'; sub= shot.power<0.35 ? 'Not enough power on it.' : 'The keeper got a glove to it.'; }
      else if(o==='wall'){ title='BLOCKED!'; sub='It hit the wall. Curve it round or lift it over.'; }
      else if(o==='over'){ title='OVER THE BAR!'; sub= shot.power>0.85 ? 'Too much power.' : 'Aim a bit lower.'; }
      else if(o==='post'){ title='OFF THE POST!'; sub='So close.'; }
      else { title='WIDE!'; sub='Just missed the target.'; }
    }
    stats.best=Math.max(stats.best,stats.streak);
    ['goals','shots','streak','best'].forEach(function(k){document.getElementById(k).textContent=stats[k];});
    document.getElementById('miniGoals').textContent=stats.goals; document.getElementById('miniShots').textContent=stats.shots;
    resTitle.textContent=title; resSub.textContent=sub;
    res.classList.toggle('miss',!good); res.classList.add('show');
  }

  function update(dt){
    // the keeper reads where you are aiming and shuffles across a little
    if(K && W && (state==='aim'||state==='charging')){
      if(K.kx0===undefined) K.kx0=K.kx;
      var at=aimTarget().tx;
      var target=K.kx0+clamp((at-K.kx0)*0.3,-1,1);
      K.kx+=(target-K.kx)*Math.min(1,dt*2.5);
    }
    if(state==='charging') power=Math.min(1,power+dt/1.3);
    if(shot){
      shot.t+=dt;
      var tf=shot.dur*shot.sStop;
      if(!shot.shown && shot.t>=tf){ shot.shown=true; showResult(); state='result'; }
      if(shot.shown && shot.t>=tf+2.4) newKick();
    }
  }

  function drawPower(){
    var bh=H*0.42, bw=Math.max(12,W*0.024), x=W-bw-Math.max(14,W*0.03), y=H*0.17;
    var zones=[[0,.35,'#7d8c84'],[.35,.65,'#ffcc1a'],[.65,.85,'#3ecf6a'],[.85,1,'#e5483b']];
    ctx.fillStyle='rgba(15,42,24,.8)'; rr(x-5,y-5,bw+10,bh+10,7);
    zones.forEach(function(z){
      ctx.globalAlpha=0.28; ctx.fillStyle=z[2]; ctx.fillRect(x,y+bh*(1-z[1]),bw,bh*(z[1]-z[0]));
      var hi=Math.min(z[1],power);
      if(hi>z[0]){ ctx.globalAlpha=1; ctx.fillRect(x,y+bh*(1-hi),bw,bh*(hi-z[0])); }
    });
    ctx.globalAlpha=1;
    ctx.fillStyle='#f7fbf4'; ctx.fillRect(x-4,y+bh*(1-power)-1.5,bw+8,3);
    var fs=Math.max(10,Math.round(W*0.017));
    ctx.font='800 '+fs+'px Nunito, sans-serif'; ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillText('POWER',x+bw/2,y-9);
    ctx.textBaseline='top'; ctx.fillText(Math.round(power*100)+'%',x+bw/2,y+bh+9);
    if(W>560){
      ctx.textAlign='right'; ctx.textBaseline='middle'; ctx.font='700 '+(fs-1)+'px Nunito, sans-serif';
      ctx.fillStyle='#ffb3ab'; ctx.fillText('Too much',x-10,y+bh*0.075);
      ctx.fillStyle='#b9f5c9'; ctx.fillText('Sweet spot',x-10,y+bh*0.25);
    }
  }

  function drawPreview(){
    var o=params(state==='charging'?Math.max(power,0.5):0.75);
    ctx.fillStyle='#ffcc1a';
    for(var i=1;i<24;i++){
      var s=i/24, q=pathWith(o,s), p=P(q.x,q.y,q.z);
      ctx.globalAlpha=0.9;
      ctx.beginPath(); ctx.arc(p.x,p.y,Math.max(2.5,0.06*p.s),0,7); ctx.fill();
    }
    ctx.globalAlpha=1;
    // target circle where the ball ends up
    var e=pathWith(o,1), c=P(e.x,e.y,e.z), cr=Math.max(9,0.38*c.s);
    ctx.lineWidth=Math.max(2.5,cr*0.22);
    ctx.strokeStyle='rgba(15,42,24,.6)'; ctx.beginPath(); ctx.arc(c.x,c.y,cr+1.5,0,7); ctx.stroke();
    ctx.strokeStyle='#ffcc1a'; ctx.beginPath(); ctx.arc(c.x,c.y,cr,0,7); ctx.stroke();
  }

  function draw(){
    if(!W||!K) return;
    // stands and crowd
    var g=ctx.createLinearGradient(0,0,0,H0);
    g.addColorStop(0,'#2b3a4a'); g.addColorStop(1,'#14202b');
    ctx.fillStyle=g; ctx.fillRect(0,0,W,H0);
    var r=Math.max(1.5,W*0.004), cheer=state==='result'&&shot&&shot.out==='goal';
    crowd.forEach(function(c){
      ctx.fillStyle=CROWD[c[2]]; ctx.globalAlpha=0.55;
      ctx.beginPath(); ctx.arc(c[0]*W, H0*0.12+c[1]*H0*0.8 + (cheer?Math.sin(time*12+c[0]*40)*r*1.6:0), r,0,7); ctx.fill();
    });
    ctx.globalAlpha=1;
    // grass with mowing stripes
    ctx.fillStyle='#2a8a44'; ctx.fillRect(0,H0,W,H-H0);
    for(var d=3;d<90;d+=6){
      var y1=H0+CAMY*F/(d+3), y2=H0+CAMY*F/d;
      ctx.fillStyle='#257d3d'; ctx.fillRect(0,y1,W,y2-y1);
    }
    var lc='rgba(255,255,255,.85)', lw=Math.max(1.5,W*0.003), dz=K.dz;
    line3([-40,0,dz],[40,0,dz],lc,lw);
    line3([-22,0,dz-18],[22,0,dz-18],lc,lw);
    line3([-22,0,dz-18],[-22,0,dz],lc,lw); line3([22,0,dz-18],[22,0,dz],lc,lw);
    line3([-10,0,dz-6],[10,0,dz-6],lc,lw);
    line3([-10,0,dz-6],[-10,0,dz],lc,lw); line3([10,0,dz-6],[10,0,dz],lc,lw);
    var prev=null;
    for(var a=-0.927;a<=0.928;a+=0.08){
      var pt=[10*Math.sin(a),0,dz-12-10*Math.cos(a)];
      if(prev) line3(prev,pt,lc,lw); prev=pt;
    }
    var spot=P(0,0,dz-12); ctx.fillStyle=lc; ctx.beginPath(); ctx.ellipse(spot.x,spot.y,0.15*spot.s,0.06*spot.s,0,0,7); ctx.fill();
    // net
    var nc='rgba(255,255,255,.32)', zb=dz+2, BH=2.0;
    for(var x=-GW;x<=GW+0.01;x+=0.4){ line3([x,0,zb],[x,BH,zb],nc,1); line3([x,GH,dz],[x,BH,zb],nc,1); }
    for(var y=0;y<=BH;y+=0.33) line3([-GW,y,zb],[GW,y,zb],nc,1);
    [-GW,GW].forEach(function(sx){
      for(var z=dz;z<=zb+0.01;z+=0.4){ var hh=GH+(BH-GH)*(z-dz)/2; line3([sx,0,z],[sx,hh,z],nc,1); }
      for(var y=0;y<=BH;y+=0.33) line3([sx,y,dz],[sx,Math.min(y,BH),zb],nc,1);
    });

    var ball=ballPos(), bd=viewDepth(ball.x,ball.z);
    var wallD=viewDepth(K.C.x,K.C.z), gkD=viewDepth(K.kx,dz-0.4);

    if(bd>gkD) drawBall(ball);
    // keeper
    var e=0;
    if(shot) e=clamp((shot.t-0.18)/(shot.dur*0.8),0,1);
    e=1-Math.pow(1-e,3);
    var sway=shot?0:Math.sin(time*2.2)*0.15;
    var kx=K.kx+sway, ky=0.95;
    if(shot){ kx=K.kx+(shot.dive.x-K.kx)*e; ky=0.95+(shot.dive.y-0.95)*e; }
    var kp=P(kx,ky,dz-0.4);
    var ang=shot?clamp((shot.dive.x-K.kx)*0.42,-1.35,1.35)*e:0;
    drawPerson(kp.x,kp.y,kp.s,ang,GK_KIT,GK_SHORTS,SKINS[1],true,'1');
    // frame
    var fw=Math.max(2,0.12*P(0,0,dz).s);
    line3([-GW,0,dz],[-GW,GH,dz],'#ffffff',fw); line3([GW,0,dz],[GW,GH,dz],'#ffffff',fw);
    line3([-GW-0.06,GH,dz],[GW+0.06,GH,dz],'#ffffff',fw);

    if(bd<=gkD && bd>wallD) drawBall(ball);
    // wall
    var jump=0;
    if(shot){ var tj=shot.t/(shot.dur*shot.sw*2); if(tj<1) jump=JUMP*Math.sin(tj*Math.PI); }
    K.players.slice().sort(function(a,b){return viewDepth(b.x,b.z)-viewDepth(a.x,a.z)}).forEach(function(pl){
      var sh=P(pl.x,0,pl.z); ctx.fillStyle='rgba(0,0,0,.25)';
      ctx.beginPath(); ctx.ellipse(sh.x,sh.y,0.35*sh.s,0.1*sh.s,0,0,7); ctx.fill();
      var c=P(pl.x,PH/2+jump,pl.z);
      drawPerson(c.x,c.y,c.s,0,WALL_KIT,WALL_SHORTS,pl.skin,false,'');
    });
    if(state==='aim'||state==='charging') drawPreview();
    if(bd<=wallD) drawBall(ball);

    drawPower();
    if(state==='aim' && !shot && stats.shots===0){
      ctx.fillStyle='rgba(15,42,24,.85)';
      var fs=Math.max(12,Math.round(W*0.02)), txt=W<620?'Use the box to aim':'Use the box to aim · Hold SPACE to shoot';
      ctx.font='800 '+fs+'px Nunito, sans-serif';
      var tw=ctx.measureText(txt).width;
      var hy=H*0.68;
      rr(W/2-tw/2-12,hy-fs*0.95,tw+24,fs*1.9,fs);
      ctx.fillStyle='#f7fbf4'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(txt,W/2,hy);
    }
  }

  function drawBall(b){
    var sh=P(b.x,0,b.z);
    if(sh.d<0.6) return;
    ctx.fillStyle='rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(sh.x,sh.y,BR*1.1*sh.s,BR*0.4*sh.s,0,0,7); ctx.fill();
    var p=P(b.x,b.y,b.z), rad=Math.max(2,BR*p.s);
    ctx.fillStyle='#ffffff'; ctx.beginPath(); ctx.arc(p.x,p.y,rad,0,7); ctx.fill();
    ctx.fillStyle='#1d2b22';
    var spin=shot?shot.t*14:0;
    for(var i=0;i<3;i++){
      var a=spin+i*2.1; ctx.beginPath(); ctx.arc(p.x+Math.cos(a)*rad*0.5,p.y+Math.sin(a)*rad*0.5,rad*0.26,0,7); ctx.fill();
    }
    ctx.strokeStyle='rgba(0,0,0,.35)'; ctx.lineWidth=1; ctx.beginPath(); ctx.arc(p.x,p.y,rad,0,7); ctx.stroke();
  }

  /* ---------- input ---------- */
  function startCharge(){
    if(state==='result'){ newKick(); return; }
    if(state!=='aim') return;
    power=0; state='charging'; shootBtn.classList.add('held');
  }
  function release(){ if(state==='charging') shoot(); }

  // clicking the pitch only skips to the next kick; aiming is done with the box
  cv.addEventListener('pointerdown',function(ev){ if(state==='result'){ ev.preventDefault(); newKick(); } });
  document.getElementById('camL').addEventListener('click',function(){turnCam(-1);});
  document.getElementById('camR').addEventListener('click',function(){turnCam(1);});

  // shoot button (for touch screens)
  shootBtn.addEventListener('pointerdown',function(ev){ev.preventDefault(); try{shootBtn.setPointerCapture(ev.pointerId)}catch(e){} startCharge();});
  shootBtn.addEventListener('pointerup',release);
  shootBtn.addEventListener('pointercancel',release);
  shootBtn.addEventListener('keydown',function(ev){ if(ev.code==='Enter'){ev.preventDefault(); if(!ev.repeat) startCharge();} });
  shootBtn.addEventListener('keyup',function(ev){ if(ev.code==='Enter') release(); });

  // Space for power, arrow keys for the curve square, while the game is on screen
  function gameOnScreen(){ var r=stage.getBoundingClientRect(); return r.bottom>60 && r.top<window.innerHeight-60; }
  function typing(){ var a=document.activeElement; return a && (a.tagName==='INPUT'||a.tagName==='TEXTAREA'); }
  window.addEventListener('keydown',function(ev){
    if(typing()||!gameOnScreen()) return;
    if(ev.code==='Space'){ ev.preventDefault(); if(!ev.repeat) startCharge(); return; }
    var step=0.1, moved=true;
    if(ev.code==='ArrowLeft') curve.x=clamp(curve.x-step,-1,1);
    else if(ev.code==='ArrowRight') curve.x=clamp(curve.x+step,-1,1);
    else if(ev.code==='ArrowUp') curve.y=clamp(curve.y+step,-1,1);
    else if(ev.code==='ArrowDown') curve.y=clamp(curve.y-step,-1,1);
    else if(ev.code==='KeyA'||ev.code==='KeyQ'){ turnCam(-1); moved=false; }
    else if(ev.code==='KeyD'||ev.code==='KeyE'){ turnCam(1); moved=false; }
    else moved=false;
    if(moved){ ev.preventDefault(); if(Math.abs(curve.x)<0.05) curve.x=0; if(Math.abs(curve.y)<0.05) curve.y=0; renderPad(); }
  });
  window.addEventListener('keyup',function(ev){ if(ev.code==='Space'){ if(state==='charging') ev.preventDefault(); release(); } });
  window.addEventListener('blur',function(){ if(state==='charging'){ state='aim'; power=0; shootBtn.classList.remove('held'); } });

  newKick();
  resize();
  if(window.ResizeObserver) new ResizeObserver(resize).observe(cv); else window.addEventListener('resize',resize);
  var last=performance.now();
  function frame(now){
    var dt=Math.min(0.05,(now-last)/1000); last=now; time+=dt;
    update(dt); draw(); requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
