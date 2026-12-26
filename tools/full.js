const fs=require('fs'),path=require('path');
const B='https://api.tcgdex.net/v2',RAW=path.join(__dirname,'raw');
const safe=s=>String(s).replace(/[^A-Za-z0-9._-]/g,'_');
const j=async u=>{for(let i=0;i<5;i++){try{const r=await fetch(u);if(r.ok)return r.json();if(r.status==404)return null}catch{}await new Promise(r=>setTimeout(r,400*(i+1)))}return null};
(async()=>{
  const sets=[],cards=[];
  for(const lang of ['en','ja']){
    const list=await j(`${B}/${lang}/sets`);const res=new Array(list.length);let n=0;
    await Promise.all(Array.from({length:10},async()=>{for(;;){const i=n++;if(i>=list.length)return;res[i]=await j(`${B}/${lang}/sets/${encodeURIComponent(list[i].id)}`)}}));
    list.forEach((s,i)=>{const d=res[i];if(!d)return;const cs=(d.cards||[]).filter(c=>c.image);if(!cs.length)return;
      const si=sets.length;sets.push({lang,id:s.id,name:d.name,official:d.cardCount?.official??null,total:d.cardCount?.total??d.cards.length});
      cs.forEach(c=>cards.push({s:si,l:c.localId,n:c.name,u:c.image+'/low.webp',f:`${lang}/${safe(s.id)}/${safe(c.localId)}.webp`,id:c.id}))});
    console.log('listed',lang,sets.length,cards.length);
  }
  fs.writeFileSync('manifest.json',JSON.stringify({sets,cards}));
  let done=0,fail=0;const q=[...cards];
  await Promise.all(Array.from({length:16},async()=>{for(let c;(c=q.shift());){const f=path.join(RAW,c.f);if(fs.existsSync(f)){done++;continue}fs.mkdirSync(path.dirname(f),{recursive:true});
    let ok=false;for(let t=0;t<4&&!ok;t++){try{const r=await fetch(c.u);if(!r.ok)throw 0;fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()));ok=true}catch{await new Promise(r=>setTimeout(r,300*(t+1)))}}
    ok?done++:fail++;if((done+fail)%1000===0)console.log('progress',done,fail)}}));
  console.log('DONE',done,'failed',fail);
})();
