"""Clean a downloaded car model into the Drag Diesel model contract.

Run headless:
  blender -b --factory-startup -P tools/blender/clean_car.py -- \
      --in assets-raw/fortuner_1kd/source/fortuner.glb --out assets/cars/fortuner_1kd \
      --tire 265/65R17 --race-tris 70000 --garage-tris 200000

What it does (and what it can't):
  1. Imports, applies transforms, puts the car on the ground (origin centred, z=0), front facing +X.
     Front is found from the headlight / grille materials.
  2. Splits into loose parts, finds the four wheels from the tyre contact patches, and joins the
     parts inside each wheel cylinder into wheel_fl / wheel_fr / wheel_rl / wheel_rr (origin at hub).
  3. Groups the rest by material into body / glass / lights_f / lights_r / interior and adds an
     exhaust_tip empty. Hood, bumpers and grille can't be split automatically from a merged mesh;
     the validator lists them as missing.
  4. Renames materials to the contract names where a mapping is known.
  5. Decimates to the race and garage triangle budgets and exports two GLBs plus report.json.
"""
import bpy, sys, json, math, os, re, argparse
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--in", dest="inp", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--tire", default="265/65R17")
ap.add_argument("--race-tris", type=int, default=70000)
ap.add_argument("--garage-tris", type=int, default=200000)
ap.add_argument("--flip", action="store_true", help="Turn the car 180 degrees after auto-orientation (when a model reuses its headlight material at the rear).")
args = ap.parse_args(argv)

report = {"input": args.inp, "warnings": []}

def tire_radius(size):
    m = re.match(r"(\d+)/(\d+)R(\d+)", size)
    w, ar, rim = map(int, m.groups())
    return (rim * 25.4 / 2 + w * ar / 100) / 1000.0

R = tire_radius(args.tire)

# ---------- import ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.inp))
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(meshes) > 1:
    bpy.ops.object.join()
car = bpy.context.view_layer.objects.active
for o in list(bpy.context.scene.objects):
    if o.type != "MESH":
        bpy.data.objects.remove(o)
car.name = "car_src"
report["source_triangles"] = sum(len(p.vertices) - 2 for p in car.data.polygons)

def mat_centroid(obj, pattern):
    idx = {i for i, m in enumerate(obj.data.materials) if m and re.search(pattern, m.name, re.I)}
    pts = [obj.data.polygons[i].center for i in range(len(obj.data.polygons)) if obj.data.polygons[i].material_index in idx]
    if not pts:
        return None
    return sum(pts, Vector()) / len(pts)

# ---------- orient: length along X, front +X ----------
# Transform the mesh data directly (operators depend on selection/context and silently no-op).
def data_bounds(obj):
    xs = [v.co.x for v in obj.data.vertices]; ys = [v.co.y for v in obj.data.vertices]; zs = [v.co.z for v in obj.data.vertices]
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))

car.data.transform(car.matrix_world)
car.matrix_world = Matrix.Identity(4)
mn, mx = data_bounds(car)
size = mx - mn
if size.y > size.x:
    car.data.transform(Matrix.Rotation(math.radians(-90), 4, "Z"))
    report["rotated"] = "-90 about Z (length was on Y)"
front = mat_centroid(car, r"headlight|grille|front")
mn, mx = data_bounds(car)
if front is None:
    report["warnings"].append("No headlight/grille material found; front direction guessed as +X.")
elif front.x < (mn.x + mx.x) / 2:
    car.data.transform(Matrix.Rotation(math.radians(180), 4, "Z"))
    report["flipped"] = "180 about Z (front was on -X)"

if args.flip:
    car.data.transform(Matrix.Rotation(math.radians(180), 4, "Z"))
    report["manual_flip"] = True

# ---------- ground + centre ----------
mn, mx = data_bounds(car)
car.data.transform(Matrix.Translation(Vector((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z))))
car.data.update()
mn, mx = data_bounds(car)
report["dimensions_m"] = [round(v, 3) for v in (mx - mn)]

# ---------- wheel centres from contact patches ----------
low = [v.co.copy() for v in car.data.vertices if v.co.z < 0.03]
quads = {"fl": [], "fr": [], "rl": [], "rr": []}
for p in low:
    key = ("f" if p.x > 0 else "r") + ("l" if p.y > 0 else "r")
    quads[key].append(p)
centres = {}
for k, pts in quads.items():
    if len(pts) < 3:
        report["warnings"].append(f"Wheel {k}: no contact patch found.")
        continue
    c = sum(pts, Vector()) / len(pts)
    centres[k] = Vector((c.x, c.y, R))
report["wheel_centres"] = {k: [round(x, 3) for x in v] for k, v in centres.items()}
if len(centres) == 4:
    wb = (centres["fl"].x - centres["rl"].x + centres["fr"].x - centres["rr"].x) / 2
    tr = (centres["fl"].y - centres["fr"].y + centres["rl"].y - centres["rr"].y) / 2
    report["wheelbase_m"] = round(wb, 3)
    half = (mx.x - mn.x) / 2
    front_oh = half - (centres["fl"].x + centres["fr"].x) / 2
    rear_oh = half + (centres["rl"].x + centres["rr"].x) / 2
    report["overhang_front_m"] = round(front_oh, 3)
    report["overhang_rear_m"] = round(rear_oh, 3)
    if front_oh > rear_oh + 0.05:
        report["warnings"].append("Front overhang is longer than the rear: the car may be facing backwards. Check a render and rerun with --flip if so.")
    report["track_m"] = round(tr, 3)

# ---------- split loose parts and classify ----------
bpy.ops.object.select_all(action="DESELECT")
car.select_set(True)
bpy.context.view_layer.objects.active = car
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="LOOSE")
bpy.ops.object.mode_set(mode="OBJECT")
parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
report["loose_parts"] = len(parts)

def world_bb(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
            Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))

def in_wheel(o, c):
    a, b = world_bb(o)
    m = R * 1.06
    lat = 0.22  # half tyre width + brake parts towards centre
    return (a.x > c.x - m and b.x < c.x + m and a.z > -0.01 and b.z < c.z + m
            and abs((a.y + b.y) / 2 - c.y) < lat + 0.1 and (b.y - a.y) < 0.5)

def dominant_material(o):
    counts = {}
    for p in o.data.polygons:
        counts[p.material_index] = counts.get(p.material_index, 0) + 1
    if not counts or not o.data.materials:
        return ""
    m = o.data.materials[max(counts, key=counts.get)]
    return m.name if m else ""

GROUPS = [
    ("glass", r"windows?_glass|^glass|filmglass"),
    ("lights_f", r"headlight|orange_glass|signal"),
    ("lights_r", r"red_glass|tail|brake_light|^red\b"),
    ("interior", r"interior|leather|seat|dash|grey_interior"),
]
buckets = {k: [] for k in ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr", "glass", "lights_f", "lights_r", "interior", "body"]}
exhaust_pts = []
for o in parts:
    placed = False
    for k, c in centres.items():
        if in_wheel(o, c):
            buckets["wheel_" + k].append(o); placed = True; break
    if placed:
        continue
    mname = dominant_material(o)
    if re.search(r"exh?u?st", mname, re.I):
        a, b = world_bb(o); exhaust_pts.append((a, b))
    for g, pat in GROUPS:
        if re.search(pat, mname, re.I):
            if g in ("lights_f", "lights_r"):
                # Models often reuse one lens material front and back: split lights by position.
                a, b = world_bb(o)
                g = "lights_f" if (a.x + b.x) / 2 > 0 else "lights_r"
            buckets[g].append(o); placed = True; break
    if not placed:
        buckets["body"].append(o)

final = {}
for name, objs in buckets.items():
    if not objs:
        report["warnings"].append(f"Group {name} is empty.")
        continue
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name; j.data.name = name
    if name.startswith("wheel_"):
        c = centres[name[-2:]]
        bpy.context.scene.cursor.location = c
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    final[name] = j
report["parts_per_group"] = {k: len(v) for k, v in buckets.items()}

# exhaust tip empty: rearmost exhaust part, else rear centre low
if exhaust_pts:
    a, b = min(exhaust_pts, key=lambda ab: ab[0].x)
    tip = Vector((a.x, (a.y + b.y) / 2, (a.z + b.z) / 2))
else:
    tip = Vector((mn.x - (mn.x + mx.x) / 2, 0.45, 0.35))
    report["warnings"].append("No exhaust material; exhaust_tip placed at a guessed rear-left position.")
bpy.ops.object.empty_add(type="PLAIN_AXES", location=tip)
bpy.context.active_object.name = "exhaust_tip"

# ---------- materials ----------
MAT_MAP = [
    ("paint", r"carpaint|car_paint|body_paint|paint"),
    ("glass", r"windows?_glass|filmglass"),
    ("chrome", r"chrome|mirror|titanium"),
    ("light", r"headlight|red_glass|orange_glass|signal"),
    ("rubber", r"tire|tyre|rubber"),
    ("plastic", r"plasticblack|preto_fosco|black(?!_metallic)"),
]
renamed = {}
for m in bpy.data.materials:
    for new, pat in MAT_MAP:
        if re.search(pat, m.name, re.I) and new not in renamed.values():
            renamed[m.name] = new; m.name = new; break
report["material_renames"] = renamed
missing_mats = [n for n in ["paint", "glass", "chrome", "plastic", "rubber", "light"] if n not in bpy.data.materials]
if missing_mats:
    report["warnings"].append("Contract materials not found: " + ", ".join(missing_mats))

# ---------- decimate + export ----------
def tri_count():
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")

def export(path, target):
    total = tri_count()
    ratio = min(1.0, target / max(total, 1))
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        r = ratio
        if o.name.startswith("wheel_"):
            r = min(1.0, ratio * 1.6)  # wheels are always on screen and spin: keep them rounder
        if o.name == "interior":
            r = ratio * 0.5
        if r < 1.0:
            mod = o.modifiers.new("dec", "DECIMATE"); mod.ratio = r; mod.use_collapse_triangulate = True
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True,
                              export_image_format="WEBP", export_draco_mesh_compression_enable=False)
    for o in bpy.context.scene.objects:
        for m in list(getattr(o, "modifiers", [])):
            o.modifiers.remove(m)
    return ratio

os.makedirs(args.out, exist_ok=True)
report["garage_ratio"] = export(os.path.join(args.out, "garage.glb"), args.garage_tris)
report["race_ratio"] = export(os.path.join(args.out, "race.glb"), args.race_tris)
with open(os.path.join(args.out, "report.json"), "w") as f:
    json.dump(report, f, indent=2)
print("CLEAN_CAR_DONE", json.dumps(report))
