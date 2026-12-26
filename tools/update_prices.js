// Daily price refresh: reads TCGdex (card prices) + tcgcsv (sealed prices) and writes JSON documents to ./out
const fs=require('fs'),{execFile}=require('child_process');
const EUR=1.08,B='https://api.tcgdex.net/v2',OUT='out';
const ORDER=['holofoil','normal','reverse-holofoil','1st-edition-holofoil','1st-edition','unlimited-holofoil','unlimited'];
const num=x=>typeof x==='number'&&x>0?x:null,r2=x=>Math.round(x*100)/100;
const j=async u=>{for(let i=0;i<5;i++){try{const r=await fetch(u);if(r.ok)return r.json();if(r.status==404)return null}catch{}await new Promise(r=>setTimeout(r,400*(i+1)))}return null};
const pool=async(n,items,fn)=>{let i=0;await Promise.all(Array.from({length:n},async()=>{for(;;){const k=i++;if(k>=items.length)return;await fn(items[k],k)}}))};
const curl=u=>new Promise(res=>execFile('curl',['-s','--compressed','-m','60',u],{maxBuffer:1<<28},(e,o)=>{try{res(e?null:JSON.parse(o))}catch{res(null)}}));
function row(d){
  const tp=(d.pricing&&d.pricing.tcgplayer)||{},cm=(d.pricing&&d.pricing.cardmarket)||{},v=d.variants||{};
  const key=[...ORDER,...Object.keys(tp)].find(k=>tp[k]&&typeof tp[k]==='object'&&num(tp[k].marketPrice));
  let price=null,low=null,src=0;const holoOnly=!!v.holo&&!v.normal;
  if(key){price=tp[key].marketPrice;low=num(tp[key].lowPrice);src=1}
  const suf=holoOnly&&num(cm['trend-holo'])?'-holo':'',T=num(cm['trend'+suf]);
  if(price==null&&T){price=T*EUR;low=(num(cm['low'+suf])||0)*EUR||null;src=2}
  if(price==null)return null;
  const pc=['avg1','avg7','avg30'].map(k=>{const a=num(cm[k+suf]);return T&&a?Math.round((T-a)/a*1000)/10:null});
  return [r2(price),low?r2(low):null,pc[0],pc[1],pc[2],src];
}
const TYPES=[/booster box case|case/i,/pokemon center elite trainer|elite trainer box/i,/booster box|display/i,/booster bundle|bundle/i,/booster pack|\bpack\b|sleeved/i,/build.{0,5}battle/i,/\btin\b/i,/blister/i,/deck|starter|league battle|battle academy/i,/collection|box|binder|poster|figure|set/i];
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});const sets={};let cards=0,priced=0;
  for(const lang of ['en','ja','zh-tw','id','th','ko','zh-cn']){
    const list=await j(`${B}/${lang}/sets`)||[];
    await pool(6,list,async s=>{
      const d=await j(`${B}/${lang}/sets/${encodeURIComponent(s.id)}`);if(!d||!d.cards)return;const m={};
      await pool(12,d.cards,async c=>{const x=await j(`${B}/${lang}/cards/${encodeURIComponent(c.id)}`);cards++;if(!x)return;const r=row(x);if(r){m[c.localId]=r;priced++}});
      if(Object.keys(m).length)sets[lang+'|'+s.id]=m});
    console.log('done',lang,'cards',cards,'priced',priced);
  }
  // split into documents of at most ~200 KB (one document may hold 256 KiB)
  const keys=Object.keys(sets).sort();let cur={},size=0,n=0;
  const flush=()=>{if(Object.keys(cur).length){fs.writeFileSync(`${OUT}/p${n}.json`,JSON.stringify({s:cur}));n++;cur={};size=0}};
  for(const k of keys){const t=JSON.stringify(sets[k]).length+k.length+6;if(size+t>200000)flush();cur[k]=sets[k];size+=t}flush();
  // sealed products
  const sealed={};
  for(const cat of [3,85]){
    const g=await curl(`https://tcgcsv.com/tcgplayer/${cat}/groups`);if(!g)continue;
    await pool(8,g.results,async gr=>{
      const [p,pr]=await Promise.all([curl(`https://tcgcsv.com/tcgplayer/${cat}/${gr.groupId}/products`),curl(`https://tcgcsv.com/tcgplayer/${cat}/${gr.groupId}/prices`)]);
      if(!p)return;const by={};((pr&&pr.results)||[]).forEach(x=>{(by[x.productId]||(by[x.productId]=[])).push(x)});
      for(const s of p.results||[]){if((s.extendedData||[]).some(e=>e.name==='Number')||/code card/i.test(s.name)||!TYPES.some(re=>re.test(s.name)))continue;
        const pp=(by[s.productId]||[]).find(x=>x.subTypeName==='Normal')||(by[s.productId]||[])[0];if(!pp)continue;
        const a=[pp.marketPrice,pp.lowPrice,pp.midPrice,pp.highPrice].map(v=>v==null?null:r2(v));if(a.some(v=>v!=null))sealed[s.productId]=a}});
    console.log('sealed after cat',cat,Object.keys(sealed).length);
  }
  fs.writeFileSync(`${OUT}/sealed.json`,JSON.stringify({s:sealed}));
  const asOf=new Date().toLocaleDateString('sv',{timeZone:'Europe/Warsaw'});
  fs.writeFileSync(`${OUT}/meta.json`,JSON.stringify({asOf,cards:priced,sealed:Object.keys(sealed).length,updated:Date.now()}));
  console.log('DONE docs',n,'priced cards',priced,'sealed',Object.keys(sealed).length,'asOf',asOf);
})();
