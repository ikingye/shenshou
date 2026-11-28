import fs from 'node:fs'; import path from 'node:path'; import url from 'node:url';
const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(ROOT,'src','platformer.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function makeCtx(){ return new Proxy({},{get(t,p){ if(p==='canvas')return{}; if(p in t)return t[p]; if(p==='measureText')return()=>({width:12}); if(p==='createLinearGradient'||p==='createRadialGradient')return()=>({addColorStop(){}}); return ()=>undefined; },set(t,p,v){t[p]=v;return true;}}); }
function makeEl(id){ return {id,textContent:'',innerHTML:'',className:'',disabled:false,children:[],style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},addEventListener(){},appendChild(c){this.children.push(c)},getAttribute(){return null},querySelector(){return null},querySelectorAll(){return[]},getContext(){return makeCtx()}}; }
const els=new Map(),store=new Map();
globalThis.document={readyState:'complete',body:makeEl('body'),addEventListener(){},createElement:t=>makeEl(t),getElementById(id){if(!els.has(id))els.set(id,makeEl(id));return els.get(id)},querySelector(){return null},querySelectorAll(){return[]}};
globalThis.window={addEventListener(){},devicePixelRatio:1,navigator:{maxTouchPoints:0},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}};
const api=new Function('window','document','navigator',code+'\n;return window.__SHENSHOU__;')(globalThis.window,globalThis.document,globalThis.window.navigator);
const {Game,Input,BEASTS,LEVELS,TILE,ROWS}=api;
const SOLIDCH='#b?=uw';
const solid=(g,x,y)=>(x<0||x>=g.w||y<0||y>=ROWS)?false:SOLIDCH.indexOf(g.d[y*g.w+x])>=0;
const ch=(g,x,y)=>(x<0||x>=g.w||y<0||y>=ROWS)?' ':g.d[y*g.w+x];
const groundBelow=(g,tx,fromRow,span)=>{ for(let x=tx;x<tx+span;x++){ for(let y=Math.max(0,fromRow);y<ROWS;y++){ if(solid(g,x,y)) return true; } } return false; };

const LV = +(process.argv[2]||3), BID = process.argv[3]||'liangjingjing', LIMIT = +(process.argv[4]||260);
Game.beast = BEASTS.find(b=>b.id===BID);
Game.score=0;Game.coins=0;Game.lives=99;Game.deaths=0;
Game.startLevel(LV-1); Game.setState('play'); Game.readyT=0; Game.flags.ghost=true;
const dt=1/60; let jumpHold=0;
for(let f=0; f<LIMIT; f++){
  const p=Game.player;
  const inp={left:false,right:true,jumpHeld:false,jumpPressed:false,dashPressed:false};
  const tx=Math.floor((p.x+p.w/2)/TILE), front=Math.floor((p.x+p.w+3)/TILE), feetRow=Math.floor((p.y+p.h-2)/TILE), gr=feetRow+1;
  let gapW=0;
  for(let i=0;i<=9;i++){ if(solid(Game.grid,front+i,gr)||solid(Game.grid,front+i,gr+1)) break; gapW++; }
  const gapAhead=gapW>0;
  const spikeAhead=ch(Game.grid,front,feetRow)==='^'||ch(Game.grid,front+1,feetRow)==='^';
  const wallAhead=solid(Game.grid,front,feetRow)||solid(Game.grid,front,feetRow-1);
  let why='';
  if(p.grounded&&(gapAhead||spikeAhead||wallAhead)){
    inp.jumpPressed=true;
    jumpHold = spikeAhead?14:(wallAhead&&!gapAhead)?14:(gapW>=3?16:gapW===2?10:7);
    why=(spikeAhead?'spike':(gapAhead?'gap'+gapW:'wall'));
  }
  if(jumpHold>0){inp.jumpHeld=true;jumpHold--;}
  else if(!p.grounded&&p.vy>0&&p.airLeft>0&&gapW>=3&&!groundBelow(Game.grid,front,feetRow+1,3)){inp.jumpPressed=true;inp.jumpHeld=true;jumpHold=8;why='air';}
  const carried = jumpHold>0||why;
  const FROM = +(process.argv[5]||0);
  if(p.x >= FROM && (carried || f%2===0 || !p.grounded)){
    console.log(`f${String(f).padStart(3)} tx=${String(tx).padStart(3)} x=${p.x.toFixed(0).padStart(5)} y=${p.y.toFixed(0).padStart(4)} vx=${p.vx.toFixed(0).padStart(4)} vy=${p.vy.toFixed(0).padStart(4)} 地=${p.grounded?1:0} 空跳=${p.airLeft} 动作=${why||(carried?'hold':'-')}`);
  }
  Game.step(dt,inp);
  if(Game.state!=='play'){ console.log('>>> 状态变为', Game.state, ' 位置 x=', Game.player.x.toFixed(0), 'tile=', Math.floor(Game.player.x/TILE), 'y=', Game.player.y.toFixed(0), ' tileChar=', ch(Game.grid, Math.floor(Game.player.x/TILE), Math.floor(Game.player.y/TILE))); break; }
}
