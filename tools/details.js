const fs=require('fs');const B='https://api.tcgdex.net/v2';
const m=JSON.parse(fs.readFileSync('manifest.json'));
const cards=m.cards.filter(c=>fs.existsSync('raw/'+c.f));
const j=async u=>{for(let i=0;i<5;i++){try{const r=await fetch(u);if(r.ok)return r.json();if(r.status==404)return null}catch{}await new Promise(r=>setTimeout(r,400*(i+1)))}return undefined};
const out={};let n=0,done=0,fail=0;
(async()=>{
  await Promise.all(Array.from({length:14},async()=>{for(;;){const i=n++;if(i>=cards.length)return;const c=cards[i],lang=m.sets[c.s].lang;
    const d=await j(`${B}/${lang}/cards/${encodeURIComponent(c.id)}`);
    if(d===undefined||d===null){fail++;}else{const p=d.pricing||{};out[lang+':'+c.id]={r:d.rarity||null,v:d.variants||null,tp:p.tcgplayer||null,cm:p.cardmarket||null};}
    if(++done%2000===0){console.log('progress',done,fail);fs.writeFileSync('details.partial.json',JSON.stringify(out))}}}));
  fs.writeFileSync('details.json',JSON.stringify(out));console.log('DONE',done,'ok',Object.keys(out).length,'fail',fail);
})();
