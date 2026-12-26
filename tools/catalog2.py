import json,os,datetime
EUR=1.08
m=json.load(open('manifest.json')); jaen=json.load(open('jaen.json')); det=json.load(open('details.json'))
cards=[c for c in m['cards'] if os.path.exists('raw/'+c['f'])]
per=80
LBL={'holofoil':'Holofoil','normal':'Normal','reverse-holofoil':'Reverse Holofoil','1st-edition-holofoil':'1st Edition Holo','1st-edition':'1st Edition','unlimited-holofoil':'Unlimited Holo','unlimited':'Unlimited'}
ORDER=['holofoil','normal','reverse-holofoil','1st-edition-holofoil','1st-edition','unlimited-holofoil','unlimited']
rar=[];var=[]
def idx(lst,x):
    if x is None: return 0
    if x not in lst: lst.append(x)
    return lst.index(x)+1
def num(x): return x if isinstance(x,(int,float)) and x>0 else None
out=[];priced=0
for i,c in enumerate(cards):
    st=m['sets'][c['s']]; lang=st['lang']
    en=jaen.get(c['id']) if lang=='ja' else None
    d=det.get(lang+':'+c['id'],{})
    tp=d.get('tp') or {}; cm=d.get('cm') or {}; v=d.get('v') or {}
    key=next((k for k in ORDER+list(tp.keys()) if isinstance(tp.get(k),dict) and num(tp[k].get('marketPrice'))),None)
    price=low=None;src=0
    holo_only=bool(v.get('holo')) and not v.get('normal')
    if key:
        price=tp[key]['marketPrice'];low=num(tp[key].get('lowPrice'));src=1
    suf='-holo' if holo_only and num(cm.get('trend-holo')) else ''
    T=num(cm.get('trend'+suf))
    if price is None and T:
        price=T*EUR;low=(num(cm.get('low'+suf)) or 0)*EUR or None;src=2
    pc=[None,None,None]
    if T:
        for j,k in enumerate(['avg1','avg7','avg30']):
            a=num(cm.get(k+suf))
            if a: pc[j]=round((T-a)/a*100,1)
    label=LBL.get(key) if key else ('Holofoil' if holo_only else ('Reverse Holofoil' if v.get('reverse') and not v.get('normal') else ('Normal' if v.get('normal') else None)))
    if price is not None: priced+=1
    out.append([c['s'],c['l'],c['n'],en or '',f'{i//per}:{i%per}',idx(rar,d.get('r')),idx(var,label),
        round(price,2) if price is not None else None, round(low,2) if low else None, pc[0],pc[1],pc[2],src])
json.dump({'asOf':datetime.date.today().isoformat(),'eurUsd':EUR,'rar':rar,'var':var,'sets':m['sets'],'cards':out},open('/home/user/w2/catalog.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(out),'cards;',priced,'with price;',len(rar),'rarities',var)
