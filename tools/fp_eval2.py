import json,os,random,io,numpy as np
from PIL import Image,ImageFilter
exec(open('fp_eval.py').read().split("m=json.load")[0])   # reuse loaders, autocrop, feat, sim_photo
random.seed(21); np.random.seed(21)
m=json.load(open('manifest.json'));base=[c['f'] for c in m['cards'] if os.path.exists('raw/'+c['f'])]
test=random.sample([i for i in idx if i<len(base)],300)
Zi=Zn[idx]
def cands(box,W_,H_):
    x0,y0,x1,y1=box; w,h=x1-x0,y1-y0; cx,cy=(x0+x1)/2,(y0+y1)/2; out=[]
    for s in (.92,1.0,1.08):
        for dx in (-.04,0,.04):
            for dy in (-.04,0,.04):
                cw,ch=w*s,h*s; ccx,ccy=cx+dx*w,cy+dy*h
                out.append((max(0,ccx-cw/2),max(0,ccy-ch/2),min(W_,ccx+cw/2),min(H_,ccy+ch/2)))
    return out
for mode in ('single','multi'):
    t1=t12=0
    for i in test:
        ph=sim_photo('raw/'+base[i]); box=autocrop(ph) or (ph.width*.05,ph.height*.05,ph.width*.95,ph.height*.95)
        cs=[box] if mode=='single' else cands(box,ph.width,ph.height)
        best=None
        for c in cs:
            z=feat(ph.crop(tuple(int(v) for v in c))); z=z/(np.linalg.norm(z)+1e-9); s=Zi@z
            best=s if best is None else np.maximum(best,s)
        order=idx[np.argsort(-best)[:12]]
        t1+=order[0]==i; t12+= i in order
    print(mode,'top1',round(t1/len(test),2),'top12',round(t12/len(test),2))
