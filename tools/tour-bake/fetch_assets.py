# Downloads the free Poly Haven assets (CC0) that build_tour.py uses into <assets_dir>/{ph,tex,hdri}.
#   python fetch_assets.py <assets_dir>
# Poly Haven refuses requests without a User-Agent header.
import json, os, sys, urllib.request
BASE = sys.argv[1]
UA = {'User-Agent': 'myside-tour-bake/1.0'}
MODELS = ['bar_chair_round_01', 'book_encyclopedia_set_01', 'ceramic_vase_01', 'coffee_table_round_01', 'dining_chair_02',
          'mid_century_lounge_chair', 'modern_arm_chair_01', 'modern_wooden_cabinet', 'outdoor_table_chair_set_01',
          'painted_wooden_nightstand', 'potted_plant_01', 'potted_plant_02', 'potted_plant_04']
TEXTURES = ['laminate_floor_02', 'long_white_tiles', 'interior_tiles', 'patio_tiles', 'marble_01', 'oak_veneer_01', 'fabric_pattern_05']
HDRIS = ['kloofendal_48d_partly_cloudy_puresky']

def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()

def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f: f.write(data)

for a in MODELS:
    d = os.path.join(BASE, 'ph', a)
    if os.path.isdir(d) and any(n.endswith('.gltf') for n in os.listdir(d)): continue
    g = json.loads(get('https://api.polyhaven.com/files/' + a))['gltf']['1k']['gltf']
    save(os.path.join(d, os.path.basename(g['url'])), get(g['url']))
    for rel, info in g.get('include', {}).items(): save(os.path.join(d, rel), get(info['url']))
    print('model', a)
for a in TEXTURES:
    d = os.path.join(BASE, 'tex', a)
    if os.path.exists(os.path.join(d, 'Diffuse.jpg')) or os.path.exists(os.path.join(d, 'nor_gl.jpg')): continue
    f = json.loads(get('https://api.polyhaven.com/files/' + a))
    for m in ('Diffuse', 'nor_gl', 'Rough'):
        if m in f and '2k' in f[m]: save(os.path.join(d, m + '.jpg'), get(f[m]['2k']['jpg']['url']))
    print('texture', a)
for a in HDRIS:
    d = os.path.join(BASE, 'hdri', a)
    if os.path.exists(os.path.join(d, a + '.hdr')): continue
    f = json.loads(get('https://api.polyhaven.com/files/' + a))
    save(os.path.join(d, a + '.hdr'), get(f['hdri']['2k']['hdr']['url']))
    print('hdri', a)
# the laminate reads too dark under baked light: a brightened copy (build_tour.py prefers Diffuse_light.jpg)
lam = os.path.join(BASE, 'tex', 'laminate_floor_02')
if not os.path.exists(os.path.join(lam, 'Diffuse_light.jpg')):
    from PIL import Image, ImageEnhance
    ImageEnhance.Brightness(Image.open(os.path.join(lam, 'Diffuse.jpg')).convert('RGB')).enhance(1.55).save(os.path.join(lam, 'Diffuse_light.jpg'), quality=92)
print('ASSETS_OK')
