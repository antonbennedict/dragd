"""Bring a game-ready, part-structured car (named wheels, body pivot, separate hood/bumpers/doors)
into the Drag Diesel model contract WITHOUT flattening it, so its parts stay separate for the garage.

Run headless:
  blender -b --factory-startup -P tools/blender/import_structured.py -- --car fortuner_1kd

Reads data/models.json for the car: "source" (a .glb), "structured" (names to rename / delete / keep),
"materials" (model name -> contract name). Writes public/cars/<id>/garage.glb (2048 px textures),
race.glb (1024 px) and report.json. Then run `node tools/pack-car.mjs <id>` for Meshopt.

What it does:
  1. Imports, drops what the game does not use (cameras, FX empties, suspension and axle meshes).
  2. Flattens the hierarchy (keeping each wheel's own children), turns the car so the nose is +X,
     and bakes that turn in, so every node the game moves (wheels) has an identity rotation.
  3. Renames wheels and lamp groups to the contract names, pulls window glass into one 'glass' node,
     marks the exhaust tip, renames the key materials (paint, glass, lenses, rim, tyre, exhaust, plate).
  4. Caps textures and exports.
"""
import bpy, sys, json, math, os, argparse
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--car", required=True)
ap.add_argument("--root", default=".")
args = ap.parse_args(argv)
ROOT = os.path.abspath(args.root)
CFG = json.load(open(os.path.join(ROOT, "data/models.json"), encoding="utf-8"))["cars"][args.car]
S = CFG["structured"]
OUT = os.path.join(ROOT, "public/cars", args.car)
report = {"car": args.car, "input": CFG["source"], "credit": CFG.get("credit"), "warnings": [], "pipeline": "import_structured"}


def load():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, CFG["source"]))
    scene = bpy.context.scene
    objs = {o.name: o for o in scene.objects}

    # 1) drop what the game does not use
    dropped = []
    for o in list(scene.objects):
        if any(o.name.startswith(p) for p in S["delete"]):
            dropped.append(o.name)
            bpy.data.objects.remove(o, do_unlink=True)
    report["dropped"] = sorted(dropped)

    # exhaust tip from the smoke emitter, before it goes
    tip = None
    for o in list(scene.objects):
        if o.name.startswith(S["exhaustFx"]):
            tip = o.matrix_world.translation.copy()
            bpy.data.objects.remove(o, do_unlink=True)

    # 2) flatten: everything to the top level except the contents of the wheel nodes
    wheel_src = set(S["wheels"].keys())
    def inside_wheel(o):
        p = o.parent
        while p:
            if p.name in wheel_src:
                return True
            p = p.parent
        return False
    for o in list(scene.objects):
        if o.parent and not inside_wheel(o):
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    for name in S["dropEmpties"]:
        o = scene.objects.get(name)
        if o:
            bpy.data.objects.remove(o, do_unlink=True)

    # turn the car: nose to +X, baked into every top-level object
    turn = Matrix.Rotation(math.radians(S["turnZ"]), 4, "Z")
    for o in [o for o in scene.objects if o.parent is None]:
        o.matrix_world = turn @ o.matrix_world
    if tip is not None:
        tip = turn @ tip
    bpy.context.view_layer.update()
    # bake rotation/scale: meshes into their data, wheel empties into their children
    for o in [o for o in scene.objects if o.parent is None]:
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        if o.type == "MESH" and o.data.users > 1:
            o.data = o.data.copy()
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True, properties=False)
    # wheel children share mesh data between left and right: make them single user before any edit
    for o in scene.objects:
        if o.type == "MESH" and o.data.users > 1:
            o.data = o.data.copy()

    # 3) names
    for src, dst in S["wheels"].items():
        o = scene.objects.get(src)
        if not o:
            report["warnings"].append(f"wheel {src} missing")
            continue
        o.name = dst
    for src, dst in S["rename"].items():
        o = scene.objects.get(src)
        if o:
            o.name = dst
            if o.type == "MESH":
                o.data.name = dst

    # materials to contract names (shared materials renamed once)
    # Several source materials can map to one contract name (all the chromes, all the black plastics):
    # they become ONE material, so the faces that use them draw together.
    renamed = {}
    canonical = {}
    for m in list(bpy.data.materials):
        dst = CFG["materials"].get(m.name)
        if not dst:
            continue
        renamed[m.name] = dst
        if dst in canonical:
            m.user_remap(canonical[dst])
            bpy.data.materials.remove(m)
        else:
            m.name = dst
            canonical[dst] = m
    report["material_renames"] = renamed

    # window glass out of every body part into one 'glass' node (the game treats it apart: tint, no hits)
    glass_parts = []
    wheel_names = set(S["wheels"].values())
    for o in [o for o in scene.objects if o.type == "MESH" and o.parent is None and o.name not in wheel_names]:
        idx = [i for i, m in enumerate(o.data.materials) if m and m.name == "glass"]
        if not idx:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.object.mode_set(mode="OBJECT")
        n = 0
        for p in o.data.polygons:
            if p.material_index in idx:
                p.select = True
                n += 1
        if not n:
            continue
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.separate(type="SELECTED")
        bpy.ops.object.mode_set(mode="OBJECT")
        glass_parts += [x for x in bpy.context.selected_objects if x is not o]
    if glass_parts:
        bpy.ops.object.select_all(action="DESELECT")
        for g in glass_parts:
            g.select_set(True)
        bpy.context.view_layer.objects.active = glass_parts[0]
        if len(glass_parts) > 1:
            bpy.ops.object.join()
        g = bpy.context.view_layer.objects.active
        g.name = "glass"
        g.data.name = "glass"
    else:
        report["warnings"].append("no window glass found")

    # Join every piece that never moves or hides on its own into one 'body': faces that share a material
    # become one draw call instead of one per door, bumper and panel. Lamps, glass, wheels and the parts
    # the garage shows or hides stay separate.
    keep = set(S.get("keepSeparate", [])) | wheel_names | {"glass", "lights_f", "lights_r"}
    joinable = [o for o in scene.objects if o.type == "MESH" and o.parent is None and o.name not in keep]
    if len(joinable) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in joinable:
            o.select_set(True)
        bpy.context.view_layer.objects.active = joinable[0]
        bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        j.name = "body"
        j.data.name = "body"
        report["joined_into_body"] = len(joinable)

    if tip is not None:
        e = bpy.data.objects.new("exhaust_tip", None)
        e.location = tip
        scene.collection.objects.link(e)
        report["exhaust_tip"] = [round(v, 3) for v in tip]

    # facts for the report
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    tris = 0
    for o in scene.objects:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
        tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    report["dimensions_m"] = [round(v, 3) for v in (mx - mn)]
    report["triangles"] = tris
    report["wheel_centres"] = {o.name: [round(v, 3) for v in o.matrix_world.translation] for o in scene.objects if o.name in wheel_names}
    report["nodes"] = sorted(o.name for o in scene.objects if o.parent is None)


def cap_textures(px):
    for img in bpy.data.images:
        w, h = img.size[:]
        if max(w, h) > px:
            k = px / max(w, h)
            img.scale(max(1, int(w * k)), max(1, int(h * k)))


def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True,
                              export_image_format="WEBP", export_cameras=False, export_lights=False)


os.makedirs(OUT, exist_ok=True)
load()
cap_textures(S.get("garageTexture", 2048))
export(os.path.join(OUT, "garage.glb"))
cap_textures(S.get("raceTexture", 1024))
export(os.path.join(OUT, "race.glb"))
with open(os.path.join(OUT, "report.json"), "w") as f:
    json.dump(report, f, indent=2)
print("IMPORT_STRUCTURED_DONE", json.dumps(report))
