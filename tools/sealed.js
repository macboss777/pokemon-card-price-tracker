const fs=require('fs'),path=require('path');
const H={headers:{'User-Agent':'Mozilla/5.0'}};
const j=async u=>{for(let i=0;i<5;i++){try{const r=await fetch(u,H);if(r.ok)return r.json();if(r.status==404)return null}catch{}await new Promise(r=>setTimeout(r,500*(i+1)))}return null};
const TYPES=[[/booster box case|case/i,'Case'],[/pokemon center elite trainer|elite trainer box/i,'Elite Trainer Box'],[/booster box|display/i,'Booster Box'],[/booster bundle|bundle/i,'Booster Bundle'],[/booster pack|\bpack\b|sleeved/i,'Booster Pack'],[/build.{0,5}battle/i,'Build & Battle'],[/\btin\b/i,'Tin'],[/blister/i,'Blister'],[/deck|starter|league battle|battle academy/i,'Deck'],[/collection|box|binder|poster|figure|set/i,'Collection']];
const typeOf=n=>{for(const [re,t] of TYPES)if(re.test(n))return t;return 'Other'};
(async()=>{
  const groups=[],items=[];
  for(const [cat,lang] of [[3,'en'],[85,'ja']]){
    const g=(await j(`https://tcgcsv.com/tcgplayer/${cat}/groups`)).results;let n=0;
    await Promise.all(Array.from({length:8},async()=>{for(;;){const i=n++;if(i>=g.length)return;const gr=g[i];
      const [p,pr]=await Promise.all([j(`https://tcgcsv.com/tcgplayer/${cat}/${gr.groupId}/products`),j(`https://tcgcsv.com/tcgplayer/${cat}/${gr.groupId}/prices`)]);
      if(!p)continue;const prices={};((pr&&pr.results)||[]).forEach(x=>{(prices[x.productId]||(prices[x.productId]=[])).push(x)});
      const sealed=(p.results||[]).filter(x=>!(x.extendedData||[]).some(e=>e.name==='Number')&&!/code card/i.test(x.name));
      if(!sealed.length)continue;const gi=groups.length;groups.push({lang,id:gr.groupId,name:gr.name,abbr:gr.abbreviation||''});
      for(const s of sealed){const pp=(prices[s.productId]||[]).find(x=>x.subTypeName==='Normal')||(prices[s.productId]||[])[0]||{};
        items.push({g:gi,id:s.productId,n:s.name,t:typeOf(s.name),m:pp.marketPrice??null,l:pp.lowPrice??null,mid:pp.midPrice??null,h:pp.highPrice??null,u:s.imageUrl})}}}));
    console.log('cat',cat,'groups so far',groups.length,'items',items.length);
  }
  fs.writeFileSync('sealed_raw.json',JSON.stringify({groups,items}));
  fs.mkdirSync('sraw',{recursive:true});let done=0,fail=0;const q=items.filter(x=>x.u);
  await Promise.all(Array.from({length:16},async()=>{for(let it;(it=q.shift());){const f=`sraw/${it.id}.jpg`;if(fs.existsSync(f)){done++;continue}
    let ok=false;for(let t=0;t<3&&!ok;t++){try{const r=await fetch(it.u.replace('_200w','_200w'),H);if(!r.ok)throw 0;fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()));ok=true}catch{await new Promise(r=>setTimeout(r,300*(t+1)))}}
    ok?done++:fail++;if((done+fail)%1000===0)console.log('img',done,fail)}}));
  console.log('DONE items',items.length,'images',done,'fail',fail);
})();
