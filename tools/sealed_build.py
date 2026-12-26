import json,os,datetime
from multiprocessing import Pool
from PIL import Image
COLS,ROWS,T=10,8,160
raw=json.load(open('sealed_raw.json'))
items=raw['items']
# only keep items that have some price info or an image (drop dead entries)
items=[x for x in items if x['t']!='Other' and (x['m'] is not None or x['l'] is not None or os.path.exists(f"sraw/{x['id']}.jpg"))]
per=COLS*ROWS
chunks=[items[i:i+per] for i in range(0,len(items),per)]
os.makedirs('/home/user/w2/p',exist_ok=True)
def build(a):
    n,ch=a
    sheet=Image.new('RGB',(COLS*T,ROWS*T),(30,36,48))
    for j,x in enumerate(ch):
        f=f"sraw/{x['id']}.jpg"
        if not os.path.exists(f): continue
        try:
            im=Image.open(f).convert('RGB'); im.thumbnail((T-8,T-8),Image.LANCZOS)
            sheet.paste(im,((j%COLS)*T+(T-im.width)//2,(j//COLS)*T+(T-im.height)//2))
        except Exception: pass
    sheet.save(f'/home/user/w2/p/{n}.webp','WEBP',quality=70,method=4); return n
with Pool(8) as p: p.map(build,list(enumerate(chunks)))
out=[]
for i,x in enumerate(items):
    has=os.path.exists(f"sraw/{x['id']}.jpg")
    out.append([x['g'],x['id'],x['n'],x['t'],x['m'],x['l'],x['mid'],x['h'],f'{i//per}:{i%per}' if has else ''])
json.dump({'asOf':datetime.date.today().isoformat(),'groups':raw['groups'],'items':out},open('/home/user/w2/sealed.json','w'),ensure_ascii=False,separators=(',',':'))
import collections
print(len(items),'items',len(chunks),'sheets');print(collections.Counter(x['t'] for x in items).most_common())
print('priced',sum(1 for x in items if x['m'] is not None))
