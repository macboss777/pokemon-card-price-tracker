const fs=require('fs');const B='https://api.tcgdex.net/v2';
const j=async u=>{for(let i=0;i<5;i++){try{const r=await fetch(u);if(r.ok)return r.json();if(r.status==404)return null}catch{}await new Promise(r=>setTimeout(r,400*(i+1)))}return null};
const all=async(lang,n)=>{let out=[];for(let p=1;p<20;p++){const r=await j(`${B}/${lang}/cards?dexId=eq:${n}&pagination:page=${p}&pagination:itemsPerPage=500`);if(!r||!r.length)break;out=out.concat(r);if(r.length<500)break}return out};
(async()=>{
  const jaName={};let n=1,got=0;
  await Promise.all(Array.from({length:12},async()=>{for(;;){const d=n++;if(d>1030)return;
    const en=await all('en',d);if(!en.length)continue;
    // shortest English card name = the plain Pokémon name
    const name=en.map(c=>c.name).sort((a,b)=>a.length-b.length)[0];
    const ja=await all('ja',d);ja.forEach(c=>jaName[c.id]=name);got++}}));
  fs.writeFileSync('jaen.json',JSON.stringify(jaName));console.log('dex with names',got,'ja cards mapped',Object.keys(jaName).length);
})();
