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

(function(){
  // turn the data-star polygons into sticker bursts
  [].forEach.call(document.querySelectorAll('polygon[data-star]'),function(p){
    var a=p.getAttribute('data-star').split(',').map(Number), pts=[];
    for(var i=0;i<a[4]*2;i++){
      var r=i%2?a[3]:a[2], t=Math.PI*i/a[4]-Math.PI/2;
      pts.push((a[0]+r*Math.cos(t)).toFixed(1)+','+(a[1]+r*Math.sin(t)).toFixed(1));
    }
    p.setAttribute('points',pts.join(' '));
  });

  var deck=document.getElementById('deck');
  if(!deck) return;
  var cards=[].slice.call(deck.querySelectorAll('.tcard')), N=cards.length;
  var ballEl=document.getElementById('dball'), bar=document.getElementById('dwellBar');
  var cnt=document.getElementById('cnt'), live=document.getElementById('deckLive');
  var reduce=!!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var DWELL=2600;
  var TITLES=['Age 13','Football','Goalkeeper',"Favourite food, McDonald's"];

  /* ---------- little footballers ---------- */
  var LOOKS=[
    {shirt:'#ffcc1a',shorts:'#16612f',sock:'#ffcc1a',skin:'#c98f62',hair:'#2a1a12',style:0,keeper:false},
    {shirt:'#e23b2e',shorts:'#f7fbf4',sock:'#e23b2e',skin:'#f1c6a0',hair:'#4a3020',style:1,keeper:false},
    {shirt:'#7b4fe0',shorts:'#1b1440',sock:'#7b4fe0',skin:'#c98f62',hair:'#2a1a12',style:0,keeper:true},
    {shirt:'#2f6fe0',shorts:'#f7fbf4',sock:'#2f6fe0',skin:'#8d5a3b',hair:'#1b1b1b',style:1,keeper:false}
  ];
  function playerSVG(L){
    var o='#0f2a18';
    function leg(x,bx){
      return '<rect x="'+x+'" y="78" width="13" height="38" rx="5" fill="'+L.skin+'" stroke="'+o+'" stroke-width="2"/>'+
             '<rect x="'+x+'" y="97" width="13" height="19" rx="4" fill="'+L.sock+'" stroke="'+o+'" stroke-width="2"/>'+
             '<ellipse cx="'+(x+bx)+'" cy="118" rx="11" ry="5" fill="#1b1b1b"/>';
    }
    function arm(x1,y1,x2,y2){
      return '<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+o+'" stroke-width="12" stroke-linecap="round"/>'+
             '<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+L.shirt+'" stroke-width="8.5" stroke-linecap="round"/>'+
             '<circle cx="'+x2+'" cy="'+y2+'" r="'+(L.keeper?7:5)+'" fill="'+(L.keeper?'#f7fbf4':L.skin)+'" stroke="'+o+'" stroke-width="2"/>';
    }
    var hair=L.style?
      '<circle cx="95" cy="13" r="6.5" fill="'+L.hair+'"/><circle cx="104" cy="9" r="7" fill="'+L.hair+'"/><circle cx="113" cy="14" r="6.5" fill="'+L.hair+'"/>':
      '<path d="M90 21 Q91 6 104 8 Q117 8 117 21 Q108 13 90 21Z" fill="'+L.hair+'"/>';
    return '<svg class="player" viewBox="0 0 200 140" aria-hidden="true">'+
      '<ellipse cx="102" cy="121" rx="46" ry="6" fill="rgba(0,0,0,.28)"/>'+
      '<g class="all">'+
        arm(92,42,76,62)+
        leg(87,8)+
        '<g class="kleg">'+leg(106,11)+'</g>'+
        '<rect x="82" y="66" width="44" height="22" rx="6" fill="'+L.shorts+'" stroke="'+o+'" stroke-width="2"/>'+
        '<path d="M104 78 V88" stroke="'+o+'" stroke-width="1.6"/>'+
        '<path d="M84 38 Q103 31 122 38 L125 70 L82 70 Z" fill="'+L.shirt+'" stroke="'+o+'" stroke-width="2" stroke-linejoin="round"/>'+
        (L.keeper?'<text x="103" y="60" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="19" fill="#f7fbf4">1</text>':'<rect x="86" y="50" width="36" height="6" fill="rgba(255,255,255,.32)"/>')+
        arm(114,42,130,58)+
        '<circle cx="104" cy="23" r="13" fill="'+L.skin+'" stroke="'+o+'" stroke-width="2"/>'+hair+
        '<circle cx="110" cy="23" r="1.9" fill="'+o+'"/>'+
        '<path d="M106 29 q4 3 8 0" stroke="'+o+'" fill="none" stroke-width="1.6" stroke-linecap="round"/>'+
      '</g></svg>';
  }

  var arts=[], svgs=[], legs=[], alls=[], face=[];
  cards.forEach(function(c,i){
    var art=c.querySelector('.art'); art.innerHTML=playerSVG(LOOKS[i]);
    arts.push(art);
    var s=art.querySelector('svg'); svgs.push(s);
    legs.push(s.querySelector('.kleg')); alls.push(s.querySelector('.all'));
    face.push(i===0?1:-1);
    s.style.transform=face[i]<0?'scaleX(-1)':'none';
  });
  function setFace(i,d){ face[i]=d; svgs[i].style.transform=d<0?'scaleX(-1)':'none'; }
  function kick(i){
    if(reduce||!legs[i].animate) return;
    legs[i].animate([
      {transform:'rotate(0deg)',offset:0},{transform:'rotate(38deg)',offset:.35},
      {transform:'rotate(-62deg)',offset:.55},{transform:'rotate(-18deg)',offset:.8},{transform:'rotate(0deg)',offset:1}
    ],{duration:560,easing:'ease-in-out'});
  }
  function hop(i){
    if(reduce||!alls[i].animate) return;
    alls[i].animate([{transform:'translateY(0)'},{transform:'translateY(-9px)'},{transform:'translateY(0)'}],{duration:380,easing:'ease-out'});
  }

  /* ---------- maths ---------- */
  function lerp(a,b,t){return a+(b-a)*t}
  function clamp01(v){return v<0?0:v>1?1:v}
  function easeIO(p){return p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2}
  function easeOut(p){return 1-Math.pow(1-p,3)}
  function P(x,y,r,s,o,z){return {x:x,y:y,r:r,s:s,o:o,z:z}}
  var tilt=[-4,3.4,-2.6,4.4], offx=[0,.035,-.03,.04], offy=[0,.015,-.01,.025];
  function pile(i,k){ return P(offx[i]*(k?1:.3), offy[i]*(k?1:.3), tilt[i]*(k?1:.8), 1-k*.014, 1, 100-k*10); }
  function GONE(z){ return P(-1.75,0,-14,1,0,z||0); }
  // a track is a list of timed segments; it returns the card's pose at time t (ms)
  function track(segs){
    return function(t){
      var s=segs[0], i;
      if(t>=segs[0].t0){ for(i=segs.length-1;i>=0;i--){ if(t>=segs[i].t0){ s=segs[i]; break; } } }
      var p=clamp01((t-s.t0)/(s.t1-s.t0)), e=(s.ease||easeIO)(p), oe=s.oe?s.oe(p):e;
      return {
        x:lerp(s.a.x,s.b.x,e), y:lerp(s.a.y,s.b.y,e)-(s.hop?s.hop*Math.sin(Math.PI*p):0),
        r:lerp(s.a.r,s.b.r,e), s:lerp(s.a.s,s.b.s,e), o:lerp(s.a.o,s.b.o,oe),
        z:t>=s.t0?s.b.z:s.a.z
      };
    };
  }

  /* ---------- layout ---------- */
  var cw=0,ch=0,CX=0,CY=0,BR=8;
  function measure(){
    cw=cards[0].offsetWidth; ch=cards[0].offsetHeight;
    CX=cards[0].offsetLeft+cw/2; CY=cards[0].offsetTop+ch/2;
    BR=ballEl.getBoundingClientRect().width/2||8;
  }
  // where the ball sits on a card's player (card-local pixels from the card centre)
  function footLocal(i,f){
    var a=arts[i];
    return {x:a.offsetLeft+a.offsetWidth*(f>0?.75:.25)-cw/2, y:a.offsetTop+a.offsetHeight*.78-ch/2};
  }
  function toDeck(p,l){
    var a=p.r*Math.PI/180, c=Math.cos(a), s=Math.sin(a), sx=l.x*p.s, sy=l.y*p.s;
    return {x:CX+p.x*cw+sx*c-sy*s, y:CY+p.y*cw+sx*s+sy*c};
  }

  var ghosts=[], bghosts=[], g;
  for(g=0;g<12;g++){ var ge=document.createElement('div'); ge.className='ghost'; deck.appendChild(ge); ghosts.push(ge); }
  for(g=0;g<3;g++){ var be=ballEl.cloneNode(true); be.removeAttribute('id'); be.classList.add('bghost'); deck.appendChild(be); bghosts.push(be); }

  function put(el,p,op){
    el.style.transform='translate('+(p.x*cw).toFixed(1)+'px,'+(p.y*cw).toFixed(1)+'px) rotate('+p.r.toFixed(2)+'deg) scale('+p.s.toFixed(3)+')';
    var o=op===undefined?p.o:op;
    el.style.opacity=o; el.style.zIndex=Math.round(p.z); el.style.visibility=o<.01?'hidden':'visible';
  }
  function putBall(el,b,op){
    el.style.transform='translate('+(b.x-BR).toFixed(1)+'px,'+(b.y-BR).toFixed(1)+'px) rotate('+(b.rot||0).toFixed(0)+'deg)';
    el.style.opacity=op===undefined?(b.o===undefined?1:b.o):op; el.style.visibility='visible';
  }
  function hideGhosts(){
    ghosts.forEach(function(e){e.style.visibility='hidden';});
    bghosts.forEach(function(e){e.style.visibility='hidden';});
  }

  /* ---------- state ---------- */
  var cur=0, anim=null, busy=false, hover=false, dwellT0=0, barShown=false;
  function idlePose(i){ return i<cur?GONE(0):pile(i,i-cur); }
  function renderIdle(){
    cards.forEach(function(c,i){ put(c,idlePose(i)); c.setAttribute('aria-hidden',i===cur?'false':'true'); });
    hideGhosts();
    var d=toDeck(idlePose(cur),footLocal(cur,face[cur]));
    putBall(ballEl,{x:d.x,y:d.y,rot:0,o:1});
    cnt.textContent=cur+1;
    live.textContent='Card '+(cur+1)+' of '+N+': '+TITLES[cur];
  }

  function start(spec){
    spec.t0=performance.now();
    spec.events.forEach(function(e){e.done=false;});
    anim=spec; busy=true;
    bar.style.transform='scaleX(0)'; barShown=false;
  }

  /* ---------- next card: slide, trail and pass ---------- */
  function playAdvance(){
    var a=cur, b=cur+1;
    var BX=Math.min(.92,(deck.clientWidth/2-24+.25*cw)/cw);
    var A0=pile(a,0); A0.z=140;
    var fA=track([{t0:400,t1:1100,a:A0,b:P(-1.75,0,-16,1,0,140),ease:easeIO,hop:.07,oe:function(p){return clamp01((p-.55)/.45);}}]);
    var B1=pile(b,1); B1.z=130;
    var BXp=P(BX,0,8,1.02,1,130);
    var fB=track([
      {t0:0,t1:360,a:B1,b:BXp,ease:easeOut,hop:.05},
      {t0:520,t1:1260,a:BXp,b:pile(b,0),ease:easeIO}
    ]);
    var tr=[{i:a,f:fA,trail:true},{i:b,f:fB,trail:true}];
    for(var j=b+1;j<N;j++){
      tr.push({i:j,f:track([{t0:520,t1:1260,a:pile(j,j-a),b:pile(j,j-a-1),ease:easeIO}])});
    }
    var tK=380, tR=700;
    var leftA=footLocal(a,-1), rightA=footLocal(a,1), leftB=footLocal(b,-1);
    var from0=face[a]>0?rightA:leftA;
    var S=toDeck(fA(tK),rightA), T=toDeck(fB(tR),leftB);
    var ball=function(t){
      var q,e,p,d;
      if(t<tK){
        q=clamp01(t/200); e=easeIO(q);
        d=toDeck(fA(t),{x:lerp(from0.x,rightA.x,e),y:lerp(from0.y,rightA.y,e)});
        if(from0!==rightA) d.y-=Math.sin(Math.PI*q)*BR*.8;
        return {x:d.x,y:d.y,rot:0,o:1};
      }
      if(t<tR){
        p=(t-tK)/(tR-tK); e=1-Math.pow(1-p,1.7);
        return {x:lerp(S.x,T.x,e), y:lerp(S.y,T.y,e)-Math.sin(Math.PI*p)*cw*.32, rot:p*540, o:1};
      }
      d=toDeck(fB(t),leftB);
      var u=t-tR;
      return {x:d.x, y:d.y-Math.abs(Math.sin(u*.012))*cw*.07*Math.exp(-u/160), rot:540+Math.max(0,60-u*.15), o:1};
    };
    start({
      dur:1300, tr:tr, ball:ball, bw:[[tK,tR+60]],
      events:[
        {t:0,fn:function(){ setFace(a,1); setFace(b,-1); }},
        {t:tK-308,fn:function(){ kick(a); }},
        {t:tR,fn:function(){ hop(b); }}
      ],
      done:function(){ cur=b; renderIdle(); }
    });
  }

  /* ---------- after the last card: gather, shuffle and re-deal ---------- */
  function playShuffle(){
    var d=cur, tr=[];
    var D0=pile(d,0); D0.z=140;
    var rightD=footLocal(d,1), leftD=footLocal(d,-1), from0=face[d]>0?rightD:leftD;
    var S=toDeck(D0,rightD), rightF0=footLocal(0,1);
    var jr=[9,-11,6,-8], jx=[.03,-.04,.02,-.03], jy=[.02,-.015,.01,-.02];
    var ord=[3,1,2,0], dealT=[1000,1140,1280,1420], f0=null;
    ord.forEach(function(i,j){
      var z=20+j*10, segs=[];
      if(i===d) segs.push({t0:420,t1:1000,a:D0,b:GONE(140),ease:easeIO,hop:.07,oe:function(p){return clamp01((p-.55)/.45);}});
      var jb=P(jx[i],jy[i],jr[i],1,1,z);
      segs.push({t0:dealT[j],t1:dealT[j]+620,a:GONE(z),b:jb,ease:easeOut,hop:.04,oe:function(p){return clamp01(p*3);}});
      var half=j<2?-1:1;
      var sp=P(half*.46,(j%2?.025:-.025),half*7,1,1,z);
      segs.push({t0:2150,t1:2500,a:jb,b:sp,ease:easeOut,hop:.03});
      var rank=N-1-i, mt=2600+rank*110;
      var tight=P(0,0,(i%2?1.2:-1.2),1,1,50+rank*10);
      segs.push({t0:mt,t1:mt+220,a:sp,b:tight,ease:easeIO,hop:.14});
      segs.push({t0:3250,t1:3650,a:tight,b:pile(i,i),ease:easeIO});
      var f=track(segs);
      if(i===0) f0=f;
      tr.push({i:i,f:f,trail:true});
    });
    var tgt=function(t){ return toDeck(f0(t),rightF0); };
    var ball=function(t){
      var q,e,p,dd,T,u;
      if(t<380){
        q=clamp01(t/200); e=easeIO(q);
        dd=toDeck(D0,{x:lerp(from0.x,rightD.x,e),y:lerp(from0.y,rightD.y,e)});
        if(from0!==rightD) dd.y-=Math.sin(Math.PI*q)*BR*.8;
        return {x:dd.x,y:dd.y,rot:0,o:1};
      }
      if(t<900){
        p=(t-380)/520; e=1-Math.pow(1-p,2);
        return {x:lerp(S.x,S.x+cw*.18,e), y:lerp(S.y,S.y-ch*1.1,e), rot:p*720, o:1-clamp01((t-760)/140)};
      }
      if(t<3000) return {x:S.x,y:S.y-ch*1.1,rot:0,o:0};
      if(t<3500){
        p=(t-3000)/500; e=p*p; T=tgt(t);
        return {x:lerp(T.x-cw*.12,T.x,e), y:lerp(T.y-ch*1.1,T.y,e), rot:p*540, o:clamp01(p*6)};
      }
      u=t-3500; T=tgt(t);
      return {x:T.x, y:T.y-Math.abs(Math.sin(u*.012))*cw*.07*Math.exp(-u/150), rot:540, o:1};
    };
    start({
      dur:3900, tr:tr, ball:ball, bw:[[380,900],[3000,3500]],
      events:[
        {t:0,fn:function(){ setFace(d,1); }},
        {t:72,fn:function(){ kick(d); }},
        {t:960,fn:function(){ setFace(0,1); setFace(1,-1); setFace(2,-1); setFace(3,-1); }},
        {t:3500,fn:function(){ hop(0); }}
      ],
      done:function(){ cur=0; renderIdle(); }
    });
  }

  function drawAnim(t){
    var tm={}, gi=0, i, j, q, poses=[], x;
    anim.tr.forEach(function(k){ tm[k.i]=k; });
    for(i=0;i<N;i++){ poses[i]=tm[i]?tm[i].f(t):idlePose(i); put(cards[i],poses[i]); }
    for(x=0;x<anim.tr.length;x++){
      var k=anim.tr[x];
      if(!k.trail) continue;
      for(j=1;j<=3;j++){
        if(gi>=ghosts.length) break;
        q=k.f(t-j*55);
        var dd=Math.abs(q.x-poses[k.i].x)+Math.abs(q.y-poses[k.i].y), el=ghosts[gi++];
        if(dd<.05||q.o<.03){ el.style.visibility='hidden'; continue; }
        put(el,q,q.o*(.38-.1*j)); el.style.zIndex=Math.round(poses[k.i].z)-1;
      }
    }
    for(;gi<ghosts.length;gi++) ghosts[gi].style.visibility='hidden';
    var b=anim.ball(t);
    putBall(ballEl,b);
    for(j=1;j<=3;j++){
      var tt=t-j*42, inFlight=false, w;
      for(w=0;w<anim.bw.length;w++){ if(tt>=anim.bw[w][0]&&tt<=anim.bw[w][1]) inFlight=true; }
      var bb=anim.ball(tt);
      if(!inFlight||b.o<.5||Math.abs(bb.x-b.x)+Math.abs(bb.y-b.y)<6) bghosts[j-1].style.visibility='hidden';
      else putBall(bghosts[j-1],bb,(.36-.1*j)*(bb.o===undefined?1:bb.o));
    }
  }

  function advance(){
    if(busy||!cw) return;
    if(reduce){
      cur=(cur+1)%N;
      if(cur===0){ setFace(0,1); setFace(1,-1); setFace(2,-1); setFace(3,-1); }
      else { setFace(cur-1,1); setFace(cur,-1); }
      renderIdle(); dwellT0=performance.now(); return;
    }
    if(cur<N-1) playAdvance(); else playShuffle();
  }

  function tick(now){
    if(anim){
      var t=now-anim.t0;
      anim.events.forEach(function(e){ if(!e.done&&t>=e.t){ e.done=true; e.fn(); } });
      drawAnim(Math.min(t,anim.dur));
      if(t>=anim.dur){ var fin=anim.done; anim=null; busy=false; fin(); dwellT0=now; }
    } else if(hover&&!busy){
      var p=clamp01((now-dwellT0)/DWELL);
      bar.style.transform='scaleX('+p.toFixed(3)+')'; barShown=true;
      if(p>=1){ bar.style.transform='scaleX(0)'; barShown=false; advance(); }
    } else if(barShown){
      bar.style.transform='scaleX(0)'; barShown=false;
    }
    requestAnimationFrame(tick);
  }

  /* ---------- input: hover and wait, tap, swipe, keyboard ---------- */
  deck.addEventListener('pointerenter',function(e){ if(e.pointerType==='touch') return; hover=true; dwellT0=performance.now(); });
  deck.addEventListener('pointerleave',function(){ hover=false; });
  var sx=0, sy=0;
  deck.addEventListener('pointerdown',function(e){ sx=e.clientX; sy=e.clientY; });
  deck.addEventListener('pointerup',function(e){
    var dx=e.clientX-sx, dy=e.clientY-sy;
    if(e.pointerType==='touch'&&Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)) advance();
  });
  deck.addEventListener('click',function(){ advance(); });
  deck.addEventListener('keydown',function(e){
    if(e.code==='Enter'||e.code==='ArrowRight'){ e.preventDefault(); e.stopPropagation(); if(!e.repeat) advance(); }
  });

  function relayout(){ measure(); if(!anim) renderIdle(); }
  measure(); renderIdle();
  if(window.ResizeObserver) new ResizeObserver(relayout).observe(deck); else window.addEventListener('resize',relayout);
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(relayout);
  requestAnimationFrame(tick);
})();
