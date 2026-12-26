import json,os,datetime
from multiprocessing import Pool
from PIL import Image
EUR=1.08; per=80
LBL={'holofoil':'Holofoil','normal':'Normal','reverse-holofoil':'Reverse Holofoil','1st-edition-holofoil':'1st Edition Holo','1st-edition':'1st Edition','unlimited-holofoil':'Unlimited Holo','unlimited':'Unlimited'}
ORDER=['holofoil','normal','reverse-holofoil','1st-edition-holofoil','1st-edition','unlimited-holofoil','unlimited']
def num(x): return x if isinstance(x,(int,float)) and x>0 else None
old=json.load(open('/home/user/w2/catalog.json'))
rar=old['rar'];var=old['var']
def idx(lst,x):
    if x is None: return 0
    if x not in lst: lst.append(x)
    return lst.index(x)+1
m=json.load(open('manifest.json')); names=json.load(open('names.json'))
base=[c for c in m['cards'] if os.path.exists('raw/'+c['f'])]
assert len(base)==len(old['cards']),(len(base),len(old['cards']))
TR=['fr','de','es','it','pt']
tcount=0
for row,c in zip(old['cards'],base):
    en=row[2]; parts=[]
    for l in TR:
        t=names[l].get(c['id'],'')
        parts.append('' if (not t or t==en) else t)
    s='|'.join(parts) if any(parts) else ''
    if s: tcount+=1
    if len(row)<14: row.append(s)
    else: row[13]=s
print('translated rows',tcount)
# --- new-language entries
m2=json.load(open('manifest2.json')); det=m2['det']
off=len(old['sets']); sets=old['sets']+m2['sets']
cards2=m2['cards']; imgs=[c for c in cards2 if c['f'] and os.path.exists('raw2/'+c['f'])]
COLS,ROWS,W,H=10,8,180,252
chunks=[imgs[i:i+per] for i in range(0,len(imgs),per)]
first_sheet=max(int(r[4].split(':')[0]) for r in old['cards'] if r[4])+1
def build(a):
    n,ch=a
    sheet=Image.new('RGB',(COLS*W,ROWS*H),(22,27,36))
    for j,c in enumerate(ch):
        try:
            im=Image.open('raw2/'+c['f']).convert('RGB').resize((W,H),Image.LANCZOS); sheet.paste(im,((j%COLS)*W,(j//COLS)*H))
        except Exception: pass
    sheet.save(f'/home/user/w2/s/{first_sheet+n}.webp','WEBP',quality=62,method=4); return n
with Pool(8) as p: p.map(build,list(enumerate(chunks)))
pos={c['id']+'|'+str(c['s']):i for i,c in enumerate(imgs)}
new=[];priced=0
for c in cards2:
    st=m2['sets'][c['s']]; lang=st['lang']
    d=det.get(lang+':'+c['id'],{}); tp=d.get('tp') or {}; cm=d.get('cm') or {}; v=d.get('v') or {}
    key=next((k for k in ORDER+list(tp.keys()) if isinstance(tp.get(k),dict) and num(tp[k].get('marketPrice'))),None)
    price=low=None;src=0
    holo_only=bool(v.get('holo')) and not v.get('normal')
    if key: price=tp[key]['marketPrice'];low=num(tp[key].get('lowPrice'));src=1
    suf='-holo' if holo_only and num(cm.get('trend-holo')) else ''
    T=num(cm.get('trend'+suf))
    if price is None and T: price=T*EUR;low=(num(cm.get('low'+suf)) or 0)*EUR or None;src=2
    pc=[None,None,None]
    if T:
        for j,k in enumerate(['avg1','avg7','avg30']):
            a=num(cm.get(k+suf))
            if a: pc[j]=round((T-a)/a*100,1)
    label=LBL.get(key) if key else ('Holofoil' if holo_only else ('Reverse Holofoil' if v.get('reverse') and not v.get('normal') else ('Normal' if v.get('normal') else None)))
    if price is not None: priced+=1
    pic=''
    k2=c['id']+'|'+str(c['s'])
    if k2 in pos: i=pos[k2]; pic=f'{first_sheet+i//per}:{i%per}'
    new.append([off+c['s'],c['l'],c['n'],'',pic,idx(rar,d.get('r')),idx(var,label),round(price,2) if price is not None else None,round(low,2) if low else None,pc[0],pc[1],pc[2],src,''])
cat={'asOf':datetime.date.today().isoformat(),'eurUsd':EUR,'rar':rar,'var':var,'sets':sets,'cards':old['cards']+new}
json.dump(cat,open('/home/user/w2/catalog.json','w'),ensure_ascii=False,separators=(',',':'))
print('new sheets',len(chunks),'from',first_sheet,'new cards',len(new),'with pic',len(imgs),'priced',priced,'total',len(cat['cards']))
