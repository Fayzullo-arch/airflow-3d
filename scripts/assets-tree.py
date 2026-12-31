# Poly Haven tree_small_02 (CC0) -> public/assets/tree/tree.bin + webp: barg va shoxlar siyraklashtirilgan uchburchaklar bilan, shakli saqlanadi
# python scripts/assets-tree.py <yuklangan papka> public/assets/tree
import sys, json, struct, numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
SRC, OUT = sys.argv[1:3]
g = json.load(open(SRC + '/tree/tree.gltf')); raw = open(SRC + '/tree/tree_small_02.bin', 'rb').read()

def acc(i):
    a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; n = {'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[a['type']]; t = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
    x = np.frombuffer(raw, t, a['count'] * n, v.get('byteOffset', 0) + a.get('byteOffset', 0)); return x.reshape(-1, n) if n > 1 else x

def simplify(P, F, keep, border=40.0):  # yarim qirra yig'ish (Garland, Heckbert kvadrikasi): uchlar o'z joyida qoladi, shuning uchun UV va normallar ham
    F = [tuple(f) for f in F]; Q = np.zeros((len(P), 4, 4)); edges = {}
    def plane(n, p, w): q = np.r_[n, -n @ p]; return w * np.outer(q, q)
    for f in F:
        a, b, c = P[list(f)]; n = np.cross(b - a, c - a); s = np.linalg.norm(n)
        if s < 1e-14: continue
        n /= s; K = plane(n, a, s)
        for v in f: Q[v] += K
        for i, j in ((0, 1), (1, 2), (2, 0)): edges.setdefault((min(f[i], f[j]), max(f[i], f[j])), []).append((n, f[i], f[j]))
    for (i, j), l in edges.items():
        if len(l) == 1:
            n, a, b = l[0]; d = P[b] - P[a]; m = np.cross(n, d); s = np.linalg.norm(m)
            if s > 1e-12: K = plane(m / s, P[a], border * (d @ d)); Q[i] += K; Q[j] += K
    ring = {}
    for k, f in enumerate(F):
        for v in f: ring.setdefault(v, set()).add(k)
    alive = [True] * len(F); count = len(F); import heapq; heap = []; stamp = np.zeros(len(P), int)
    def push(a, b):
        for u, v in ((a, b), (b, a)): h = np.r_[P[v], 1]; heapq.heappush(heap, (float(h @ (Q[u] + Q[v]) @ h), u, v, stamp[u], stamp[v]))
    for (i, j) in edges: push(i, j)
    while count > keep and heap:
        _, u, v, su, sv = heapq.heappop(heap)
        if stamp[u] != su or stamp[v] != sv or u not in ring or v not in ring: continue
        moved = [k for k in ring[u] if alive[k] and v not in F[k]]; bad = False
        for k in moved:
            a, b, c = P[list(F[k])]; n0 = np.cross(b - a, c - a); a, b, c = P[[v if x == u else x for x in F[k]]]; n1 = np.cross(b - a, c - a)
            if n0 @ n1 <= 0.2 * np.linalg.norm(n0) * np.linalg.norm(n1): bad = True; break
        if bad: continue
        for k in list(ring[u]):
            if not alive[k]: continue
            if v in F[k]: alive[k] = False; count -= 1
            else: F[k] = tuple(v if x == u else x for x in F[k]); ring[v].add(k)
        del ring[u]; Q[v] += Q[u]; stamp[v] += 1
        for w in {x for k in ring[v] if alive[k] for x in F[k]} - {v}: push(v, w)
    return np.array([f for k, f in enumerate(F) if alive[k]], np.int64)

def parts(P, I):
    _, w = np.unique(np.round(P * 1e5).astype(np.int64), axis=0, return_inverse=True); J = w.ravel()[I]; n = J.max() + 1
    return connected_components(coo_matrix((np.ones(2 * len(J)), (np.r_[J[:, 0], J[:, 1]], np.r_[J[:, 1], J[:, 2]])), shape=(n, n)), directed=False)[1][J[:, 0]]

def reduce(P, U, I, share, least):  # bir xil UV li bo'laklar (nusxalar) uchun soddalashtirish bir marta hisoblanadi
    lab = parts(P, I); order = np.argsort(lab, kind='stable'); I = I[order]; lab = lab[order]; cut = np.r_[0, np.where(np.diff(lab))[0] + 1, len(lab)]; cache = {}; out = []
    for a, b in zip(cut[:-1], cut[1:]):
        tri = I[a:b]; vs, loc = np.unique(tri, return_inverse=True); loc = loc.reshape(-1, 3); key = (len(vs), loc.tobytes(), np.round(U[vs] * 2000).astype(np.int32).tobytes())
        if key not in cache:
            p = P[vs]; _, first, inv = np.unique(np.round(p * 1e5).astype(np.int64), axis=0, return_index=True, return_inverse=True); weld = first[inv.ravel()][loc] if len(first) < len(vs) * 0.97 else loc
            weld = weld[(weld[:, 0] != weld[:, 1]) & (weld[:, 1] != weld[:, 2]) & (weld[:, 0] != weld[:, 2])]
            cache[key] = simplify(p.astype(np.float64), weld, max(least, int(share * (b - a))))
        out.append(vs[cache[key]])
    print(len(out), 'bolak', len(cache), 'shablon', len(I), '->', sum(map(len, out)), 'uchburchak'); return out

rng = np.random.default_rng(7); prims = g['meshes'][0]['primitives']; geo = []
for k, uv, share, least, tf in ((2, 'TEXCOORD_0', 0.3, 40, None), (0, 'TEXCOORD_1', 0.16, 6, ((3, 0.6), (0, 0.4))), (1, 'TEXCOORD_0', 0.12, 3, None)):
    a = prims[k]['attributes']; P, N, U, U0 = acc(a['POSITION']), acc(a['NORMAL']), acc(a[uv]), acc(a['TEXCOORD_0']); I = acc(prims[k]['indices']).reshape(-1, 3).astype(np.int64)
    geo.append([P, N, U * np.float32(tf[0]) + np.float32(tf[1]) if tf else U, reduce(P, U0, I, share, least)])
area = lambda P, F: float(np.linalg.norm(np.cross(P[F][:, 1] - P[F][:, 0], P[F][:, 2] - P[F][:, 0]), axis=1).sum() / 2)
wood = cKDTree(np.vstack([geo[0][0], geo[1][0][::3]])); head = {'parts': []}; blob = b''; low = np.min([x[0].min(0) for x in geo], 0); high = np.max([x[0].max(0) for x in geo], 0); size = float((high - low).max())
for name, (P, N, U, comps) in zip(('trunk', 'branch', 'leaf'), geo):
    if name == 'leaf': comps = [comps[i] for i in rng.permutation(len(comps))]
    ids, idx, w, ph, base, grown = [], [], [], [], 0, []
    if name == 'leaf': grow = np.sqrt(area(P, acc(prims[1]['indices']).reshape(-1, 3).astype(np.int64)) / area(P, np.concatenate(comps)))  # barg yuzasi asl modeldagidek saqlanadi
    for c in comps:
        vs, loc = np.unique(c, return_inverse=True); ids.append(vs); idx.append(loc.reshape(-1, 3) + base); base += len(vs)
        if name == 'leaf': d = wood.query(P[vs])[0]; root = P[vs[d.argmin()]]; grown.append(root + (P[vs] - root) * grow); w.append((d - d.min()) / 0.12); ph.append(np.full(len(vs), rng.random()))
        else: w.append(np.zeros(len(vs))); ph.append(np.zeros(len(vs)))
    ids = np.concatenate(ids); idx = np.concatenate(idx).astype(np.uint32); w = np.clip(np.concatenate(w), 0, 1); ph = np.concatenate(ph)
    P2 = np.concatenate(grown) if grown else P[ids]; pos = np.empty((len(ids), 4), np.int16); pos[:, :3] = np.round(np.clip((P2 - low) / size, 0, 1) * 32767); pos[:, 3] = np.round(w * 32767)
    nor = np.empty((len(ids), 4), np.int8); nor[:, :3] = np.round(N[ids] / np.maximum(np.linalg.norm(N[ids], axis=1), 1e-6)[:, None] * 127); nor[:, 3] = np.round(ph * 127)
    tex = U[ids].astype(np.float16) if name != 'leaf' else U[ids].astype(np.float16); chunk = pos.tobytes() + nor.tobytes() + tex.tobytes() + idx.tobytes()
    head['parts'].append({'name': name, 'verts': len(ids), 'tris': len(idx), 'offset': len(blob), 'areaM2': round(area(P2, idx.astype(np.int64)), 2)}); blob += chunk
head.update(low=[round(float(x), 4) for x in low], scale=round(size, 5), high=[round(float(x), 4) for x in high]); leaf = geo[2][0]; head['crown'] = {'min': [round(float(x), 3) for x in np.percentile(leaf, 1, 0)], 'max': [round(float(x), 3) for x in np.percentile(leaf, 99, 0)]}
text = json.dumps(head).encode(); text += b' ' * (-(len(text) + 4) % 4); open(OUT + '/tree.bin', 'wb').write(struct.pack('<I', len(text)) + text + blob); print(head)
for src, dst, px in (('', 'trunk', 1024), ('_branch', 'branch', 512), ('_leaves', 'leaf', 1024)):
    for m, o in (('diff', 'map'), ('nor_gl', 'nor'), ('arm', 'arm')): Image.open(f'{SRC}/tree/textures/tree_small_02{src}_{m}_2k.jpg').convert('RGB').resize((px, px), Image.LANCZOS).save(f'{OUT}/{dst}-{o}.webp', quality=86, method=5)
