"use strict";

/* ============ state ============ */
const state={zone:null,people:2,spicy:2,time:60,diff:3,diet:"balanced",mode:"prep",seed:7,menu:[],slots:[],pantry:new Set(),baseOn:true,fullOnly:false,pantrySort:"cov",cook:new Set(),pantryQ:"",pantryAll:false};
const STORAGE_KEY="zaoshangshanhe_v1";
let toastTimer=null;
function showToast(msg){
  const el=document.getElementById("toast");if(!el)return;
  el.textContent=msg;el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.classList.remove("show"),2200);
}
function savePrefs(){
  try{
    localStorage.setItem(STORAGE_KEY,JSON.stringify({
      people:state.people,spicy:state.spicy,time:state.time,diff:state.diff,
      diet:state.diet,baseOn:state.baseOn,sndOn,pantry:[...state.pantry]
    }));
  }catch(e){}
}
function loadPrefs(){
  try{
    const raw=localStorage.getItem(STORAGE_KEY);if(!raw)return;
    const o=JSON.parse(raw);if(!o||typeof o!=="object")return;
    if(Number.isInteger(o.people)&&o.people>=1&&o.people<=8)state.people=o.people;
    if(Number.isInteger(o.spicy)&&o.spicy>=0&&o.spicy<=3)state.spicy=o.spicy;
    if(typeof o.time==="number"&&o.time>=10&&o.time<=120)state.time=o.time;
    if([2,3,5].includes(o.diff))state.diff=o.diff;
    if(["veg","balanced","meat"].includes(o.diet))state.diet=o.diet;
    if(typeof o.baseOn==="boolean")state.baseOn=o.baseOn;
    if(typeof o.sndOn==="boolean")sndOn=o.sndOn;
    if(Array.isArray(o.pantry))state.pantry=new Set(o.pantry.map(canonIng));
  }catch(e){}
}
let rng=mulberry(state.seed);
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function reseed(s){state.seed=s;rng=mulberry(s)}

/* ============ menu engine ============ */
function slotTypes(n){
  if(n===1)return["quick","soup"];
  if(n===2)return["stir","stir","soup"];
  if(n===3)return["stir","stir","veg","soup"];
  if(n===4)return["hard","stir","stir","veg","soup"];
  if(n===5)return["hard","stir","stir","veg","veg","soup"];
  if(n===6)return["hard","hard","stir","stir","veg","veg","soup"];
  if(n===7)return["hard","hard","stir","stir","stir","veg","veg","soup"];
  return["hard","hard","hotpot","stir","stir","veg","veg","soup"];
}
const TYPE_MATCH={quick:["主食","小炒"],stir:["小炒"],veg:["素菜"],soup:["汤羹"],hard:["硬菜"],hotpot:["火锅"]};
function pool(slot,used,relax){
  const types=TYPE_MATCH[slot];
  let f=D.filter(d=>!used.has(d.id)&&types.includes(d.t)&&d.s<=state.spicy&&d.d<=state.diff+(relax>1?1:0)&&d.m<=state.time*(relax>0?1.4:1));
  if(relax===0)f=f.filter(d=>d.p<=state.people&&d.q>=state.people);
  if(slot==="quick")f=f.filter(d=>d.tags.includes("快手")||d.tags.includes("一人食")||d.t==="主食");
  if(!f.length){ // broaden type
    f=D.filter(d=>!used.has(d.id)&&d.s<=state.spicy&&d.m<=state.time*1.5&&d.d<=state.diff+1);
  }
  return f;
}
function weight(d,slot){
  let w=1;
  if(state.zone&&d.z===state.zone)w*=7;
  if(d.z==="jia")w*= (slot==="soup"||slot==="veg")?2.2:1.1;
  if(d.tags.includes("滋补"))w*=1.2;
  return w;
}
function pickWeighted(arr,slot){
  if(!arr.length)return null;
  let cand=arr;
  if(state.zone){const zm=arr.filter(d=>d.z===state.zone);if(zm.length)cand=zm;}
  let tot=0;const ws=cand.map(d=>{const w=weight(d,slot);tot+=w;return w});
  let r=rng()*tot;
  for(let i=0;i<cand.length;i++){r-=ws[i];if(r<=0)return cand[i]}
  return cand[cand.length-1];
}
function isMeat(d){return d.t==="硬菜"||d.t==="小炒"||d.t==="火锅"}
function buildMenu(){
  reseed(state.seed);
  const slots=slotTypes(state.people);
  const used=new Set();const menu=[];
  for(let i=0;i<slots.length;i++){
    let f=pool(slots[i],used,0);
    if(!f.length)f=pool(slots[i],used,1);
    if(!f.length)f=pool(slots[i],used,2);
    const d=pickWeighted(f,slots[i]);
    if(d){used.add(d.id);menu.push(d)}
  }
  // diet balance pass
  const total=menu.length;
  if(state.diet==="veg"){
    const need=Math.ceil(total*0.5);
    let veg=menu.filter(d=>!isMeat(d)).length;
    for(let i=0;i<menu.length&&veg<need;i++){
      if(isMeat(menu[i])&&slots[i]!=="hard"&&slots[i]!=="soup"){
        const f=D.filter(d=>!used.has(d.id)&&(d.t==="素菜")&&d.s<=state.spicy);
        const nd=pickWeighted(f,"veg");
        if(nd){used.delete(menu[i].id);used.add(nd.id);menu[i]=nd;veg++}
      }
    }
  }else if(state.diet==="meat"){
    const need=Math.ceil(total*0.6);
    let meat=menu.filter(isMeat).length;
    for(let i=0;i<menu.length&&meat<need;i++){
      if(!isMeat(menu[i])&&slots[i]!=="soup"){
        const f=D.filter(d=>!used.has(d.id)&&(d.t==="小炒"||d.t==="硬菜")&&d.s<=state.spicy&&d.d<=state.diff+1);
        const nd=pickWeighted(f,"stir");
        if(nd){used.delete(menu[i].id);used.add(nd.id);menu[i]=nd;meat++}
      }
    }
  }
  state.menu=menu;state.slots=slots;
}
function menuStats(){
  const m=state.menu;const total=m.length;
  const zoneN=state.zone?m.filter(d=>d.z===state.zone).length:0;
  const homeTime=cookTimeline(m).T;
  const soup=m.filter(d=>d.t==="汤羹").length;
  return{total,zoneN,homeTime,soup};
}
function shoppingList(){
  const map=new Map();
  state.menu.forEach(d=>d.ing.forEach(g=>{
    const k=g[0]+"|"+g[2];
    map.set(k,(map.get(k)||0)+g[1]*state.people);
  }));
  return [...map.entries()].map(([k,v])=>{const [n,u]=k.split("|");return {n,u,amt:fmtAmtRaw(v,u)}});
}
function isQualUnit(u){return u==="适量"||u==="少量"||u==="少许"}
function fmtAmtRaw(x,unit){
  if(isQualUnit(unit)||!x||x<=0)return unit||"适量";
  const isCnt=unit==="个"||unit==="颗"||unit==="副"||unit==="张"||unit==="片"||unit==="根"||unit==="只"||unit==="块"||unit==="小块"||unit==="条";
  const r=isCnt?Math.max(1,Math.round(x)):(x>=100?Math.round(x):Math.round(x*10)/10);
  return r+" "+unit;
}
function peopleRule(n){
  if(n===1)return["一人食","快手盖饭或面，一菜一汤，简单不将就"];
  if(n===2)return["两菜一汤","两菜一汤，小炒为主，温馨刚好"];
  if(n===3)return["三菜一汤","三菜一汤，荤素搭配，小聚尽兴"];
  if(n===4)return["四菜一汤","四菜一汤起，必上一道硬菜撑场"];
  if(n===5)return["五菜一汤","五菜一汤，硬菜领衔，宾主尽欢"];
  if(n===6)return["六菜一汤","六道起双硬菜，可上火锅，宴客气派"];
  if(n===7)return["七菜一汤","七菜双硬菜，大桌排面，热闹团圆"];
  return["八菜一汤","八菜双硬菜带火锅，满汉全席的家常版"];
}

/* ============ pantry UI & matching ============ */
function pantrySet(){const s=new Set([...state.pantry].map(canonIng));if(state.baseOn)BASE.forEach(b=>s.add(b));return s}
const PANTRY_PREVIEW=22;
const pantryExpanded=new Set();
function buildPantryGroups(){
  const wrap=document.getElementById("pantryGroups");wrap.innerHTML="";
  PANTRY_GROUPS.forEach(g=>{
    const gd=document.createElement("div");gd.className="pgroup";gd.dataset.g=g.name;
    gd.innerHTML="<div class='gt'>"+g.name+" · "+g.items.length+"</div>";
    const chips=document.createElement("div");chips.className="pchips";
    const isExp=pantryExpanded.has(g.name);
    g.items.forEach((n,idx)=>{
      const b=document.createElement("button");b.type="button";
      b.className="pchip"+(state.pantry.has(n)?" on":"")+(state.baseOn&&BASE_SET.has(n)?" is-base":"");
      b.textContent=n;b.dataset.n=n;
      if(!isExp&&idx>=PANTRY_PREVIEW&&!state.pantry.has(n)){b.dataset.extra="1";b.style.display="none"}
      b.addEventListener("click",()=>{
        if(state.pantry.has(n))state.pantry.delete(n);else state.pantry.add(n);
        b.classList.toggle("on",state.pantry.has(n));
        if(state.pantry.has(n))delete b.dataset.extra;
        savePrefs();renderPantry();
      });
      chips.appendChild(b);
    });
    if(g.items.length>PANTRY_PREVIEW){
      const more=document.createElement("button");more.type="button";more.className="pchip pchip-more";
      const rest=g.items.length-PANTRY_PREVIEW;
      more.textContent=isExp?"收起":"更多 +"+rest;
      more.addEventListener("click",()=>{
        if(pantryExpanded.has(g.name))pantryExpanded.delete(g.name);else pantryExpanded.add(g.name);
        buildPantryGroups();
        if(state.pantryQ)filterPantryChips(state.pantryQ);
      });
      chips.appendChild(more);
    }
    gd.appendChild(chips);wrap.appendChild(gd);
  });
}
function syncPantryChips(){
  document.querySelectorAll(".pchip:not(.pchip-more)").forEach(c=>{
    c.classList.toggle("on",state.pantry.has(c.dataset.n));
    c.classList.toggle("is-base",state.baseOn&&BASE_SET.has(c.dataset.n));
    if(state.pantry.has(c.dataset.n))delete c.dataset.extra;
  });
}
function filterPantryChips(q){
  const cq=q?canonIng(q):q;
  document.querySelectorAll(".pgroup").forEach(g=>{
    let vis=0;
    const moreBtn=g.querySelector(".pchip-more");
    if(moreBtn)moreBtn.style.display=q?"none":"";
    g.querySelectorAll(".pchip:not(.pchip-more)").forEach(c=>{
      const hit=!q||c.dataset.n.includes(q)||(cq&&c.dataset.n.includes(cq));
      const show=q?hit:(hit&&!c.dataset.extra);
      c.style.display=show?"":"none";if(show)vis++;
    });
    g.style.display=vis?"":"none";
  });
}
function setPantry(arr){
  state.pantry=new Set(arr.map(canonIng));
  if(!arr.length)state.cook.clear();
  state.pantryAll=false;
  syncPantryChips();savePrefs();renderPantry();
}
function matchRows(){
  const have=pantrySet();
  let rows=D.map(d=>{
    const req=[...new Set(d.ing.map(g=>canonIng(g[0])))];
    const miss=req.filter(n=>!have.has(n));
    return {d,miss,cov:req.length?(req.length-miss.length)/req.length:0};
  }).filter(r=>r.d.s<=state.spicy&&r.d.m<=state.time);
  rows=rows.filter(r=>state.fullOnly?r.miss.length===0:r.cov>0);
  const zp=r=>(state.zone&&r.d.z===state.zone)?0:1;
  if(state.pantrySort==="time")rows.sort((a,b)=>(a.miss.length?1:0)-(b.miss.length?1:0)||a.d.m-b.d.m||zp(a)-zp(b));
  else if(state.pantrySort==="diff")rows.sort((a,b)=>(a.miss.length?1:0)-(b.miss.length?1:0)||a.d.d-b.d.d||zp(a)-zp(b));
  else rows.sort((a,b)=>b.cov-a.cov||a.miss.length-b.miss.length||zp(a)-zp(b)||a.d.m-b.d.m);
  return rows;
}
function renderPantry(){
  const rows=matchRows();
  const full=rows.filter(r=>r.miss.length===0);
  document.getElementById("pantryCnt").textContent=state.pantry.size+" 样食材";
  const pkc=document.getElementById("pkCnt");if(pkc)pkc.textContent=state.pantry.size;
  document.getElementById("resultCnt").textContent="能做 "+full.length+" 道 · 匹配 "+rows.length+" 道";
  const rl=document.getElementById("rlist");rl.innerHTML="";
  if(!rows.length){rl.innerHTML="<div class='empty' style='padding:26px'>冰箱太素，勾几样食材或点「随机冰箱」</div>"}
  const limit=state.pantryAll?rows.length:16;
  rows.slice(0,limit).forEach((r,i)=>{
    const d=r.d,z=ZONES[d.z];
    const row=document.createElement("div");row.className="rrow"+(r.miss.length===0?" full":"")+(state.cook.has(d.id)?" on":"");
    row.style.setProperty("--zc",z.color);row.style.animationDelay=(Math.min(i,16)*0.035)+"s";
    row.innerHTML="<span class='ck'>✓</span><div class='bd'><div class='nm'>"+d.n+"<span class='z'>"+z.name+"</span><span class='tm'>"+d.m+"′</span><button class='look' type='button'>做法</button></div><div class='cov'><i style='width:"+Math.round(r.cov*100)+"%'></i></div>"+
      (r.miss.length===0?"<div class='ok'>✓ 食材齐了，直接下锅</div>":"<div class='miss'>还缺 <b>"+r.miss.join("、")+"</b></div>")+"</div>";
    row.querySelector(".look").addEventListener("click",e=>{e.stopPropagation();openDish(d.id)});
    row.addEventListener("click",()=>{
      if(state.cook.has(d.id))state.cook.delete(d.id);else state.cook.add(d.id);
      row.classList.toggle("on",state.cook.has(d.id));
      document.getElementById("fireNote").textContent=state.cook.size?("已勾 "+state.cook.size+" 道 · 开火出菜单"):"勾定要做的菜 · 缺料会提示补货";
    });
    rl.appendChild(row);
  });
  const moreBtn=document.getElementById("rlistMore");
  if(moreBtn){
    if(rows.length>16){
      moreBtn.hidden=false;
      moreBtn.textContent=state.pantryAll?"收起列表（仅看前 16 道）":"展开全部 "+rows.length+" 道（还有 "+(rows.length-16)+" 道）";
    }else{
      moreBtn.hidden=true;
    }
  }
  // insight: which single addition unlocks the most dishes
  const have=pantrySet();const unlock=new Map();
  D.forEach(d=>{
    if(d.s>state.spicy||d.m>state.time)return;
    const req=[...new Set(d.ing.map(g=>canonIng(g[0])))];
    const miss=req.filter(n=>!have.has(n));
    if(miss.length===1){const x=miss[0];if(!unlock.has(x))unlock.set(x,[]);unlock.get(x).push(d.n)}
  });
  let best=null;unlock.forEach((v,k)=>{if(!best||v.length>best[1].length)best=[k,v]});
  const ins=document.getElementById("insight");
  if(state.pantry.size===0)ins.innerHTML="先勾选几样食材，或点 <b>随机冰箱</b>，看看家里这些料能组合出什么菜。";
  else if(best)ins.innerHTML="聪明补货：再买一样 <b>"+best[0]+"</b>，立刻解锁 <b>"+best[1].length+"</b> 道菜（"+best[1].slice(0,3).join("、")+"）。";
  else if(full.length)ins.innerHTML="冰箱已能做出 <b>"+full.length+"</b> 道菜，勾定即可开火，无需出门采购。";
  else ins.innerHTML="当前食材还凑不齐一道完整的菜，试试放宽辣度/耗时，或补一样主料。";
  document.getElementById("fireNote").textContent=state.cook.size?("已勾 "+state.cook.size+" 道 · 开火出菜单"):"勾定要做的菜 · 缺料会提示补货";
}

/* ============ map + living flowing ink layer ============ */
const mapbox=document.getElementById("mapbox");
const NS="http://www.w3.org/2000/svg";
let provEls=[];const labelEls={};
let mapFlowCanvas=null,mapFlowCtx=null,mapFlowW=0,mapFlowH=0,mapFlowT=0;
const mapInkRipples=[];
const mapInkStreams=[
  {y:.22,amp:.045,spd:.011,w:46,a:.075,c:"rgba(176,128,58,",ph:0.2},
  {y:.36,amp:.055,spd:.009,w:58,a:.09,c:"rgba(54,44,34,",ph:1.4},
  {y:.52,amp:.062,spd:.013,w:64,a:.085,c:"rgba(42,35,28,",ph:2.7},
  {y:.66,amp:.048,spd:.010,w:54,a:.08,c:"rgba(68,54,40,",ph:4.1},
  {y:.78,amp:.038,spd:.014,w:44,a:.065,c:"rgba(84,74,60,",ph:5.2}
];
const mapInkPools=Array.from({length:11},(_,i)=>({
  x:(i*0.11+0.05)%1.1,
  y:0.14+((i*37)%68)/100,
  rx:0.09+((i*17)%11)/100,
  ry:0.05+((i*13)%7)/100,
  vx:0.00032+((i*7)%5)*0.00009,
  vy:((i%2)?1:-1)*0.00007,
  ph:i*0.9,
  warm:i%3===0,
  a:0.055+((i*11)%6)*0.01
}));
function sizeMapFlow(){
  if(!mapFlowCanvas||!mapbox)return;
  const r=mapbox.getBoundingClientRect();
  if(!r.width||!r.height)return;
  const dpr=Math.min(devicePixelRatio||1,2);
  mapFlowW=r.width;mapFlowH=r.height;
  mapFlowCanvas.width=Math.round(mapFlowW*dpr);
  mapFlowCanvas.height=Math.round(mapFlowH*dpr);
  mapFlowCtx.setTransform(dpr,0,0,dpr,0,0);
}
function spawnMapInkCurrent(cx,cy,color){
  if(!mapFlowW||!mapFlowH)return;
  const nx=cx/1000, ny=cy/712;
  mapInkRipples.push({x:nx,y:ny,r:0.02,life:1,color:color||"#2f7d6e",drift:0});
}
function tickMapFlow(){
  if(mapFlowCtx&&running&&curView==="map"&&!gateOpen&&mapFlowW>0&&mapFlowH>0){
    mapFlowT+=0.016;
    const c=mapFlowCtx, w=mapFlowW, h=mapFlowH;
    c.clearRect(0,0,w,h);

    // 1. Drifting translucent ink & ochre wash pools ("水墨暗涌")
    for(let i=0;i<mapInkPools.length;i++){
      const p=mapInkPools[i];
      p.x+=p.vx;
      p.y+=p.vy+Math.sin(mapFlowT*0.55+p.ph)*0.00018;
      if(p.x>1.18)p.x=-0.18;
      if(p.y<0.08)p.y=0.08;
      if(p.y>0.9)p.y=0.9;
      const px=p.x*w, py=p.y*h;
      const rad=Math.max(24,p.rx*w*(1+Math.sin(mapFlowT*0.7+p.ph)*0.12));
      const g=c.createRadialGradient(px,py,0,px,py,rad);
      const col=p.warm?"178,128,56":"44,36,28";
      const alpha=p.a*(0.8+0.2*Math.sin(mapFlowT*0.8+p.ph));
      g.addColorStop(0,"rgba("+col+","+alpha.toFixed(3)+")");
      g.addColorStop(0.55,"rgba("+col+","+(alpha*0.42).toFixed(3)+")");
      g.addColorStop(1,"rgba("+col+",0)");
      c.save();
      c.translate(px,py);
      c.scale(1,0.58+Math.sin(mapFlowT*0.4+p.ph)*0.08);
      c.fillStyle=g;
      c.beginPath();c.arc(0,0,rad,0,Math.PI*2);c.fill();
      c.restore();
    }

    // 2. Sinuous flowing ink-mist currents across valleys & eastern sea ("流墨云脉")
    c.save();
    c.lineCap="round";
    for(let s=0;s<mapInkStreams.length;s++){
      const st=mapInkStreams[s];
      const flowShift=mapFlowT*st.spd*8;
      const baseY=st.y*h;
      const grad=c.createLinearGradient(0,baseY,w,baseY);
      const waveA=st.a*(0.82+0.18*Math.sin(mapFlowT*0.9+st.ph));
      grad.addColorStop(0,st.c+"0)");
      grad.addColorStop(0.18,st.c+waveA.toFixed(3)+")");
      grad.addColorStop(0.55,st.c+(waveA*1.25).toFixed(3)+")");
      grad.addColorStop(0.85,st.c+(waveA*0.85).toFixed(3)+")");
      grad.addColorStop(1,st.c+"0)");
      c.strokeStyle=grad;
      c.lineWidth=st.w*(w/640);
      c.beginPath();
      for(let k=0;k<=24;k++){
        const u=k/24;
        const x=u*w;
        const y=baseY+Math.sin(u*Math.PI*2.4-flowShift+st.ph)*(st.amp*h)+Math.cos(u*Math.PI*4.1-flowShift*1.3+st.ph)*(st.amp*h*0.35);
        if(k===0)c.moveTo(x,y);else c.lineTo(x,y);
      }
      c.stroke();
    }
    c.restore();

    // 3. Interactive pigment ink plumes drifting eastward when a cuisine is tapped
    for(let i=mapInkRipples.length-1;i>=0;i--){
      const rp=mapInkRipples[i];
      rp.life-=0.012;
      if(rp.life<=0){mapInkRipples.splice(i,1);continue}
      rp.r+=0.0042;
      rp.drift+=0.0014;
      const px=(rp.x+rp.drift)*w, py=rp.y*h;
      const rad=Math.max(4,rp.r*w);
      c.save();
      c.globalAlpha=rp.life*0.28;
      c.strokeStyle=rp.color;
      c.lineWidth=Math.max(1.5,14*rp.life);
      c.beginPath();
      c.ellipse(px,py,rad,rad*0.72,0,0,Math.PI*2);
      c.stroke();
      c.restore();
    }
  }
  requestAnimationFrame(tickMapFlow);
}
function buildMap(){
  // Layer 1: Reference-inspired Shanshui China base painting
  const bgImg=document.createElement("img");
  bgImg.className="map-shanshui";
  bgImg.src="assets/ink/map-shanshui.png";
  bgImg.alt="";
  bgImg.setAttribute("aria-hidden","true");
  mapbox.appendChild(bgImg);

  // Layer 2: Living flowing ink-wash current canvas underneath province vector overlay
  mapFlowCanvas=document.createElement("canvas");
  mapFlowCanvas.className="map-ink-flow";
  mapFlowCanvas.setAttribute("aria-hidden","true");
  mapbox.appendChild(mapFlowCanvas);
  mapFlowCtx=mapFlowCanvas.getContext("2d");

  // Layer 3: Crisp interactive SVG provinces, mineral pigment wash & calligraphy seals
  const svg=document.createElementNS(NS,"svg");svg.setAttribute("class","china");svg.setAttribute("viewBox","0 0 1000 712");
  const defs=document.createElementNS(NS,"defs");
  let dh='<filter id="gran" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.32" numOctaves="3" seed="11"/><feColorMatrix type="matrix" values="0 0 0 0 0.16 0 0 0 0 0.14 0 0 0 0 0.12 0 0 0 1.6 -0.72"/></filter>';
  dh+='<filter id="soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="7"/></filter>';
  PROVINCES.forEach((p,i)=>{
    const r=Math.max(16,Math.sqrt((p.a||600)/Math.PI)*1.28);const c=ZONES[p.z].color;
    dh+='<radialGradient id="w'+i+'" gradientUnits="userSpaceOnUse" cx="'+p.c[0]+'" cy="'+p.c[1]+'" r="'+r.toFixed(1)+'"><stop offset="0" stop-color="'+c+'" stop-opacity=".96"/><stop offset=".6" stop-color="'+c+'" stop-opacity=".76"/><stop offset="1" stop-color="'+c+'" stop-opacity=".48"/></radialGradient>';
  });
  dh+='<clipPath id="landClip">'+PROVINCES.map(p=>'<path d="'+p.d+'"/>').join("")+'</clipPath>';
  dh+='<clipPath id="vbClip"><rect x="0" y="0" width="1000" height="712"/></clipPath>';
  defs.innerHTML=dh;svg.appendChild(defs);
  const fillG=document.createElementNS(NS,"g");
  fillG.setAttribute("clip-path","url(#vbClip)");
  let outD="";
  PROVINCES.forEach((p,i)=>{
    const path=document.createElementNS(NS,"path");
    path.setAttribute("d",p.d);path.setAttribute("class","prov");path.setAttribute("fill","url(#w"+i+")");
    path.setAttribute("fill-opacity","0.08");path.dataset.i=i;path.dataset.z=p.z;
    path.setAttribute("role","button");path.setAttribute("aria-label",p.n+" · "+ZONES[p.z].name);
    fillG.appendChild(path);provEls.push(path);outD+=p.d;
    path.addEventListener("mouseenter",e=>{showTip(e,p);if(labelEls[p.z])labelEls[p.z].classList.add("hov")});
    path.addEventListener("mousemove",moveTip);
    path.addEventListener("mouseleave",()=>{hideTip();if(labelEls[p.z])labelEls[p.z].classList.remove("hov")});
    path.addEventListener("click",()=>selectZone(p.z,p));
  });
  svg.appendChild(fillG);
  // Crisp delicate ink province boundaries over the Shanshui mountain scroll
  const bleedG=document.createElementNS(NS,"g");bleedG.setAttribute("class","map-outline");bleedG.setAttribute("filter","url(#bleed)");bleedG.setAttribute("clip-path","url(#vbClip)");
  const bp=document.createElementNS(NS,"path");bp.setAttribute("d",outD);bp.setAttribute("fill","none");
  bp.setAttribute("stroke","#231c15");bp.setAttribute("stroke-opacity",".18");bp.setAttribute("stroke-width","2.8");bp.setAttribute("stroke-linejoin","round");
  bleedG.appendChild(bp);svg.appendChild(bleedG);
  const outG=document.createElementNS(NS,"g");outG.setAttribute("class","map-outline");outG.setAttribute("filter","url(#brush)");outG.setAttribute("clip-path","url(#vbClip)");
  const outline=document.createElementNS(NS,"path");outline.setAttribute("d",outD);outline.setAttribute("fill","none");
  outline.setAttribute("stroke","#231c15");outline.setAttribute("stroke-opacity",".66");outline.setAttribute("stroke-width","1.05");outline.setAttribute("stroke-linejoin","round");
  outG.appendChild(outline);svg.appendChild(outG);
  // vertical calligraphy zone labels + cinnabar/mineral seal on selection
  // Micro coastal/capital zones hide at rest to prevent collision, revealing crisply on hover/selection
  const MICRO_ZONES=new Set(["jing","jin_tj","hu","hk","mo"]);
  const LABEL_NUDGE={su:[8,-6],hui:[-9,4],ji:[7,-4],jin:[-7,2],gan:[0,4],min:[5,4],yue:[-2,-5],lu:[4,-2]};
  const labG=document.createElementNS(NS,"g");labG.setAttribute("class","zlabels");
  ZKEYS.forEach(k=>{
    let ax=0,ay=0,ta=0;
    PROVINCES.forEach(p=>{if(p.z===k){const a=p.a||600;ax+=p.c[0]*a;ay+=p.c[1]*a;ta+=a}});
    ax/=ta;ay/=ta;
    if(LABEL_NUDGE[k]){ax+=LABEL_NUDGE[k][0];ay+=LABEL_NUDGE[k][1];}
    const name=ZONES[k].name;
    const isMicro=MICRO_ZONES.has(k);
    const step=name.length>3?13:14;
    const g=document.createElementNS(NS,"g");g.setAttribute("class","zlabel"+(isMicro?" micro":""));
    const t=document.createElementNS(NS,"text");t.setAttribute("x",ax.toFixed(1));t.setAttribute("y",(ay-(name.length-1)*step*0.5).toFixed(1));
    t.setAttribute("text-anchor","middle");
    [...name].forEach((ch,i)=>{const ts=document.createElementNS(NS,"tspan");ts.setAttribute("x",ax.toFixed(1));ts.setAttribute("dy",i?step:0);ts.textContent=ch;t.appendChild(ts)});
    g.appendChild(t);
    const sy=ay+(name.length-1)*step*0.5+6;
    const seal=document.createElementNS(NS,"g");seal.setAttribute("class","zseal");
    const rc=document.createElementNS(NS,"rect");rc.setAttribute("x",(ax-8).toFixed(1));rc.setAttribute("y",sy.toFixed(1));rc.setAttribute("width","16");rc.setAttribute("height","16");rc.setAttribute("rx","2.5");rc.setAttribute("fill",ZONES[k].color);
    const sc=document.createElementNS(NS,"text");sc.setAttribute("x",ax.toFixed(1));sc.setAttribute("y",(sy+12).toFixed(1));sc.setAttribute("text-anchor","middle");sc.setAttribute("class","sc");sc.textContent=name[0];
    seal.appendChild(rc);seal.appendChild(sc);g.appendChild(seal);
    labG.appendChild(g);labelEls[k]=g;
  });
  svg.appendChild(labG);
  mapbox.appendChild(svg);
  const corners=document.createElement("div");corners.className="corners";mapbox.appendChild(corners);
  // nanhai inset
  const nh=document.createElement("div");nh.className="nanhai";
  const b=NANHAI.b;const pad=6;
  const nsvg=document.createElementNS(NS,"svg");nsvg.setAttribute("viewBox",(b[0]-pad)+" "+(b[1]-pad)+" "+(b[2]+pad*2)+" "+(b[3]+pad*2));
  const np=document.createElementNS(NS,"path");np.setAttribute("d",NANHAI.d);np.setAttribute("fill","#26211b");np.setAttribute("fill-opacity",".48");np.setAttribute("stroke","#26211b");np.setAttribute("stroke-width","1");np.setAttribute("stroke-opacity",".55");
  nsvg.appendChild(np);nh.appendChild(nsvg);
  const sp=document.createElement("span");sp.textContent="南海诸岛";nh.appendChild(sp);mapbox.appendChild(nh);
  requestAnimationFrame(sizeMapFlow);
  requestAnimationFrame(tickMapFlow);
}
const tip=document.getElementById("tip");
function sigDishes(z){return D.filter(d=>d.z===z).slice(0,3).map(d=>d.n).join(" · ")}
function showTip(e,p){
  if(window.matchMedia&&!window.matchMedia("(hover: hover)").matches)return;
  const z=ZONES[p.z];tip.style.setProperty("--zc",z.color);
  tip.innerHTML="<b>"+p.n+"</b><span class='tz'>"+z.name+" · "+z.flavor+"</span><div class='td'>"+sigDishes(p.z)+"</div>";
  tip.classList.add("show");moveTip(e);
}
function moveTip(e){
  const w=tip.offsetWidth,h=tip.offsetHeight;
  let x=e.clientX+16,y=e.clientY+16;
  if(x+w>innerWidth-10)x=e.clientX-w-16;
  if(y+h>innerHeight-10)y=e.clientY-h-16;
  tip.style.left=x+"px";tip.style.top=y+"px";
}
function hideTip(){tip.classList.remove("show")}
function paintMap(){
  provEls.forEach(el=>{
    const z=el.dataset.z;
    if(!state.zone)el.setAttribute("fill-opacity","0.08");
    else if(z===state.zone)el.setAttribute("fill-opacity","0.74");
    else el.setAttribute("fill-opacity","0.04");
  });
  ZKEYS.forEach(k=>{
    const g=labelEls[k];if(!g)return;
    const isSel=state.zone===k;
    g.classList.toggle("sel",isSel);
    g.classList.toggle("dim",!!state.zone&&!isSel);
    if(isSel&&g.parentNode)g.parentNode.appendChild(g);
  });
}
function selectZone(z,p){
  state.zone=(state.zone===z)?null:z;
  syncZoneUI();update();paintMap();renderReadout();
  if(state.zone){
    sInk();
    const anchor=p||PROVINCES.find(x=>x.z===z);
    if(anchor){
      spawnBloom(anchor.c[0],anchor.c[1],ZONES[z].color);
      spawnMapInkCurrent(anchor.c[0],anchor.c[1],ZONES[z].color);
    }
  }
}
function syncZoneUI(){
  const zs=document.getElementById("zoneSel");
  zs.value=state.zone||"";
  syncCustomSelect(zs);
  document.querySelectorAll(".lg").forEach(c=>c.classList.toggle("on",c.dataset.z===state.zone));
  document.querySelectorAll("#libZones .lg").forEach(c=>c.classList.toggle("on",c.dataset.z===libZone));
}
function renderReadout(){
  const r=document.getElementById("readout");
  if(!state.zone){
    r.style.setProperty("--zc","#6b625a");
    r.innerHTML="<span class='seal'>全</span><div class='rt'><h3>全国 · 家常随机 <span class='tag'>"+Object.keys(ZONES).length+" 分类 · "+D.length+" 道</span></h3><p>点一块地图或一枚图例，今晚便优先那一方水土的味道。</p><div class='sig'>"+["番茄炒蛋","麻婆豆腐","清蒸鲈鱼"].map(n=>"<button data-n='"+n+"'>"+n+"</button>").join("")+"</div></div>";
  }else{
    const z=ZONES[state.zone];r.style.setProperty("--zc",z.color);
    const allZ=D.filter(d=>d.z===state.zone);
    const sig=allZ.slice(0,4);
    r.innerHTML="<span class='seal'>"+z.name[0]+"</span><div class='rt'><h3>"+z.name+" <span class='tag'>"+z.flavor+"</span><span class='tag'>"+allZ.length+" 道</span></h3><p>"+z.desc+"</p><div class='sig'>"+sig.map(d=>"<button data-id='"+d.id+"'>"+d.n+"</button>").join("")+"</div></div>";
  }
  r.querySelectorAll(".sig button").forEach(b=>b.addEventListener("click",()=>{
    const id=b.dataset.id;const nm=b.dataset.n;
    const d=id!=null?D[+id]:D.find(x=>x.n===nm);if(d)openDish(d.id);
  }));
}
function buildLegend(){
  const lg=document.getElementById("legend");
  const all=document.createElement("button");all.className="lg";all.dataset.z="";all.style.setProperty("--zc","#6b625a");
  all.innerHTML="<i></i>全国";all.addEventListener("click",()=>{state.zone=null;syncZoneUI();update();paintMap();renderReadout()});
  lg.appendChild(all);
  ZKEYS.forEach(k=>{
    const c=document.createElement("button");c.className="lg";c.dataset.z=k;c.style.setProperty("--zc",ZONES[k].color);
    c.innerHTML="<i></i>"+ZONES[k].name;
    c.addEventListener("click",()=>selectZone(k));lg.appendChild(c);
  });
}

/* ============ panel render ============ */
function renderPeople(){
  document.getElementById("pNum").innerHTML=CN[state.people]+"<small> 人</small>";
  const r=peopleRule(state.people);
  document.getElementById("peopleRule").textContent=r[0];
  document.getElementById("pDesc").innerHTML="<b>"+r[0]+"</b><br>"+r[1];
  document.getElementById("pMinus").disabled=state.people<=1;
  document.getElementById("pPlus").disabled=state.people>=8;
}
function renderMenu(){
  const ml=document.getElementById("mlist");ml.innerHTML="";
  state.menu.forEach((d,i)=>{
    const z=ZONES[d.z];
    const row=document.createElement("div");row.className="mrow";row.style.setProperty("--zc",z.color);row.style.animationDelay=(i*0.05)+"s";
    row.innerHTML="<span class='idx'>"+(IDX[i]||String(i+1))+"</span><span class='nm'>"+d.n+"</span><span class='meta'><span class='tp'>"+d.t+"</span><span>"+d.m+"′</span><span class='sp'>"+"●".repeat(d.s||0)+"</span><button class='swap-mini' type='button' title='换一道'>换</button></span>";
    row.querySelector(".swap-mini").addEventListener("click",e=>{e.stopPropagation();swapSlotAt(i,false)});
    row.addEventListener("click",()=>openDish(d.id,i));
    ml.appendChild(row);
  });
  const warn=document.getElementById("menuWarn");
  if(warn){
    if(state.menu.length<state.slots.length){
      warn.hidden=false;
      warn.textContent="当前筛选条件较严，已凑出 "+state.menu.length+"/"+state.slots.length+" 道；可适当放宽耗时、辣度或难度。";
    }else warn.hidden=true;
  }
  const st=menuStats();
  document.getElementById("menuCnt").textContent=st.total+" 道"+(st.soup?" · 含汤":"");
  const ms=document.getElementById("mstats");
  ms.innerHTML="<div class='stat'><b>"+st.total+"</b><span>菜品</span></div><div class='stat'><b>"+st.homeTime+"′</b><span>预计总耗时</span></div><div class='stat hot'><b>"+(state.zone?st.zoneN+"/"+st.total:"—")+"</b><span>优先菜系占比</span></div>";
  document.getElementById("fireNote").textContent="买菜清单已汇总 · 食材按 "+state.people+" 人缩放";
}
function setMode(m,quiet){
  state.mode=m;
  const label=m==="prep"?"按菜名备菜":"看料做菜";
  const mc=m==="prep"?"#4f7d5a":"#b03a2e";
  const chip=document.getElementById("modeChip");
  chip.querySelector("span").textContent=label;
  chip.style.setProperty("--mc",mc);
  const nm=document.getElementById("navMode");
  nm.querySelector("span").textContent=label;
  nm.style.setProperty("--mc",mc);
  document.getElementById("navPick").style.display=(m==="pantry")?"":"none";
  document.getElementById("prepBlock").hidden=(m!=="prep");
  document.getElementById("pantryBlock").hidden=(m!=="pantry");
  document.getElementById("diffCtl").style.display=(m==="prep")?"":"none";
  document.getElementById("dietCtl").style.display=(m==="prep")?"":"none";
  const dt=document.getElementById("diceTxt");if(dt)dt.textContent=(m==="prep")?"随机一桌":"随机冰箱";
  document.getElementById("fire").innerHTML=(m==="prep")?"开火 · 照单备菜":"开火 · 看<span class='kai'>料</span>下锅";
  document.getElementById("mapBack").textContent=(m==="pantry")?"‹ 回食材":"‹ 回首页";
  document.getElementById("mapStep").textContent=(m==="pantry")?"第二步 · 定菜系":"第一步 · 定菜系";
  document.getElementById("menuStep").textContent=(m==="pantry")?"第三步 · 配菜单":"第二步 · 配菜单";
  if(m==="prep"){buildMenu();renderMenu()}else{renderPantry()}
}
function toggleMode(){
  const next=state.mode==="prep"?"pantry":"prep";
  setMode(next);
  if(next==="prep"&&curView==="pick")go("map");
  showToast("已切换为「"+(next==="prep"?"按菜名备菜":"看料做菜")+"」");
}
function update(){ if(state.mode==="prep"){buildMenu();renderMenu()}else{renderPantry()} }
function refresh(){renderPeople();update()}
function fillRange(el){const p=(el.value-el.min)/(el.max-el.min)*100;el.style.setProperty("--fill",p+"%")}

/* ============ ink gate / one-function views / ink wipe ============ */
const gateEl=document.getElementById("gate"),wipeEl=document.getElementById("inkwipe");
let wobN=0,transLock=false;
let gateOpen=false,gateDone=false,curView="";
const VIEWS=["map","pick","menu","lib"];
function showView(v){
  curView=v;
  blooms.length=0;sparks.length=0;
  VIEWS.forEach(k=>document.getElementById("view-"+k).classList.toggle("on",k===v));
  document.querySelectorAll(".nav-links a").forEach(a=>a.classList.toggle("on",a.dataset.view===v));
  document.querySelectorAll("#view-"+v+" .rv").forEach(el=>el.classList.add("in"));
  document.body.classList.remove("locked");
  window.scrollTo({top:0,behavior:"instant"});
}
function go(v){
  if(gateOpen){veilFade(()=>{closeGate();showView(v)});return}
  if(v===curView)return;
  veilFade(()=>showView(v));
}
function openGate(){gateOpen=true;gateEl.classList.remove("off","leaving");document.body.classList.add("gated","locked")}
function closeGate(){gateOpen=false;gateDone=true;gateEl.classList.add("off");document.body.classList.remove("gated","locked")}
const veilEl=document.getElementById("veil");
function veilOn(){veilEl.classList.remove("lift");veilEl.classList.add("on")}
function veilLift(){veilEl.classList.remove("on");veilEl.classList.add("lift")}
/* Video-matched "水墨开场" organic watercolor ink-bleed matte reveal:
   An irregular feathered dark-ink-rimmed aperture spreads organically from the tapped button
   across Xuan paper, revealing the live destination page directly inside the expanding ink blot */
let paperImgCache=null;
(function preloadPaper(){
  const img=new Image();
  img.onload=()=>{paperImgCache=img};
  img.src="assets/ink/rice-paper.png";
})();

function traceInkBlob(c,ox,oy,rad,seed,jagged){
  const N=88;
  c.beginPath();
  for(let i=0;i<=N;i++){
    const th=(i/N)*Math.PI*2;
    const n1=Math.sin(th*2+seed*1.1)*0.11;
    const n2=Math.cos(th*3-seed*1.7)*0.095;
    const n3=Math.sin(th*5+seed*2.3)*0.068;
    const n4=Math.cos(th*8+seed*0.7)*0.045*jagged;
    const n5=Math.sin(th*13-seed*3.1)*0.032*jagged;
    const n6=Math.cos(th*21+seed*4.2)*0.02*jagged;
    const r=Math.max(1,rad*(1+n1+n2+n3+n4+n5+n6));
    const x=ox+Math.cos(th)*r;
    const y=oy+Math.sin(th)*r;
    if(i===0)c.moveTo(x,y);else c.lineTo(x,y);
  }
  c.closePath();
}

function inkBloom(bubble,cb){
  if(transLock)return;
  transLock=true;
  const b=bubble.getBoundingClientRect();
  const cx=b.left+b.width/2, cy=b.top+b.height/2;
  const vw=innerWidth, vh=innerHeight;
  const maxR=Math.hypot(Math.max(cx,vw-cx),Math.max(cy,vh-cy));
  const dpr=Math.min(devicePixelRatio||1,2);

  const cv=document.createElement("canvas");
  cv.className="ink-reveal-canvas";
  cv.width=Math.round(vw*dpr);
  cv.height=Math.round(vh*dpr);
  wipeEl.innerHTML="";
  wipeEl.appendChild(cv);
  const c=cv.getContext("2d");
  c.setTransform(dpr,0,0,dpr,0,0);

  let paperPat=null;
  if(paperImgCache){try{paperPat=c.createPattern(paperImgCache,"repeat")}catch(e){}}

  const seed=1.3+(++wobN)*0.83;
  // Secondary organic ink bleed lobes radiating from the button toward screen quadrants
  const satellites=[
    {ang:-Math.PI*0.72,dist:0.22,delay:0.06,scale:0.74,sd:seed+1.7},
    {ang:-Math.PI*0.30,dist:0.24,delay:0.09,scale:0.78,sd:seed+3.1},
    {ang:-Math.PI*0.50,dist:0.34,delay:0.13,scale:0.86,sd:seed+4.6},
    {ang:Math.PI*0.18,dist:0.19,delay:0.08,scale:0.66,sd:seed+6.2},
    {ang:Math.PI*0.82,dist:0.19,delay:0.10,scale:0.66,sd:seed+7.5}
  ];
  // Delicate ink splatter droplets flying ahead of the wet capillary edge
  const drops=Array.from({length:26},(_,i)=>{
    const a=(i/26)*Math.PI*2+((i%3)-1)*0.14;
    return{a,lead:1.05+((i*17)%16)/100,sz:1.6+((i*13)%10)*0.48,sd:i*1.9};
  });

  sInk();
  const t0=performance.now();
  const D_PRE=190;    // 0..190ms: wet ink drop blooms on button & cover dissolves into Xuan paper
  const D_REVEAL=940; // 190..1130ms: organic feathered ink aperture reveals live next page
  let switched=false;

  function easeOutCubic(x){return 1-Math.pow(1-x,3)}
  function easeInOutQuart(x){return x<0.5?8*x*x*x*x:1-Math.pow(-2*x+2,4)/2}

  function frame(now){
    const elapsed=now-t0;
    c.clearRect(0,0,vw,vh);

    if(elapsed<D_PRE){
      // Phase 1: Drop wet ink on the tapped button while gently lifting Xuan-paper canvas
      const p=elapsed/D_PRE;
      const paperAlpha=easeOutCubic(p);
      c.save();
      c.globalAlpha=paperAlpha;
      c.fillStyle="#f2ead9";
      c.fillRect(0,0,vw,vh);
      if(paperPat){
        c.globalCompositeOperation="multiply";
        c.globalAlpha=paperAlpha*0.55;
        c.fillStyle=paperPat;
        c.fillRect(0,0,vw,vh);
        c.globalCompositeOperation="source-over";
      }
      // Initial dark wet-ink drop soaking into paper right at the button center
      const dropR=b.width*(0.24+0.34*easeOutCubic(p));
      c.globalAlpha=0.88*Math.sin(p*Math.PI*0.72+0.25);
      c.fillStyle="#1d1712";
      c.shadowColor="rgba(24,18,13,.65)";
      c.shadowBlur=16;
      traceInkBlob(c,cx,cy,dropR,seed,1.15);
      c.fill();
      c.restore();
      requestAnimationFrame(frame);
      return;
    }

    if(!switched){
      switched=true;
      cb();
      const activeView=document.querySelector(".view.on");
      if(activeView){
        activeView.classList.remove("ink-emerge");
        void activeView.offsetWidth;
        activeView.classList.add("ink-emerge");
        setTimeout(()=>activeView.classList.remove("ink-emerge"),680);
      }
      requestAnimationFrame(sizeMapFlow);
    }

    const q=Math.min(1,(elapsed-D_PRE)/D_REVEAL);
    const openE=easeInOutQuart(q);
    // Final 18% smoothly dissolves the outermost remaining Xuan-paper corner fringes
    const canvasAlpha=q>0.82?Math.max(0,1-(q-0.82)/0.18):1;
    const baseR=b.width*0.26+(maxR*1.26-b.width*0.26)*openE;

    c.save();
    c.globalAlpha=canvasAlpha;

    // 1. Solid Xuan-paper foreground layer (eaten away by the expanding ink blot)
    c.fillStyle="#f2ead9";
    c.fillRect(0,0,vw,vh);
    if(paperPat){
      c.save();
      c.globalCompositeOperation="multiply";
      c.globalAlpha=canvasAlpha*0.52;
      c.fillStyle=paperPat;
      c.fillRect(0,0,vw,vh);
      c.restore();
    }

    // 2. Feathered charcoal/sumi-e capillary bleed fringe just outside the aperture
    const rimAlpha=Math.max(0,1-q*0.55);
    c.save();
    // Outer diluted smoky ink-water halo
    c.fillStyle="rgba(54,44,35,"+(0.28*rimAlpha).toFixed(3)+")";
    c.shadowColor="rgba(40,32,24,"+(0.38*rimAlpha).toFixed(3)+")";
    c.shadowBlur=22;
    traceInkBlob(c,cx,cy,baseR*1.12,seed+0.4,1.35);
    c.fill();
    satellites.forEach(s=>{
      const sq=Math.max(0,(q-s.delay)/(1-s.delay));
      if(sq<=0)return;
      const sr=baseR*s.scale*easeOutCubic(sq);
      const sx=cx+Math.cos(s.ang)*maxR*s.dist*easeOutCubic(sq);
      const sy=cy+Math.sin(s.ang)*maxR*s.dist*easeOutCubic(sq);
      traceInkBlob(c,sx,sy,sr*1.11,s.sd+0.3,1.3);
      c.fill();
    });

    // Crisp jagged dark wet-ink soaked border (matches 00:04-00:07 video rim)
    c.fillStyle="rgba(26,20,15,"+(0.82*rimAlpha).toFixed(3)+")";
    c.shadowColor="rgba(18,14,10,"+(0.72*rimAlpha).toFixed(3)+")";
    c.shadowBlur=11;
    traceInkBlob(c,cx,cy,baseR*1.045,seed,1.55);
    c.fill();
    satellites.forEach(s=>{
      const sq=Math.max(0,(q-s.delay)/(1-s.delay));
      if(sq<=0)return;
      const sr=baseR*s.scale*easeOutCubic(sq);
      const sx=cx+Math.cos(s.ang)*maxR*s.dist*easeOutCubic(sq);
      const sy=cy+Math.sin(s.ang)*maxR*s.dist*easeOutCubic(sq);
      traceInkBlob(c,sx,sy,sr*1.045,s.sd,1.45);
      c.fill();
    });

    // Stray organic ink droplets ahead of the advancing ink border
    c.shadowBlur=4;
    c.fillStyle="rgba(28,22,17,"+(0.62*rimAlpha).toFixed(3)+")";
    drops.forEach(dr=>{
      const dist=baseR*dr.lead;
      const dx=cx+Math.cos(dr.a)*dist;
      const dy=cy+Math.sin(dr.a)*dist;
      if(dx<-20||dx>vw+20||dy<-20||dy>vh+20)return;
      c.beginPath();
      c.arc(dx,dy,dr.sz*(0.7+0.4*(1-q)),0,Math.PI*2);
      c.fill();
    });
    c.restore();

    // 3. Punch out the organic ink-bleed aperture to reveal the live destination page!
    c.save();
    c.globalCompositeOperation="destination-out";
    c.fillStyle="#000";
    c.shadowColor="#000";
    c.shadowBlur=14;
    traceInkBlob(c,cx,cy,baseR,seed,1.25);
    c.fill();
    satellites.forEach(s=>{
      const sq=Math.max(0,(q-s.delay)/(1-s.delay));
      if(sq<=0)return;
      const sr=baseR*s.scale*easeOutCubic(sq);
      const sx=cx+Math.cos(s.ang)*maxR*s.dist*easeOutCubic(sq);
      const sy=cy+Math.sin(s.ang)*maxR*s.dist*easeOutCubic(sq);
      traceInkBlob(c,sx,sy,sr,s.sd,1.22);
      c.fill();
    });
    c.restore();

    c.restore();

    if(q<1){
      requestAnimationFrame(frame);
    }else{
      cv.remove();
      transLock=false;
    }
  }
  requestAnimationFrame(frame);
}
function veilFade(cb){
  if(transLock)return;
  transLock=true;
  veilOn();
  setTimeout(()=>{
    cb();veilLift();
    transLock=false;
    setTimeout(()=>veilEl.classList.remove("lift"),700);
  },220);
}

/* ============ drawer ============ */
const drawer=document.getElementById("drawer"),scrim=document.getElementById("scrim");
let dwSlot=null;
function syncModalLock(){
  const open=drawer.classList.contains("show")||ticketWrap.classList.contains("show");
  document.body.classList.toggle("modal-open",open);
}
function fmtAmt(v,unit){
  if(isQualUnit(unit)||!v||v<=0)return unit||"适量";
  const x=v*state.people;
  const isCnt=unit==="个"||unit==="颗"||unit==="副"||unit==="张"||unit==="片"||unit==="根"||unit==="只"||unit==="块"||unit==="小块"||unit==="条";
  const r=isCnt?Math.max(1,Math.round(x)):(x>=100?Math.round(x):Math.round(x*10)/10);
  return r+" "+unit;
}
function isInMenu(id){
  return state.mode==="prep"?state.menu.some(x=>x.id===id):state.cook.has(id);
}
function toggleMenuDish(id){
  const d=D[id];if(!d)return;
  if(state.mode==="prep"){
    const idx=state.menu.findIndex(x=>x.id===id);
    if(idx>=0){
      if(state.menu.length<=1){showToast("今晚菜单至少保留一道菜");return}
      state.menu.splice(idx,1);state.slots.splice(idx,1);
      renderMenu();if(ticketWrap.classList.contains("show"))renderTicketBody();
      showToast("已将「"+d.n+"」移出今晚菜单");
    }else{
      const slotMap={"硬菜":"hard","小炒":"stir","素菜":"veg","汤羹":"soup","主食":"quick","火锅":"hotpot"};
      state.menu.push(d);state.slots.push(slotMap[d.t]||"stir");
      renderMenu();if(ticketWrap.classList.contains("show"))renderTicketBody();
      showToast("已将「"+d.n+"」加入今晚菜单");
    }
  }else{
    if(state.cook.has(id)){
      state.cook.delete(id);
      showToast("已将「"+d.n+"」移出今晚菜单");
    }else{
      state.cook.add(id);
      showToast("已将「"+d.n+"」加入今晚菜单");
    }
    renderPantry();if(ticketWrap.classList.contains("show"))renderTicketBody();
  }
  sStamp();
  openDish(id,null);
}
function buildBeginnerGuideHTML(d){
  const txt=(d.steps||[]).join(" ")+" "+(d.tip||"");
  const ingStr=(d.ing||[]).map(g=>g[0]).join(" ");
  const items=[];
  if(/炸|油温|成热|复炸|滑油/.test(txt)) items.push("<b>筷子测油温</b>：插干燥木筷——四成温油微冒细泡（滑肉/滑鱼）；六成热迅速冒密集小泡（初炸定型）；七八成热微冒青烟急翻泡（高温复炸逼油）。");
  if(/焯水|焯沸|撇沫|撇净/.test(txt)) items.push("<b>冷热水焯水</b>：猪牛羊鸡鸭与骨类一律<b>冷水下锅</b>煮沸撇沫逼血水；绿叶菜、笋、豆腐等<b>水沸下锅</b>快焯护色去涩。");
  if(/上浆|滑散|抓黏/.test(txt)) items.push("<b>嫩肉上浆</b>：肉丝/肉片逆纹切，加底味与少许清水顺同一方向抓至吸干发黏，再拌淀粉，最后淋半勺油封浆防粘锅。");
  if(/勾.*芡|水淀粉/.test(txt)) items.push("<b>水淀粉勾芡</b>：按约 1 勺淀粉兑 3 勺清水调匀，临下锅前再搅一次防沉底；转中大火沿锅边分次淋入并轻推至亮稠。");
  if(/糖色|琥珀|枣红/.test(txt)) items.push("<b>炒糖色不发苦</b>：全程极小火炒至糖融化、大泡转细密小泡呈琥珀枣红色，立刻下肉翻炒或冲热开水，多等5秒就易焦苦。");
  if(/炖|焖|煨|蒸|烤|卤/.test(txt)) items.push("<b>安全判断熟透</b>：肉色与穿透感不能独立确认安全，建议用食品温度计插入最厚处（避开骨头）测温——禽肉（鸡/鸭/鹅）及肉糜/内脏达 <b>74℃</b>，整块猪/牛/羊肉达 <b>63℃</b> 并静置 3 分钟；炖煮中途补水务必加<b>热开水</b>防肉变柴。");
  if(/酸菜|咸肉|腊肉|火腿|榨菜|梅干菜|豆瓣酱|雪菜|糟辣椒|菜脯/.test(ingStr)) items.push("<b>防咸小诀窍</b>：本菜含腌腊/酱料底盐，烹制尾段务必先尝汤汁咸度再决定是否补盐。");
  if(/四季豆|豆角|牛肝菌|野生菌|杂菌|鸡枞|白果|鱼胆|蟹鳃/.test(txt+ingStr)) items.push("<b>安全红线</b>：豆角/菌菇类务必彻底加热熟透绝不半生尝味；蟹鳃胃肠与鱼胆须摘净。");
  if(!items.length) items.push("<b>新手备菜原则</b>：开火前先把葱姜蒜、配菜和碗汁全部切好兑好放手边，下锅按步骤顺手投放就不慌乱。");
  const body=items.slice(0,4).map(x=>"<li>"+x+"</li>").join("");
  return "<details class='dw-guide'><summary>新手入厨速查 · 本菜关键技巧（点开查看）</summary><ul>"+body+"</ul></details>";
}
function getEffectiveDish(d){
  const ov=window.ZaoAppeal?ZaoAppeal.getOverride(d.id):null;
  const customSteps=(ov&&Array.isArray(ov.customSteps))?ov.customSteps.filter(s=>typeof s==="string"&&s.trim()):[];
  const steps=customSteps.length?customSteps:d.steps;
  const tip=(ov&&typeof ov.customTip==="string"&&ov.customTip.trim())?ov.customTip.trim():d.tip;
  const regionalNotes=(ov&&Array.isArray(ov.regionalNotes))?ov.regionalNotes:[];
  return {dish:d,steps,tip,regionalNotes,ov};
}
function buildAdoptedHTML(d,eff){
  const e=eff||getEffectiveDish(d);
  if(!e.regionalNotes.length)return "";
  const esc=window.ZaoAppeal?ZaoAppeal.escapeHTML:(s=>String(s));
  const items=e.regionalNotes.map(n=>"<div class='ad-item'><span class='ad-tag'>"+esc(n.region)+"</span>"+esc(n.text)+"</div>").join("");
  return "<div class='dw-adopted'><b>已采纳用户地域/修订补充：</b>"+items+"</div>";
}
function buildAppealHTML(d){
  if(!window.ZaoAppeal)return "";
  const esc=ZaoAppeal.escapeHTML;
  const items=ZaoAppeal.listByDish(d.id);
  const cnt=items.length;
  const typesHTML=Object.entries(ZaoAppeal.TYPES).map(([k,v],i)=>"<button type='button' class='ap-type"+(i===0?" on":"")+"' data-type='"+k+"'>"+esc(v.label)+"</button>").join("");
  const listHTML=cnt?("<div class='ap-list'>"+items.slice(0,5).map(it=>{
    const st=ZaoAppeal.STATUS[it.status]||ZaoAppeal.STATUS.pending;
    const tp=ZaoAppeal.TYPES[it.type]?ZaoAppeal.TYPES[it.type].label:"申诉";
    const reg=it.region?(" · "+esc(it.region)):"";
    const rev=it.reviewNote?("<div class='ap-rev'>管理端审核意见："+esc(it.reviewNote)+"</div>"):"";
    return "<div class='ap-card'><div class='ap-card-h'><span class='ap-st "+st.cls+"'>"+st.label+"</span><b>"+esc(tp)+reg+"</b><span class='ap-id'>"+esc(it.id)+"</span><button type='button' class='ap-copy' data-copy='"+esc(it.id)+"'>复制工单</button></div><div>"+esc(it.content)+"</div>"+rev+"</div>";
  }).join("")+"</div>"):"";
  return "<div class='dw-sec'>做法申诉 <span class='n'>纠错 · 补充地域做法</span></div>"+
    "<div class='dw-appeal'>"+
      "<button type='button' class='ap-trigger' id='apToggle'><span>觉得做法有误或当地做法不同？提交申诉</span><span class='ap-arr'>"+(cnt?("已提 "+cnt+" 条 · "):"")+"展开 ▾</span></button>"+
      "<form class='ap-form' id='apForm' hidden>"+
        "<div class='ap-types' id='apTypes'>"+typesHTML+"</div>"+
        "<div class='ap-field'><label for='apRegion'>所属地域 / 流派（选填）</label><input id='apRegion' type='text' maxlength='40' placeholder='如：川南自贡 / 辽西 / 潮汕 / 家里传法'></div>"+
        "<div class='ap-field'><label for='apContent'>具体说明或建议做法（必填）</label><textarea id='apContent' maxlength='1200' placeholder='请写明哪一步有误、配料用量建议，或家乡特色做法的具体步骤与火候…' required></textarea></div>"+
        "<div class='ap-field'><label for='apAuthor'>称呼 / 参考依据（选填）</label><input id='apAuthor' type='text' maxlength='40' placeholder='如：本地食客 / 某地老字号做法'></div>"+
        "<div class='ap-fhint'>本地试用说明：申诉与审核记录仅保存在当前浏览器中，不会自动同步至其他设备；在管理端审核采纳后可立即于本机生效预览。</div>"+
        "<div class='ap-btns'><button type='submit' class='ap-sub'>提交申诉（待审核）</button><button type='button' class='ap-can' id='apCancel'>收起</button></div>"+
      "</form>"+
      listHTML+
    "</div>";
}
function copyPlainText(txt){
  const fallback=()=>{try{const ta=document.createElement("textarea");ta.value=txt;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();const ok=document.execCommand("copy");document.body.removeChild(ta);return ok;}catch(_){return false;}};
  if(navigator.clipboard&&navigator.clipboard.writeText){
    return navigator.clipboard.writeText(txt).then(()=>true).catch(()=>fallback());
  }
  return Promise.resolve(fallback());
}
let dwDishId=null;
function syncAdminBadge(){
  const el=document.getElementById("adminEntry");
  if(!el||!window.ZaoAppeal)return;
  if(!ZaoAppeal.config.showAdminLink){el.style.display="none";return;}
  el.style.display="";
  const p=ZaoAppeal.pendingCount();
  el.innerHTML=p?("管理端审核 <span class='ft-dot'>"+p+"</span>"):"管理端审核";
}
function handleAppealSync(e){
  if(e&&e.key&&window.ZaoAppeal&&e.key!==ZaoAppeal.config.storageKey)return;
  syncAdminBadge();
  if(drawer.classList.contains("show")&&dwDishId!=null){
    const apForm=drawer.querySelector("#apForm");
    if(!apForm||apForm.hidden)openDish(dwDishId,dwSlot);
  }
}
function bindAppealUI(d,slot){
  if(!window.ZaoAppeal)return;
  const tog=drawer.querySelector("#apToggle");
  const form=drawer.querySelector("#apForm");
  if(!tog||!form)return;
  let selType="method";
  const setOpen=open=>{
    form.hidden=!open;
    const arr=tog.querySelector(".ap-arr");
    const cnt=ZaoAppeal.listByDish(d.id).length;
    if(arr)arr.textContent=(cnt?("已提 "+cnt+" 条 · "):"")+(open?"收起 ▴":"展开 ▾");
    if(open){const ta=form.querySelector("#apContent");if(ta)setTimeout(()=>ta.focus(),60);}
  };
  tog.addEventListener("click",()=>setOpen(form.hidden));
  const can=form.querySelector("#apCancel");
  if(can)can.addEventListener("click",()=>setOpen(false));
  form.querySelectorAll(".ap-type").forEach(btn=>{
    btn.addEventListener("click",()=>{
      selType=btn.dataset.type||"method";
      form.querySelectorAll(".ap-type").forEach(b=>b.classList.toggle("on",b===btn));
      const regInp=form.querySelector("#apRegion");
      if(regInp&&selType==="regional")regInp.placeholder="请填写地域流派，如：川南自贡 / 辽西 / 潮汕";
    });
  });
  form.addEventListener("submit",e=>{
    e.preventDefault();
    const region=(form.querySelector("#apRegion").value||"").trim();
    const content=(form.querySelector("#apContent").value||"").trim();
    const author=(form.querySelector("#apAuthor").value||"").trim();
    if(content.length<4){showToast("请至少填写 4 个字的申诉说明");return;}
    if(selType==="regional"&&!region){showToast("地域做法申诉请填写所属地域或流派");form.querySelector("#apRegion").focus();return;}
    try{
      const rec=ZaoAppeal.submit({dishId:d.id,dishName:d.n,zone:d.z,zoneName:ZONES[d.z]?ZONES[d.z].name:"",type:selType,region,content,author});
      sStamp();
      syncAdminBadge();
      showToast("申诉已提交（"+rec.id+"），等待管理端审核");
      openDish(d.id,slot);
    }catch(err){
      showToast(err&&err.message?err.message:"提交失败，请检查输入");
    }
  });
  drawer.querySelectorAll(".ap-copy").forEach(btn=>{
    btn.addEventListener("click",()=>{
      const it=ZaoAppeal.get(btn.dataset.copy);
      if(!it)return;
      copyPlainText(JSON.stringify(it,null,2)).then(ok=>showToast(ok?"已复制申诉工单 JSON，可直接导入管理端":"复制失败，请手动查看管理端"));
    });
  });
}
function openDish(id,slot){
  const d=D[id];if(!d)return;dwDishId=d.id;dwSlot=(slot!=null)?slot:null;
  const z=ZONES[d.z];drawer.style.setProperty("--zc",z.color);
  const inM=isInMenu(d.id);
  const actBtn=dwSlot!=null
    ? "<button class='btn-seal' id='dwSwap'>换一道</button>"
    : "<button class='"+(inM?"ghost":"btn-seal")+"' id='dwAddMenu'>"+(inM?"移出今晚菜单":"加入今晚菜单")+"</button>";
  const regTxt=d.reg?(" · "+d.reg):"";
  const eff=getEffectiveDish(d);
  const showSteps=eff.steps;
  const showTip=eff.tip;
  const esc=window.ZaoAppeal?ZaoAppeal.escapeHTML:(s=>String(s));
  const tipHTML=showTip?("<div class='dw-tip'><b>火候提示：</b>"+esc(showTip)+"</div>"):"";
  const noteHTML=d.note?("<div class='dw-note'><b>工艺备注：</b>"+esc(d.note)+"</div>"):"";
  const adoptedHTML=buildAdoptedHTML(d,eff);
  const stCls=d.st==="重点待核"?"st-warn":(d.st==="已复核"?"st-ok":"st-badge");
  const stHTML=d.st?("<span class='"+stCls+"'>"+d.st+"</span>"):"";
  const guideHTML=buildBeginnerGuideHTML({ing:d.ing,steps:showSteps,tip:showTip});
  const appealHTML=buildAppealHTML(d);
  drawer.innerHTML="<button class='close' aria-label='关闭'>✕</button>"+
    "<div class='dw-zone'><span class='seal'>"+z.name[0]+"</span>"+z.name+regTxt+" · "+z.flavor+"</div>"+
    "<h3>"+d.n+"</h3><p class='desc'>"+d.desc+"</p>"+
    "<div class='dw-stats'><div><b>"+d.m+"′</b><span>耗时</span></div><div><b>"+"★".repeat(d.d)+"</b><span>难度</span></div><div><b style='color:#c3272b'>"+(d.s?"●".repeat(d.s):"—")+"</b><span>"+SP[d.s]+"</span></div><div><b>"+d.p+"–"+d.q+"</b><span>适合人数</span></div></div>"+
    "<div class='dw-sec'>食材 · 按 "+state.people+" 人缩放 <span class='n'>×"+state.people+"</span></div>"+
    "<table class='ing'>"+d.ing.map(g=>"<tr><td>"+g[0]+"</td><td>"+fmtAmt(g[1],g[2])+"</td></tr>").join("")+"</table>"+
    "<div class='dw-sec'>做法</div><ol class='steps'>"+showSteps.map(s=>"<li>"+esc(s)+"</li>").join("")+"</ol>"+
    tipHTML+guideHTML+noteHTML+adoptedHTML+appealHTML+
    "<div class='dw-sec'>标签</div><div class='dw-tags'>"+["<span>"+d.t+"</span>"].concat(d.tags.map(t=>"<span>"+t+"</span>")).join("")+stHTML+"</div>"+
    "<div class='dw-acts'>"+actBtn+"<button class='ghost' id='dwClose'>"+(ticketWrap.classList.contains("show")?"回到菜单签":"关闭")+"</button></div>";
  drawer.querySelector(".close").addEventListener("click",closeDrawer);
  drawer.querySelector("#dwClose").addEventListener("click",closeDrawer);
  const sw=drawer.querySelector("#dwSwap");if(sw)sw.addEventListener("click",swapSlot);
  const am=drawer.querySelector("#dwAddMenu");if(am)am.addEventListener("click",()=>toggleMenuDish(d.id));
  bindAppealUI(d,dwSlot);
  drawer.classList.add("show");scrim.classList.add("show");syncModalLock();
}
function closeDrawer(){drawer.classList.remove("show");scrim.classList.remove("show");dwSlot=null;dwDishId=null;syncModalLock()}
function swapSlotAt(idx,reopen){
  if(idx==null||!state.menu[idx])return;
  const used=new Set(state.menu.map(d=>d.id));
  const slot=state.slots[idx]||"stir";
  let f=pool(slot,used,0);if(!f.length)f=pool(slot,used,1);if(!f.length)f=pool(slot,used,2);
  const nd=pickWeighted(f,slot);
  if(nd){
    state.menu[idx]=nd;renderMenu();sStamp();
    if(reopen)openDish(nd.id,idx);
    if(ticketWrap.classList.contains("show"))renderTicketBody();
  }else{
    showToast("当前条件下暂无可替换菜品，可适当放宽耗时或辣度");
  }
}
function swapSlot(){swapSlotAt(dwSlot,true)}
scrim.addEventListener("click",closeDrawer);

/* ============ ticket ============ */
const ticketWrap=document.getElementById("ticketWrap");
/* stove schedule: slow-simmer/hotpot dishes run unattended from T-m;
   active wok dishes chain back-to-back, with quick soups right at the end */
function cookTimeline(m){
  const sumT=m.reduce((a,d)=>a+d.m,0), maxT=m.reduce((a,d)=>Math.max(a,d.m),0);
  const isSlow=d=>d.t==="火锅"||d.m>=35;
  const isFastSoup=d=>d.t==="汤羹"&&!isSlow(d);
  const passive=m.filter(isSlow);
  const active=m.filter(d=>!isSlow(d)).sort((a,b)=>(isFastSoup(a)?1:0)-(isFastSoup(b)?1:0)||b.m-a.m);
  const actSum=active.reduce((a,d)=>a+d.m,0);
  const passMax=passive.reduce((a,d)=>Math.max(a,d.m),0);
  /* prep always leads; the wok chain must fit after it, simmer pots overlap */
  const T=Math.max(Math.round(maxT+sumT*0.25),10+actSum,10+passMax);
  const items=[{t:0,prep:true,note:"洗切腌配 · 照买菜清单核料"}];
  passive.forEach(d=>items.push({t:T-d.m,d,note:d.t==="火锅"?"先熬底汤，菜盘备好随涮随下":"先上灶小火自炖，间隙备别的料"}));
  let cursor=T-actSum;
  active.forEach((d,i)=>{
    const note=isFastSoup(d)
      ? "临上桌前快速滚汤，鲜热走菜"
      : (i===active.length-1?"临上桌前下锅，出锅即走菜":"这道出锅后接下一道，灶不空烧");
    items.push({t:cursor,d,note});
    cursor+=d.m;
  });
  items.sort((a,b)=>a.t-b.t);
  return {T,items};
}
function missingShopList(m){
  const have=pantrySet();
  const map=new Map();
  m.forEach(d=>d.ing.forEach(g=>{
    const cn=canonIng(g[0]);
    if(have.has(cn))return;
    const k=cn+"|"+g[2];
    map.set(k,(map.get(k)||0)+g[1]*state.people);
  }));
  return [...map.entries()].map(([k,v])=>{const [n,u]=k.split("|");return {n,u,amt:fmtAmtRaw(v,u)}});
}
function renderTicketBody(){
  const zoneName=state.zone?ZONES[state.zone].name:"全国风味";
  let m,foot,metaExtra,shopHTML="";
  if(state.mode==="prep"){
    if(!state.menu.length){buildMenu();renderMenu()}
    m=state.menu;
    const shop=shoppingList();
    foot="<b>买菜清单已汇总</b> · "+shop.length+" 样 · 按 "+state.people+" 人缩放<br>照单抓药一次买齐；想换哪道，点菜名进做法页里换。";
    metaExtra="<span>总耗时 <b>"+menuStats().homeTime+"′</b></span>";
    shopHTML="<div class='shop'><h4>买菜清单 <span class='n'>已去重合并 · "+shop.length+" 样 · 按 "+state.people+" 人</span></h4><div class='shopgrid'>"+shop.map(s=>"<div><span>"+s.n+"</span><b>"+s.amt+"</b></div>").join("")+"</div></div>";
  }else{
    const rows=matchRows();
    let chosen=[...state.cook].map(id=>D[id]).filter(Boolean);
    if(!chosen.length){
      const full=rows.filter(r=>r.miss.length===0);
      chosen=(full.length?full:rows).slice(0,Math.max(2,Math.min(4,state.people+1))).map(r=>r.d);
    }
    m=chosen;
    const missList=missingShopList(m);
    foot=missList.length
      ? "<b>还需补货 "+missList.length+" 样</b>（按 "+state.people+" 人估算）<div class='misslist'>"+missList.map(s=>"<span>"+s.n+"<b>"+s.amt+"</b></span>").join("")+"</div>"
      : "<b>无需采购</b> · 冰箱食材已齐<br>直接开火，家里有什么做什么；点菜名可看完整做法。";
    metaExtra=missList.length?"<span>缺料 <b>"+missList.length+"</b> 样</span>":"<span>缺料 <b>0</b> · 无需采购</span>";
  }
  if(!m.length){m=state.menu.length?state.menu:D.slice(0,3)}
  const tl=cookTimeline(m);
  const orderHTML="<div class='shop tk-order'><h4>灶上时间线 <span class='n'>以上桌为 0 点 · 共 "+tl.T+"′ · 点菜名看做法</span></h4><ul class='tl'>"+
    tl.items.map(it=>{
      const lab="-"+(tl.T-it.t)+"′";
      if(it.prep)return "<li class='prep'><span class='t'>"+lab+"</span><div class='bd'><span class='n'>备料</span><span class='note'>"+it.note+"</span></div></li>";
      return "<li data-id='"+it.d.id+"' tabindex='0' role='button' style='--zc:"+ZONES[it.d.z].color+"'><span class='t'>"+lab+"</span><div class='bd'><span class='n'>"+it.d.n+"</span><span class='note'>"+it.note+"</span></div><span class='go'>做法 ›</span></li>";
    }).join("")+"</ul></div>";
  document.getElementById("ticketBody").innerHTML=
    "<div class='tk-head'><span class='seal'>火</span><h3>今晚菜单</h3><div class='sub'>"+(state.mode==="prep"?"按菜名备菜":"看料做菜")+" · "+zoneName+" · 已开火</div></div>"+
    "<div class='tk-meta'><span><b>"+state.people+"</b> 人食</span><span><b>"+m.length+"</b> 道菜</span><span>辣度上限 <b>"+SP[state.spicy]+"</b></span>"+metaExtra+"</div>"+
    "<ul class='tk-list'>"+m.map((d,i)=>{const z=ZONES[d.z];return "<li data-id='"+d.id+"' tabindex='0' role='button' style='--zc:"+z.color+"'><span class='no'>"+(IDX[i]||String(i+1))+"</span><div class='bd'><div class='nm'>"+d.n+"<span class='z'>"+z.name+"</span><span class='go'>做法 ›</span></div><div class='ig'>"+d.ing.slice(0,3).map(g=>g[0]+" "+fmtAmt(g[1],g[2])).join("、")+" 等</div></div><span class='tm'>"+d.m+"′</span></li>"}).join("")+"</ul>"+
    orderHTML+shopHTML+
    "<div class='tk-foot'>"+foot+"</div>"+
    "<div class='tk-acts'><button class='ghost' id='tkCopy'>复制菜单</button><button class='btn-seal' id='tkClose'>回到灶台</button></div>";
  document.getElementById("tkClose").addEventListener("click",closeTicket);
  document.getElementById("tkCopy").addEventListener("click",copyMenu);
  document.querySelectorAll("#ticketBody li[data-id]").forEach(li=>{
    const id=+li.dataset.id;
    const si=state.mode==="prep"?state.menu.findIndex(x=>x.id===id):-1;
    const open=()=>openDish(id,si>=0?si:null);
    li.addEventListener("click",open);
    li.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open()}});
  });
}
function openTicket(){
  renderTicketBody();
  ticketWrap.classList.add("show");syncModalLock();sFire();
  spawnSparks();
}
function closeTicket(){ticketWrap.classList.remove("show");syncModalLock()}
function copyMenu(){
  const lines=["【灶上山河 · 今晚菜单】",(state.mode==="prep"?"按菜名备菜":"看料做菜")+" · "+state.people+"人食 · "+(state.zone?ZONES[state.zone].name:"全国风味"),""];
  let m;
  if(state.mode==="prep"){m=state.menu}
  else{const rows=matchRows();m=[...state.cook].map(id=>D[id]).filter(Boolean);if(!m.length)m=(rows.filter(r=>!r.miss.length).length?rows.filter(r=>!r.miss.length):rows).slice(0,4).map(r=>r.d)}
  m.forEach((d,i)=>{
    const eff=getEffectiveDish(d);
    lines.push((IDX[i]||String(i+1))+"、"+d.n+"（"+ZONES[d.z].name+" · "+d.m+"分钟）  "+d.ing.map(g=>g[0]+fmtAmt(g[1],g[2])).join("、"));
    eff.steps.forEach((s,k)=>lines.push("   "+(k+1)+") "+s));
    if(eff.tip)lines.push("   火候提示："+eff.tip);
    eff.regionalNotes.forEach(n=>lines.push("   地域补充（"+n.region+"）："+n.text));
  });
  if(state.mode==="prep"){
    lines.push("","【买菜清单】");
    shoppingList().forEach(s=>lines.push(s.n+" "+s.amt));
  }else{
    const missList=missingShopList(m);
    lines.push("",missList.length?("【还需补货】"+missList.map(s=>s.n+" "+s.amt).join("、")):"【无需采购】冰箱食材已齐");
  }
  const tl=cookTimeline(m);
  lines.push("","【灶上时间线 · 以上桌为0点 · 共"+tl.T+"分钟】");
  tl.items.forEach(it=>lines.push("-"+(tl.T-it.t)+"′  "+(it.prep?"备料":it.d.n)+" · "+it.note));
  const txt=lines.join("\n");
  const done=()=>{const b=document.getElementById("tkCopy");b.textContent="已复制 ✓";setTimeout(()=>b.textContent="复制菜单",1600);sStamp()};
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(done).catch(()=>fallbackCopy(txt,done))}
  else fallbackCopy(txt,done);
}
function fallbackCopy(txt,done){const ta=document.createElement("textarea");ta.value=txt;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();try{document.execCommand("copy");done()}catch(e){}document.body.removeChild(ta)}
ticketWrap.addEventListener("click",e=>{if(e.target===ticketWrap)closeTicket()});

/* ============ library ============ */
let libZone="",libType="",libSort="def",libQ="",libLimit=48;
const ZONE_COUNTS=(()=>{const m={};D.forEach(d=>{m[d.z]=(m[d.z]||0)+1});return m})();
function buildLibZones(){
  const lz=document.getElementById("libZones");
  lz.innerHTML="";
  const all=document.createElement("button");all.className="lg"+(libZone?"":" on");all.dataset.z="";all.style.setProperty("--zc","#6b625a");all.innerHTML="<i></i>全部 <small>"+D.length+"</small>";
  all.addEventListener("click",()=>{libZone="";libLimit=48;renderLib();buildLibZones()});lz.appendChild(all);
  Object.keys(ZONES).forEach(k=>{
    const c=document.createElement("button");c.className="lg"+(libZone===k?" on":"");c.dataset.z=k;c.style.setProperty("--zc",ZONES[k].color);
    c.innerHTML="<i></i>"+ZONES[k].name+" <small>"+(ZONE_COUNTS[k]||0)+"</small>";
    c.addEventListener("click",()=>{libZone=(libZone===k?"":k);libLimit=48;renderLib();buildLibZones()});lz.appendChild(c);
  });
}
function renderLib(){
  let arr=D.filter(d=>{
    if(libZone&&d.z!==libZone)return false;
    if(libType&&d.t!==libType)return false;
    if(libQ){const s=(d.n+(d.reg||"")+d.desc+d.tags.join("")+d.ing.map(g=>g[0]).join("")+ZONES[d.z].name).toLowerCase();if(!s.includes(libQ.toLowerCase()))return false}
    return true;
  });
  if(libSort==="time")arr.sort((a,b)=>a.m-b.m);
  else if(libSort==="diff")arr.sort((a,b)=>b.d-a.d);
  else if(libSort==="spicy")arr.sort((a,b)=>b.s-a.s);
  const grid=document.getElementById("dgrid");grid.innerHTML="";
  const libSub=document.getElementById("libSub");
  if(libSub)libSub.textContent="收录大江南北 "+Object.keys(ZONES).length+" 个风味分类共 "+D.length+" 道地方名菜与家常味。按菜系、类型、地域或食材检索，点开可查看按人数缩放后的配料与做法，并一键加入今晚菜单。";
  const shown=Math.min(arr.length,libLimit);
  document.getElementById("libCount").innerHTML="共 <b>"+D.length+"</b> 道 · 匹配 <b>"+arr.length+"</b> 道"+(libZone?" · "+ZONES[libZone].name:"")+(arr.length>shown?"（已展 "+shown+" 道）":"");
  const moreBtn=document.getElementById("libMore");
  if(!arr.length){
    grid.innerHTML="<div class='empty'>灶上暂无此味，换个条件试试</div>";
    if(moreBtn)moreBtn.hidden=true;
    return;
  }
  const frag=document.createDocumentFragment();
  arr.slice(0,shown).forEach((d,i)=>{
    const z=ZONES[d.z];
    const c=document.createElement("div");c.className="dcard";c.style.setProperty("--zc",z.color);c.style.animationDelay=Math.min((i%48)*0.02,0.32)+"s";
    const regSpan=d.reg?("<span class='reg'>· "+d.reg+"</span>"):"";
    c.innerHTML="<span class='tp'>"+d.t+"</span><div class='zn'><i></i>"+z.name+regSpan+"</div><h4>"+d.n+"</h4><div class='ds'>"+d.desc+"</div><div class='st'><span>"+d.m+"′</span><span>"+"★".repeat(d.d)+"</span><span class='sp'>"+(d.s?"●".repeat(d.s):"不辣")+"</span></div>";
    c.addEventListener("click",()=>openDish(d.id));frag.appendChild(c);
  });
  grid.appendChild(frag);
  if(moreBtn){
    if(arr.length>shown){
      moreBtn.hidden=false;
      moreBtn.textContent="展开更多菜品（已展 "+shown+" / "+arr.length+" 道）";
    }else{
      moreBtn.hidden=true;
    }
  }
}

/* ============ particles ============ */
const fx=document.getElementById("fx"),ctx=fx.getContext("2d");
let W=0,H=0,DPR=1,mist=[],blooms=[],sparks=[],running=true;
function sizeFx(){DPR=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;fx.width=W*DPR;fx.height=H*DPR;fx.style.width=W+"px";fx.style.height=H+"px";ctx.setTransform(DPR,0,0,DPR,0,0)}
function initMist(){mist=[];for(let i=0;i<12;i++)mist.push({x:Math.random()*W,y:H*0.55+Math.random()*H*0.45,r:60+Math.random()*120,vx:(Math.random()-.5)*.18,vy:-.05-Math.random()*.08,a:.02+Math.random()*.02})}
function mapToScreen(cx,cy){
  const svg=mapbox.querySelector("svg.china");if(!svg)return{x:W/2,y:H/2};
  const r=svg.getBoundingClientRect();const vb=svg.viewBox.baseVal;
  return{x:r.left+(cx/vb.width)*r.width,y:r.top+(cy/vb.height)*r.height};
}
function spawnBloom(cx,cy,color){
  const p=mapToScreen(cx,cy);
  for(let i=0;i<22;i++){const ang=Math.random()*Math.PI*2,sp=.4+Math.random()*1.6;blooms.push({x:p.x,y:p.y,vx:Math.cos(ang)*sp,vy:Math.sin(ang)*sp-.3,r:2+Math.random()*5,life:1,color})}
  blooms.push({x:p.x,y:p.y,vx:0,vy:0,r:6,life:1,ring:true,color});
}
function spawnSparks(){
  const r=document.getElementById("ticket").getBoundingClientRect();
  for(let i=0;i<30;i++)sparks.push({x:r.left+r.width/2+(Math.random()-.5)*80,y:r.top+40,vx:(Math.random()-.5)*1.2,vy:-1-Math.random()*2.4,r:1.5+Math.random()*3,life:1,color:Math.random()>.5?"#b03a2e":"#d9a441"});
}
function tickFx(){
  if(!running){requestAnimationFrame(tickFx);return}
  ctx.clearRect(0,0,W,H);
  mist.forEach(m=>{
    m.x+=m.vx;m.y+=m.vy;
    if(m.y<-m.r)m.y=H+m.r;if(m.x<-m.r)m.x=W+m.r;if(m.x>W+m.r)m.x=-m.r;
    const g=ctx.createRadialGradient(m.x,m.y,0,m.x,m.y,m.r);
    g.addColorStop(0,"rgba(60,54,46,"+m.a+")");g.addColorStop(1,"rgba(60,54,46,0)");
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(m.x,m.y,m.r,0,7);ctx.fill();
  });
  for(let i=blooms.length-1;i>=0;i--){const b=blooms[i];b.life-=.016;
    if(b.life<=0){blooms.splice(i,1);continue}
    if(b.ring){b.r+=2.4;ctx.strokeStyle=b.color;ctx.globalAlpha=b.life*.5;ctx.lineWidth=2;ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,7);ctx.stroke();ctx.globalAlpha=1}
    else{b.x+=b.vx;b.y+=b.vy;b.vy+=.01;ctx.globalAlpha=b.life*.6;ctx.fillStyle=b.color;ctx.beginPath();ctx.arc(b.x,b.y,Math.max(.1,b.r*b.life),0,7);ctx.fill();ctx.globalAlpha=1}
  }
  for(let i=sparks.length-1;i>=0;i--){const s=sparks[i];s.life-=.02;if(s.life<=0){sparks.splice(i,1);continue}s.x+=s.vx;s.y+=s.vy;s.vy+=.03;ctx.globalAlpha=s.life;ctx.fillStyle=s.color;ctx.beginPath();ctx.arc(s.x,s.y,Math.max(.1,s.r*s.life),0,7);ctx.fill();ctx.globalAlpha=1}
  requestAnimationFrame(tickFx);
}
document.addEventListener("visibilitychange",()=>{running=!document.hidden});

/* ============ reveals & nav ============ */
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}}),{threshold:.01});
document.querySelectorAll(".rv").forEach(el=>io.observe(el));

/* ============ wire up ============ */
function syncSoundUI(){
  [document.getElementById("snd"),document.getElementById("gateSnd")].forEach(btn=>{
    if(!btn)return;
    btn.classList.toggle("off",!sndOn);
    btn.querySelectorAll(".w1,.w2").forEach(p=>p.style.opacity=sndOn?1:.2);
  });
}
function syncCheckRow(id,on){
  const el=document.getElementById(id);if(!el)return;
  el.classList.toggle("on",on);
  el.setAttribute("aria-checked",String(!!on));
}
/* ============ custom ink-wash select ============ */
const customSelects=new Map();
function closeAllSelects(except){
  customSelects.forEach(({wrap,btn})=>{
    if(wrap===except)return;
    wrap.classList.remove("open","up");
    btn.setAttribute("aria-expanded","false");
  });
}
function syncCustomSelect(sel){
  const item=customSelects.get(sel);if(!item)return;
  const opt=sel.options[sel.selectedIndex]||sel.options[0];
  item.lbl.textContent=opt?opt.textContent:"";
  item.menu.querySelectorAll(".isel-opt").forEach(b=>b.classList.toggle("on",b.dataset.v===sel.value));
}
function enhanceSelect(sel){
  if(!sel||customSelects.has(sel))return;
  const wrap=document.createElement("div");wrap.className="isel";
  sel.parentNode.insertBefore(wrap,sel);
  wrap.appendChild(sel);
  const btn=document.createElement("button");btn.type="button";btn.className="isel-btn";
  btn.setAttribute("aria-haspopup","listbox");btn.setAttribute("aria-expanded","false");
  btn.innerHTML="<span class='isel-lbl'></span><svg class='isel-arr' viewBox='0 0 12 8' fill='none' stroke='currentColor' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M1.5 1.5L6 6l4.5-4.5'/></svg>";
  const menu=document.createElement("div");menu.className="isel-menu";menu.setAttribute("role","listbox");
  const buildOpts=()=>{
    menu.innerHTML="";
    [...sel.options].forEach(o=>{
      const b=document.createElement("button");b.type="button";b.className="isel-opt";b.setAttribute("role","option");
      b.dataset.v=o.value;b.textContent=o.textContent;
      b.addEventListener("click",()=>{
        sel.value=o.value;
        syncCustomSelect(sel);
        closeAllSelects();
        sel.dispatchEvent(new Event("change",{bubbles:true}));
      });
      menu.appendChild(b);
    });
    syncCustomSelect(sel);
  };
  btn.addEventListener("click",e=>{
    e.stopPropagation();
    const wasOpen=wrap.classList.contains("open");
    closeAllSelects();
    if(!wasOpen){
      const r=btn.getBoundingClientRect();
      wrap.classList.toggle("up",innerHeight-r.bottom<220&&r.top>220);
      wrap.classList.add("open");
      btn.setAttribute("aria-expanded","true");
    }
  });
  wrap.appendChild(btn);wrap.appendChild(menu);
  customSelects.set(sel,{wrap,btn,lbl:btn.querySelector(".isel-lbl"),menu});
  buildOpts();
  sel.addEventListener("change",()=>syncCustomSelect(sel));
}
document.addEventListener("click",()=>closeAllSelects());

function init(){
  loadPrefs();
  buildMap();buildLegend();paintMap();renderReadout();
  // zone select
  const zs=document.getElementById("zoneSel");
  zs.innerHTML="<option value=''>全国 · 随机</option>"+ZKEYS.map(k=>"<option value='"+k+"'>"+ZONES[k].name+" · "+ZONES[k].flavor+"</option>").join("");
  zs.addEventListener("change",()=>{state.zone=zs.value||null;syncZoneUI();update();paintMap();renderReadout();if(state.zone){sInk();const a=PROVINCES.find(x=>x.z===state.zone);if(a)spawnBloom(a.c[0],a.c[1],ZONES[state.zone].color)}});
  // people
  document.getElementById("pMinus").addEventListener("click",()=>{if(state.people>1){state.people--;savePrefs();refresh()}});
  document.getElementById("pPlus").addEventListener("click",()=>{if(state.people<8){state.people++;savePrefs();refresh()}});
  // spicy
  const sp=document.getElementById("spicy");sp.value=state.spicy;document.getElementById("spicyLbl").textContent=SP[state.spicy];fillRange(sp);
  sp.addEventListener("input",()=>{state.spicy=+sp.value;document.getElementById("spicyLbl").textContent=SP[state.spicy];fillRange(sp);update()});
  sp.addEventListener("change",()=>{savePrefs()});
  // time
  const tm=document.getElementById("time");tm.value=state.time;document.getElementById("timeLbl").textContent=state.time+" 分钟";fillRange(tm);
  tm.addEventListener("input",()=>{state.time=+tm.value;document.getElementById("timeLbl").textContent=tm.value+" 分钟";fillRange(tm);update()});
  tm.addEventListener("change",()=>{savePrefs()});
  // diff
  const df=document.getElementById("diff");df.value=String(state.diff);
  df.addEventListener("change",e=>{state.diff=+e.target.value;savePrefs();update()});
  // diet
  document.querySelectorAll("#diet button").forEach(b=>{
    b.classList.toggle("on",b.dataset.v===state.diet);
    b.addEventListener("click",()=>{state.diet=b.dataset.v;document.querySelectorAll("#diet button").forEach(x=>x.classList.toggle("on",x===b));savePrefs();update()});
  });
  // mode chips (clickable switch)
  document.getElementById("navMode").addEventListener("click",toggleMode);
  document.getElementById("modeChip").addEventListener("click",toggleMode);
  // page navigation (one function per page)
  document.querySelectorAll(".nav-links a").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();go(a.dataset.view)}));
  // dice / reset
  document.getElementById("dice").addEventListener("click",()=>{
    if(state.mode==="prep"){reseed(Math.floor(Math.random()*1e9));buildMenu();renderMenu();sStamp();sChime()}
    else{const n=8+Math.floor(Math.random()*5);const pool=[...COMMON];const pick=[];for(let i=0;i<n&&pool.length;i++)pick.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);setPantry(pick);sStamp()}
  });
  document.getElementById("reset").addEventListener("click",()=>{
    const keepMode=state.mode;
    Object.assign(state,{zone:null,people:2,spicy:2,time:60,diff:3,diet:"balanced",mode:keepMode,seed:7,baseOn:true,fullOnly:false,pantrySort:"cov",pantryQ:"",pantryAll:false});
    state.cook.clear();
    if(keepMode==="pantry")state.pantry.clear();
    sp.value=2;tm.value=60;df.value="3";
    document.getElementById("spicyLbl").textContent="中辣";document.getElementById("timeLbl").textContent="60 分钟";
    fillRange(sp);fillRange(tm);
    document.querySelectorAll("#diet button").forEach(x=>x.classList.toggle("on",x.dataset.v==="balanced"));
    syncCheckRow("baseRow",true);syncCheckRow("fullRow",false);
    document.getElementById("pantrySort").value="cov";document.getElementById("pantrySearch").value="";
    customSelects.forEach((_,s)=>syncCustomSelect(s));
    syncPantryChips();filterPantryChips("");
    savePrefs();
    setMode(keepMode,true);syncZoneUI();refresh();paintMap();renderReadout();
    showToast("灶台条件已重置");
  });
  // pantry controls
  buildPantryGroups();
  syncCheckRow("baseRow",state.baseOn);syncCheckRow("fullRow",state.fullOnly);
  const toggleBase=()=>{state.baseOn=!state.baseOn;syncCheckRow("baseRow",state.baseOn);syncPantryChips();savePrefs();renderPantry()};
  const toggleFull=()=>{state.fullOnly=!state.fullOnly;state.pantryAll=false;syncCheckRow("fullRow",state.fullOnly);renderPantry()};
  const bindCheck=(id,fn)=>{const el=document.getElementById(id);el.addEventListener("click",fn);el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();fn()}})};
  bindCheck("baseRow",toggleBase);
  bindCheck("fullRow",toggleFull);
  document.getElementById("pantrySort").addEventListener("change",e=>{state.pantrySort=e.target.value;renderPantry()});
  document.getElementById("pantrySearch").addEventListener("input",e=>{state.pantryQ=e.target.value.trim();filterPantryChips(state.pantryQ)});
  document.getElementById("rlistMore").addEventListener("click",()=>{state.pantryAll=!state.pantryAll;renderPantry()});
  document.getElementById("fridgeRand").addEventListener("click",()=>{const n=8+Math.floor(Math.random()*5);const pool=[...COMMON];const pick=[];for(let i=0;i<n&&pool.length;i++)pick.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);setPantry(pick);sStamp()});
  document.getElementById("fridgeQuick").addEventListener("click",()=>setPantry(QUICK));
  document.getElementById("fridgeFull").addEventListener("click",()=>setPantry(FULL));
  document.getElementById("fridgeClear").addEventListener("click",()=>setPantry([]));
  // fire
  document.getElementById("fire").addEventListener("click",openTicket);
  // sound (synced across nav and gate)
  const toggleSound=()=>{sndOn=!sndOn;syncSoundUI();savePrefs();if(sndOn)sChime()};
  document.getElementById("snd").addEventListener("click",toggleSound);
  document.getElementById("gateSnd").addEventListener("click",toggleSound);
  syncSoundUI();
  // library
  buildLibZones();renderLib();
  document.getElementById("libSearch").addEventListener("input",e=>{libQ=e.target.value.trim();libLimit=48;renderLib()});
  document.getElementById("libType").addEventListener("change",e=>{libType=e.target.value;libLimit=48;renderLib()});
  document.getElementById("libSort").addEventListener("change",e=>{libSort=e.target.value;libLimit=48;renderLib()});
  const libMore=document.getElementById("libMore");
  if(libMore)libMore.addEventListener("click",()=>{libLimit+=60;renderLib()});
  // esc (close topmost layer first)
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"){
      if(document.querySelector(".isel.open"))closeAllSelects();
      else if(drawer.classList.contains("show"))closeDrawer();
      else if(ticketWrap.classList.contains("show"))closeTicket();
    }
  });
  // enhance all select controls into custom ink-wash dropdowns
  document.querySelectorAll("select").forEach(enhanceSelect);
  // fx
  sizeFx();initMist();requestAnimationFrame(tickFx);
  addEventListener("resize",()=>{sizeFx();initMist();sizeMapFlow()});
  // ink gate flow + page jumps
  document.getElementById("bubPrep").addEventListener("click",e=>{inkBloom(e.currentTarget,()=>{setMode("prep");closeGate();showView("map")})});
  document.getElementById("bubPantry").addEventListener("click",e=>{inkBloom(e.currentTarget,()=>{setMode("pantry");closeGate();showView("pick")})});
  document.getElementById("mapNext").addEventListener("click",()=>go("menu"));
  document.getElementById("mapBack").addEventListener("click",()=>{if(state.mode==="pantry")go("pick");else veilFade(()=>openGate())});
  document.getElementById("pickNext").addEventListener("click",()=>go("map"));
  document.getElementById("pickSkip").addEventListener("click",()=>go("map"));
  document.getElementById("pickBack").addEventListener("click",()=>veilFade(()=>openGate()));
  document.getElementById("menuBack").addEventListener("click",()=>go("map"));
  document.getElementById("rePick").addEventListener("click",()=>go("pick"));
  document.getElementById("brand").addEventListener("click",e=>{e.preventDefault();if(!gateOpen)veilFade(()=>openGate())});
  showView("map");
  openGate();
  // appeal catalog binding, badge & cross-tab sync
  if(window.ZaoAppeal&&ZaoAppeal.bindCatalog)ZaoAppeal.bindCatalog(D,ZONES);
  syncAdminBadge();
  window.addEventListener("storage",handleAppealSync);
  window.addEventListener("focus",()=>syncAdminBadge());
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)syncAdminBadge()});
  // first paint
  syncZoneUI();refresh();
}
init();
