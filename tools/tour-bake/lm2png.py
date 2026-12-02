# Float lightmap (.npy from bake_tour.py) -> 8-bit PNG for the viewer.
#   python lm2png.py <in.npy> <out.png> <scale> [denoise]
# Stored value = irradiance / scale, sRGB encoded, flipped vertically (glTF UV origin, flipY = false).
# Dark seams: texels on the edge of a UV island can sample inside a neighbouring wall and come out
# black, which shows as dotted lines along wall joints. Texels much darker than their neighbourhood
# median are replaced with that median (real contact shadows are wider than a few texels).
import numpy as np, sys
from PIL import Image
src, dst, scale = sys.argv[1], sys.argv[2], float(sys.argv[3])
L = np.load(src).astype(np.float32)
L = np.flipud(L)
def seam_fix(L, k=2, ratio=0.55):
    lum = L.mean(axis=2)
    pad = np.pad(lum, k, mode='edge')
    win = np.lib.stride_tricks.sliding_window_view(pad, (2 * k + 1, 2 * k + 1))
    med = np.median(win.reshape(lum.shape[0], lum.shape[1], -1), axis=2)
    bad = (lum < med * ratio) & (med > 0.02)
    if bad.any():
        padc = np.pad(L, ((k, k), (k, k), (0, 0)), mode='edge')
        wc = np.lib.stride_tricks.sliding_window_view(padc, (2 * k + 1, 2 * k + 1), axis=(0, 1))
        medc = np.median(wc.reshape(L.shape[0], L.shape[1], 3, -1), axis=3)
        L = np.where(bad[..., None], medc, L)
    return L, int(bad.sum())
def rim_fix(L, grow=6):
    """Island rims: a texel on the edge of a UV island straddles the face edge, where the wall meets the next wall
    box, and bakes partly dark. Replace the outer ring of every island with the mean of its inner neighbours, then
    extend each island outward (the bake itself runs without margin, so the mask is exact)."""
    m = L.max(axis=2) > 0
    if m.mean() > 0.97: return L, 0     # baked with a margin: no mask to work with
    def nb(a):   # 8-neighbour views
        p = np.pad(a, ((1, 1), (1, 1)) + ((0, 0),) * (a.ndim - 2))
        return [p[1 + dy:p.shape[0] - 1 + dy, 1 + dx:p.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx]
    inner = m & np.logical_and.reduce(nb(m))
    rim = m & ~inner
    acc = np.zeros_like(L); cnt = np.zeros(L.shape[:2], np.float32)
    for v, w in zip(nb(L), nb(inner.astype(np.float32))): acc += v * w[..., None]; cnt += w
    ok = rim & (cnt > 0)
    L = L.copy(); L[ok] = acc[ok] / cnt[ok][:, None]
    have = m.copy()
    for _ in range(grow):    # extend islands into the empty border so bilinear filtering never reads black
        acc = np.zeros_like(L); cnt = np.zeros(L.shape[:2], np.float32)
        for v, w in zip(nb(L), nb(have.astype(np.float32))): acc += v * w[..., None]; cnt += w
        new = ~have & (cnt > 0)
        L[new] = acc[new] / cnt[new][:, None]; have |= new
    return L, int(ok.sum())
L, nrim = rim_fix(L)
L, nfix = seam_fix(L)
if len(sys.argv) > 4:
    import pyoidn
    L = pyoidn.denoise(np.ascontiguousarray(L), filter_type='RTLightmap')
v = np.clip(L / scale, 0, 1)
s = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
Image.fromarray((s * 255 + 0.5).astype(np.uint8)).save(dst)
print(dst, L.shape, 'mean', float(L.mean()), 'seam texels fixed', nfix, 'rim texels', nrim)
