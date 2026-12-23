"""Render quick QA images of a cleaned car GLB (Workbench, studio light) to spot shading and decimation damage.
  blender -b --factory-startup -P tools/blender/preview.py -- <in.glb> <out_prefix>
"""
import bpy, sys, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, prefix = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(src))
scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "MATERIAL"
scene.display.shading.show_specular_highlight = True
scene.display.shading.show_cavity = False
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.world = bpy.data.worlds.new("w")
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.lens = 50
views = {"front34": (7.5, -5.5, 2.0), "side": (0.0, -9.5, 1.3), "rear34": (-7.5, -5.5, 2.0)}
for name, pos in views.items():
    cam.location = Vector(pos)
    d = Vector((0, 0, 0.85)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = f"{prefix}-{name}.png"
    bpy.ops.render.render(write_still=True)
print("PREVIEW_DONE")
