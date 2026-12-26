const fs=require('fs'),path=require('path');
const B='https://api.tcgdex.net/v2';
const safe=s=>String(s).replace(/[^A-Za-z0-9._-]/g,'_');
const j=async u=>{for(let i=0;i<5;i++){try{const r=await fetch(u);if(r.ok)return r.json();if(r.status==404)return null}catch{}await new Promise(r=>setTimeout(r,400*(i+1)))}return null};
const pool=async(n,items,fn)=>{let i=0;await Promise.all(Array.from({length:n},async()=>{for(;;){const k=i++;if(k>=items.length)return;await fn(items[k],k)}}))};
(async()=>{
  // 1) translated names onto English ids
  const names={};
  for(const lang of ['fr','de','es','it','pt']){
    const sets=await j(`${B}/${lang}/sets`)||[];const m={};
    await pool(10,sets,async s=>{const d=await j(`${B}/${lang}/sets/${encodeURIComponent(s.id)}`);(d?.cards||[]).forEach(c=>{m[c.id]=c.name})});
    names[lang]=m;console.log('names',lang,Object.keys(m).length);
  }
  fs.writeFileSync('names.json',JSON.stringify(names));
  // 2) separate catalogs for languages with their own card ids
  const sets2=[],cards2=[];
  for(const lang of ['zh-tw','id','th','ko','zh-cn']){
    const list=await j(`${B}/${lang}/sets`)||[];const res=new Array(list.length);
    await pool(10,list,async(s,i)=>{res[i]=await j(`${B}/${lang}/sets/${encodeURIComponent(s.id)}`)});
    list.forEach((s,i)=>{const d=res[i];if(!d||!(d.cards||[]).length)return;const si=sets2.length;
      sets2.push({lang,id:s.id,name:d.name,official:d.cardCount?.official??null,total:d.cardCount?.total??d.cards.length});
      d.cards.forEach(c=>cards2.push({s:si,l:c.localId,n:c.name,id:c.id,u:c.image?c.image+'/low.webp':null,f:c.image?`${lang}/${safe(s.id)}/${safe(c.localId)}.webp`:null}))});
    console.log('listed',lang,sets2.length,cards2.length);
  }
  // details (rarity + pricing) and images
  const det={};
  await pool(14,cards2,async c=>{const lang=sets2[c.s].lang;const d=await j(`${B}/${lang}/cards/${encodeURIComponent(c.id)}`);if(d){const p=d.pricing||{};det[lang+':'+c.id]={r:d.rarity||null,v:d.variants||null,tp:p.tcgplayer||null,cm:p.cardmarket||null}}});
  let ok=0,fail=0;
  await pool(16,cards2.filter(c=>c.u),async c=>{const f=path.join('raw2',c.f);if(fs.existsSync(f)){ok++;return}fs.mkdirSync(path.dirname(f),{recursive:true});
    for(let t=0;t<4;t++){try{const r=await fetch(c.u);if(!r.ok)throw 0;fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()));ok++;return}catch{await new Promise(r=>setTimeout(r,300*(t+1)))}}fail++});
  fs.writeFileSync('manifest2.json',JSON.stringify({sets:sets2,cards:cards2,det}));
  console.log('DONE cards',cards2.length,'details',Object.keys(det).length,'images',ok,'fail',fail);
})();
