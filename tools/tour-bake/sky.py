# Sky photo seen through the windows (and as the tour background): the Poly Haven HDRI tone-mapped to JPEG.
#   python sky.py -- <assets_dir> <out.jpg>
import bpy, sys, glob
a = sys.argv[sys.argv.index('--') + 1:]
src = glob.glob(a[0] + '/hdri/**/*.hdr', recursive=True)[0]
im = bpy.data.images.load(src)
sc = bpy.context.scene; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = 0.3
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 85
im.scale(2048, 1024)
im.save_render(a[1], scene=sc)
