# Poly Haven PBR teksturalari (CC0, 2K) -> public/assets/tex: <nom>-map / -nor / -arm.webp (arm: R soyalanish, G g'adir-budirlik, B metall)
# "tint" rejimi: rang neytral (o'rtachasi 0,75) qilinadi, rangi materialda beriladi. python scripts/assets-tex.py <yuklangan papka> public/assets/tex
import sys, numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
SRC, OUT = sys.argv[1:3]
# nom: manba, rang o'lchami, qolganlari o'lchami, (maqsad o'rtacha rang sRGB, to'yinganlik, kontrast) yoki None
SETS = {
    'brick': ('red_brick', 2048, 1024, None), 'concrete': ('concrete_wall_008', 2048, 1024, ((.66, .65, .63), .45, 1)), 'drywall': ('beige_wall_001', 1024, 1024, ((.90, .885, .855), .5, 1)),
    'wood': ('wood_planks', 2048, 1024, None), 'laminate': ('laminate_floor_02', 2048, 1024, ((.56, .43, .32), 1, 1.1)), 'marble': ('marble_01', 1024, 1024, ((.87, .855, .825), .35, .9)),
    'tile': ('floor_tiles_06', 2048, 1024, None), 'polished': ('concrete_floor_02', 1024, 1024, ((.58, .575, .56), .2, .35)),
    'leather': ('brown_leather', 1024, 1024, 'tint'), 'fabric': ('cotton_jersey', 1024, 1024, 'tint'), 'oak': ('oak_veneer_01', 1024, 512, 'tint'),
}
def load(name, kind, px): return np.asarray(Image.open(f'{SRC}/tex/{name}_{kind}.jpg').convert('RGB').resize((px, px), Image.LANCZOS), np.float32) / 255
def save(name, a, q): Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=5)
def one(item):
    key, (src, big, small, tone) = item; a = load(src, 'diff', big); mean = a.mean((0, 1)); lum = (a @ np.float32([.2126, .7152, .0722]))[..., None]
    if tone == 'tint': a = np.clip(0.75 * lum / lum.mean() * (1 + 0.5 * (a / np.maximum(lum, 1e-3) / (mean / lum.mean()) - 1)), 0, 1)
    elif tone: target, sat, con = np.float32(tone[0]), tone[1], tone[2]; a = target * (1 + con * (lum / lum.mean() - 1) + sat * ((a - lum) - (mean - lum.mean())))
    save(f'{key}-map', a, 86); save(f'{key}-nor', load(src, 'nor', small if key not in ('brick', 'wood', 'laminate') else 2048), 88); save(f'{key}-arm', load(src, 'arm', small), 82)
    arm = load(src, 'arm', 256).mean((0, 1)); return key, 'ao/rough/metal', arm.round(2)
with ThreadPoolExecutor(6) as ex: [print(*r) for r in ex.map(one, SETS.items())]
