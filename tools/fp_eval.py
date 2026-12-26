import json,os,random,io,numpy as np
from PIL import Image,ImageFilter
random.seed(7); np.random.seed(7)
GW,GH=12,17
raw=np.fromfile('/home/user/w2/fp.bin',dtype=np.uint8)
n=int(np.frombuffer(raw[:4].tobytes(),np.int32)[0]); hdr=np.frombuffer(raw[4:4+4*n].tobytes(),np.float32)
sc=hdr[3]; mu=hdr[4:4+GW*GH*3]; D=int(hdr[2]); W=hdr[4+GW*GH*3:].reshape(D,-1)
Zq=raw[4+4*n:].view(np.int8).reshape(-1,D).astype(np.float32)/sc
ok=np.load('fp_ok.npy'); idx=np.where(ok)[0]
Zn=Zq/(np.linalg.norm(Zq,axis=1,keepdims=True)+1e-9)
files=None
def autocrop(im):
    s0=300/max(im.size); sm=im.convert('L').resize((max(8,int(im.width*s0)),max(8,int(im.height*s0))),Image.BILINEAR)
    g=np.asarray(sm,dtype=np.float32); H,Wd=g.shape
    s=np.abs(g[1:-1,2:]-g[1:-1,:-2])+np.abs(g[2:,1:-1]-g[:-2,1:-1])
    thr=max(25,s.mean()*1.5); mk=s>thr
    cs=mk.sum(0);rs=mk.sum(1)
    xs=np.where(cs>0.25*cs.max())[0]; ys=np.where(rs>0.25*rs.max())[0]
    if len(xs)<2 or len(ys)<2: return None
    x0,x1,y0,y1=xs[0]+1,xs[-1]+2,ys[0]+1,ys[-1]+2
    w,h=x1-x0,y1-y0
    if w<0.2*Wd or h<0.2*H: return None
    cx,cy=(x0+x1)/2,(y0+y1)/2; ch=max(h,w/0.716); cw=ch*0.716
    return (max(0,cx-cw/2)/s0,max(0,cy-ch/2)/s0,min(Wd,cx+cw/2)/s0,min(H,cy+ch/2)/s0)
def feat(crop):
    a=np.asarray(crop.convert('RGB').resize((GW*4,GH*4),Image.BILINEAR).resize((GW,GH),Image.BILINEAR),dtype=np.float32).reshape(-1)/255.0
    a=a-a.mean(); a/=(a.std()+1e-6); return (a-mu)@W.T
def sim_photo(path):
    im=Image.open(path).convert('RGB'); cw=int(im.width*random.uniform(1.0,1.0))
    sc_=random.uniform(0.5,0.8); Hh=700; Ww=int(Hh*random.uniform(0.9,1.4))
    bg=Image.new('RGB',(Ww,Hh),tuple(random.randint(30,200) for _ in range(3)))
    nz=np.random.normal(0,6,(Hh,Ww,3)); bg=Image.fromarray(np.clip(np.asarray(bg)+nz,0,255).astype(np.uint8))
    ch=int(Hh*sc_); cwid=int(ch*im.width/im.height); card=im.resize((cwid,ch)).rotate(random.uniform(-4,4),expand=True,fillcolor=(0,0,0,0) if False else None)
    x=random.randint(10,max(11,Ww-card.width-10)); y=random.randint(10,max(11,Hh-card.height-10)); bg.paste(card,(x,y))
    a=np.asarray(bg,dtype=np.float32)
    grad=np.linspace(random.uniform(.8,1.0),random.uniform(1.0,1.2),Ww)[None,:,None]; a=a*grad
    a=(a-128)*random.uniform(.8,1.2)+128+random.uniform(-20,20)
    a=np.clip(a,0,255).astype(np.uint8); ph=Image.fromarray(a).filter(ImageFilter.GaussianBlur(random.uniform(.4,1.4)))
    b=io.BytesIO(); ph.save(b,'JPEG',quality=70); return Image.open(io.BytesIO(b.getvalue()))
m=json.load(open('manifest.json'));base=[c['f'] for c in m['cards'] if os.path.exists('raw/'+c['f'])]
test=random.sample([i for i in idx if i<len(base)],300)
t1=t12=t30=fail=0
for i in test:
    ph=sim_photo('raw/'+base[i]); box=autocrop(ph)
    if box is None: fail+=1; box=(ph.width*.05,ph.height*.05,ph.width*.95,ph.height*.95)
    z=feat(ph.crop(tuple(int(v) for v in box))); z=z/(np.linalg.norm(z)+1e-9)
    sims=Zn[idx]@z; order=idx[np.argsort(-sims)]
    r=list(order[:30]).index(i) if i in order[:30] else 99
    t1+= r==0; t12+= r<12; t30+= r<30
print('n',len(test),'autocrop fail',fail,'top1',t1/len(test),'top12',t12/len(test),'top30',t30/len(test))
