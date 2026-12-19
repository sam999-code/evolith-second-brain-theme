"""Regenerates src/brainmesh.js from the fsaverage5 pial surface bundled with nilearn.
pip install nilearn nibabel numpy  &&  python scripts/make_brainmesh.py"""
import os, glob, base64, numpy as np, nibabel as nib, nilearn
d = os.path.dirname(glob.glob(os.path.join(os.path.dirname(nilearn.__file__), 'datasets/data/fsaverage5/pial_left.gii.gz'))[0]) + '/'
data, allv = {}, []
for h in ('left', 'right'):
    g = nib.load(d + f'pial_{h}.gii.gz'); v = g.darrays[0].data.astype(np.float32); f = g.darrays[1].data.astype(np.uint16)
    s = nib.load(d + f'sulc_{h}.gii.gz').darrays[0].data.astype(np.float32)
    data[h] = (v, f, s); allv.append(v)
allv = np.vstack(allv); c = (allv.min(0) + allv.max(0)) / 2
js = []
for h, (v, f, s) in data.items():
    V = np.stack([v[:, 0] - c[0], v[:, 2] - c[2], v[:, 1] - c[1]], 1) / 75.0   # MNI -> three.js (Y up), scaled
    S = np.clip(s / np.abs(s).max(), -1, 1).astype(np.float32)
    b = lambda a: base64.b64encode(a.tobytes()).decode()
    js.append(f'"{h}":{{v:"{b(V.astype(np.float32))}",f:"{b(f)}",s:"{b(S)}"}}')
open(os.path.join(os.path.dirname(__file__), '..', 'src', 'brainmesh.js'), 'w').write('const BRAIN_MESH={' + ','.join(js) + '};\n')
print('wrote src/brainmesh.js')
