# Poly Haven HDRI (CC0) -> public/assets/sky: <season>.webp (horizon band), <season>-mask.webp (sky = white), <season>-top.webp (whole sky), <season>-ground.webp (3.6 m seamless ground), <season>.hdr (light without the sun)
# python scripts/assets-sky.py <download folder> public/assets/sky [season]
import sys, numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, label, map_coordinates, gaussian_filter, median_filter
Image.MAX_IMAGE_PIXELS = None
SRC, OUT = sys.argv[1:3]
LO, HI, EYE, TILE = -14.0, 62.0, 1.6, 3.6
SEASONS = {'winter': ('horn-koppe_snow', (2.9, 1.6), 9), 'spring': ('horn-koppe_spring', (0.1, 0.4), 9), 'summer': ('meadow_2', (1.75, -2.2), 61), 'autumn': ('autumn_park', (0.5, -1.0), 32)}  # HDRI, center of the ground patch (m), top of the trees (degrees)

def read_hdr(path):
    f = open(path, 'rb')
    while f.readline().strip(): pass
    t = f.readline().split(); h, w = int(t[1]), int(t[3]); d = f.read(); k = 0; out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        k += 4
        for c in range(4):
            x = 0
            while x < w:
                n = d[k]; k += 1
                if n > 128: out[y, x:x + n - 128, c] = d[k]; k += 1; x += n - 128
                else: out[y, x:x + n, c] = np.frombuffer(d, np.uint8, n, k); k += n; x += n
    return out[..., :3].astype(np.float32) * np.ldexp(1.0, out[..., 3].astype(np.int32) - 136)[..., None].astype(np.float32)

def write_hdr(path, img):
    h, w, _ = img.shape; m = img.max(-1); e = np.where(m > 1e-32, np.floor(np.log2(np.maximum(m, 1e-32))) + 1, -128)
    out = np.zeros((h, w, 4), np.uint8); out[..., :3] = np.clip(img / np.exp2(e)[..., None] * 256, 0, 255); out[..., 3] = np.where(m > 1e-32, e + 128, 0)
    open(path, 'wb').write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n' % (h, w) + out.tobytes())

def elevation(h): return 90 - (np.arange(h) + 0.5) / h * 180

def sky_mask(a, top):  # 0..1, a = sRGB 0..1
    h, w, _ = a.shape; el = elevation(h)[:, None]; r, g, b = a[..., 0], a[..., 1], a[..., 2]; lum = a @ [.2126, .7152, .0722]
    ref = np.percentile(np.where(el > 0, lum, np.nan)[:h // 2], 60, axis=1); edge = int((90 - 4) / 180 * h); ref[edge:] = ref[edge]; ref = np.r_[ref, np.full(h - len(ref), ref[-1])][:, None]
    m = (el > -0.4) & (((b >= r) & (b >= g * 0.985) & (lum > 0.72 * ref)) | ((lum > 0.8) & (b > 0.93 * np.maximum(r, g)))) | (el > top)
    m = median_filter(m.astype(np.float32), 3)
    if top < 20: parts, _ = label(m > 0.5); m[parts != parts[0, 0]] = 0  # snow patches inside the hill forest are not sky
    return m

def drop_specks(small, least=100):  # small specks in the sky (sun halo) are sky too
    a = np.asarray(small).copy(); parts, _ = label(a < 128); size = np.bincount(parts.ravel()); a[(parts > 0) & (size[parts] < least)] = 255
    return Image.fromarray(a)

def no_sun(img, mask, sun_col):  # the sky on the sun side is replaced by a mirror image of the opposite side
    h, w, _ = img.shape; d = (np.arange(w) - sun_col + w / 2) % w - w / 2; near = np.abs(d) < w / 4
    src = np.round(sun_col + w / 2 - d).astype(int) % w; far = ~near
    sure = binary_erosion(mask > 0.5, iterations=max(2, w // 700)).astype(np.float32); clean = img.copy(); done = sure.copy(); k = 4
    small, weight = [x[::k, ::k] for x in (img * sure[..., None], sure)]
    for sigma in (w / 1200, w / 400, w / 130, w / 40):  # sky behind trees and mountains: filled smoothly from the sky around it
        g = gaussian_filter(weight, sigma / k, mode=('nearest', 'wrap')); part = np.stack([gaussian_filter(small[..., c], sigma / k, mode=('nearest', 'wrap')) for c in range(3)], -1) / np.maximum(g, 1e-6)[..., None]
        use = (done < 0.5) & (np.repeat(np.repeat(g, k, 0), k, 1)[:h, :w] > 0.02); clean[use] = np.repeat(np.repeat(part, k, 0), k, 1)[:h, :w][use]; done[use] = 1
    ease = np.clip((elevation(h) - 3) / 14, 0, 1)[:, None, None]; ease = ease * ease * (3 - 2 * ease); fill = np.where(near[None, :, None], clean[:, src], clean)
    fill = clean * (1 - ease) + fill * ease
    return img * (1 - mask[..., None]) + fill * mask[..., None], fill

def tile(a, center):
    px, m = 1024, 160; n = px + m; y, x = np.mgrid[0:n, 0:n]; s = TILE / px
    X, Z = center[0] + (x - n / 2) * s, center[1] + (y - n / 2) * s; h, w, _ = a.shape
    c = [(0.5 + np.arctan2(EYE, np.hypot(X, Z)) / np.pi) * h, (np.arctan2(Z, X) / (2 * np.pi) % 1) * w]
    p = np.stack([map_coordinates(a[..., k], c, order=1, mode='wrap') for k in range(3)], -1)
    low = np.stack([gaussian_filter(p[..., k], 110, mode='nearest') for k in range(3)], -1); p = p - 0.85 * (low - p.mean((0, 1)))
    f = np.linspace(0, 1, m)
    q = p[:, :px].copy(); q[:, :m] = p[:, :m] * f[None, :, None] + p[:, px:] * (1 - f)[None, :, None]
    o = q[:px].copy(); o[:m] = q[:m] * f[:, None, None] + q[px:] * (1 - f)[:, None, None]
    return o

def save(path, a, q): Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=q, method=5)

for season in sys.argv[3:] or SEASONS:
    name, center, top = SEASONS[season]; full = Image.open(f'{SRC}/hdri/{name}.jpg').convert('RGB')
    hdr = read_hdr(f'{SRC}/hdri/{name}_2k.hdr'); lum = hdr @ np.float32([.2126, .7152, .0722]); sun = np.unravel_index(lum.argmax(), lum.shape)[1] / lum.shape[1]
    big = np.asarray(full, np.float32) / 255; mask = sky_mask(big, top); img, sky = no_sun(big, mask, sun * 8192)
    row = lambda e: int(round((90 - e) / 180 * 4096)); band = img[row(HI):row(LO)]
    save(f'{OUT}/{season}.webp', band, 84); small = Image.fromarray((mask[row(HI):row(LO)] * 255).astype(np.uint8)).resize((4096, band.shape[0] // 2), Image.BOX); small = drop_specks(small); small.save(f'{OUT}/{season}-mask.webp', quality=80)
    save(f'{OUT}/{season}-top.webp', np.asarray(Image.fromarray((np.clip(sky[:2048], 0, 1) * 255).astype(np.uint8)).resize((1024, 256), Image.LANCZOS)) / 255, 88)
    save(f'{OUT}/{season}-ground.webp', tile(np.asarray(full, np.float32) / 255, center), 86)
    m2 = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).resize((2048, 1024), Image.BOX), np.float32) / 255; env, _ = no_sun(np.minimum(hdr, 40), m2, sun * 2048)
    env = env.reshape(512, 2, 1024, 2, 3).mean((1, 3)); el = np.radians(elevation(512))[:, None]; weight = np.cos(el) * np.maximum(np.sin(el), 0); y = env @ [.2126, .7152, .0722]
    env *= 1 / ((y * weight).sum() * (np.pi / 512) * (2 * np.pi / 1024) / np.pi); write_hdr(f'{OUT}/{season}.hdr', env.astype(np.float32))
    ring = img[row(-3):row(-5)].mean((0, 1)); print(season, 'sun column', round(sun, 3), 'ring color', ring.round(3), 'ground', tile.__name__)
