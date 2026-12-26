import json,os,numpy as np
from PIL import Image
GW,GH=12,17
m=json.load(open('manifest.json')); m2=json.load(open('manifest2.json'))
base=['raw/'+c['f'] for c in m['cards'] if os.path.exists('raw/'+c['f'])]
imgs=['raw2/'+c['f'] for c in m2['cards'] if c['f'] and os.path.exists('raw2/'+c['f'])]
cat=json.load(open('/home/user/w2/catalog.json'))
rows=len(cat['cards']); print('rows',rows,'base',len(base),'imgs',len(imgs))
# map catalog rows (base rows first, then new cards in manifest2 order) to files
files=base[:]
k2={c['id']+'|'+str(c['s']):'raw2/'+c['f'] for c in m2['cards'] if c['f'] and os.path.exists('raw2/'+c['f'])}
for c in m2['cards']:
    files.append(k2.get(c['id']+'|'+str(c['s'])))
assert len(files)==rows,(len(files),rows)
def vec(im):
    a=np.asarray(im.convert('RGB').resize((GW,GH),Image.BOX),dtype=np.float32).reshape(-1)/255.0
    a=a-a.mean(); a/= (a.std()+1e-6); return a
from multiprocessing import Pool
def f(p):
    if not p: return None
    try: return vec(Image.open(p))
    except Exception: return None
with Pool(8) as pool: V=pool.map(f,files,chunksize=200)
ok=np.array([v is not None for v in V]); X=np.stack([v if v is not None else np.zeros(GW*GH*3,np.float32) for v in V])
print('with vector',ok.sum())
mu=X[ok].mean(0)
U,S,Vt=np.linalg.svd(X[ok][::3]-mu,full_matrices=False)
D=48; W=Vt[:D].astype(np.float32)
Z=(X-mu)@W.T; Z[~ok]=0
sc=127/np.percentile(np.abs(Z[ok]),99.5); Zq=np.clip(np.round(Z*sc),-127,127).astype(np.int8)
np.save('fp_Z.npy',Z); np.save('fp_ok.npy',ok)
hdr=np.concatenate([[GW,GH,D,sc],mu,W.reshape(-1)]).astype(np.float32)
open('/home/user/w2/fp.bin','wb').write(np.int32(len(hdr)).tobytes()+hdr.tobytes()+Zq.tobytes())
print('fp.bin',os.path.getsize('/home/user/w2/fp.bin')//1024,'KB; explained var',round(float((S[:D]**2).sum()/(S**2).sum()),3))
