import json,os
from multiprocessing import Pool
from PIL import Image
COLS,ROWS,W,H=10,8,160,224; per=80
m=json.load(open('manifest.json')); m2=json.load(open('manifest2.json'))
base=['raw/'+c['f'] for c in m['cards'] if os.path.exists('raw/'+c['f'])]
imgs=['raw2/'+c['f'] for c in m2['cards'] if c['f'] and os.path.exists('raw2/'+c['f'])]
chunks=[base[i:i+per] for i in range(0,len(base),per)]+[imgs[i:i+per] for i in range(0,len(imgs),per)]
print(len(base),len(imgs),len(chunks))
def build(a):
    n,ch=a
    sheet=Image.new('RGB',(COLS*W,ROWS*H),(22,27,36))
    for j,f in enumerate(ch):
        try:
            im=Image.open(f).convert('RGB').resize((W,H),Image.LANCZOS); sheet.paste(im,((j%COLS)*W,(j//COLS)*H))
        except Exception: pass
    sheet.save(f'/home/user/w2/s/{n}.webp','WEBP',quality=58,method=4); return n
with Pool(8) as p: p.map(build,list(enumerate(chunks)))
