"""
Generates classic Counter-Strike–inspired tactical FPS characters and first-person weapons
using Blender (`bpy` + `bmesh` + Bevel + Subsurf + Smooth shading):

  - `assets/operator-ct.glb` : Classic Counter-Terrorist (CS 1.6 / CS:Source SAS / SEAL Team 6)
      Full-coverage rounded PASGT Kevlar helmet with ear flare & brim, SAS gas mask respirator
      with cheek filter & twin-lens tactical goggles, deep navy BDU fatigues, heavy olive-charcoal
      Kevlar flak vest with high collar, 4 rifle mag pouches, shoulder radio, assault pack,
      drop-leg pistol holster, kneepads, combat boots, and articulated hip + knee pivots.
  - `assets/operator-t.glb`  : Classic Terrorist (CS 1.6 / CS:Source Phoenix Connexion)
      Ribbed matte-black ski mask (balaclava) with curved contoured eye opening, rugged olive-khaki
      field jacket with folded collar & rolled sleeves, dark leather X-harness & curved AK-47 mag
      pouches, crimson bicep armband, baggy slate-tan cargo pants with thigh pockets, fingerless
      gloves, combat boots, and articulated hip + knee pivots.
  - `assets/fp-carbine.glb`  : Classic CS first-person M4A1-S + sculpted navy BDU sleeves & gloved hands.
  - `assets/fp-ak47.glb`     : Classic CS first-person AK-47 (wood stock/handguard + banana mag) + hands.

Coordinate convention (export_yup=True):
  - Blender +Z -> Three.js +Y (Up)
  - Blender +Y -> Three.js -Z (Forward)
  - Blender +X -> Three.js +X (Right)
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
GAME_DIR = os.path.dirname(SCRIPT_DIR)
ASSETS_DIR = os.path.join(GAME_DIR, "assets")
PREVIEW_PATH = os.environ.get("BLENDER_PREVIEW_PATH", "")

os.makedirs(ASSETS_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, rgba, roughness=0.72, metallic=0.06, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = rgba  # Enables full-color Workbench preview!
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def shade_smooth(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)


def create_empty(name, loc=(0, 0, 0), parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.location = loc
    bpy.context.collection.objects.link(emp)
    if parent:
        emp.parent = parent
    return emp


def create_loft(name, rings, segments=14, mat=None, parent=None, subsurf=0, flat_front=0.0):
    """Organic lofted mesh along Z. Each ring is (cx, cy, cz, rx, ry)."""
    bm = bmesh.new()
    vert_rings = []
    for cx, cy, cz, rx, ry in rings:
        ring = []
        for i in range(segments):
            ang = (i / segments) * math.tau
            sx = math.cos(ang)
            sy = math.sin(ang)
            if flat_front > 0:
                sy = math.copysign(abs(sy) ** (1.0 - flat_front), sy)
            ring.append(bm.verts.new((cx + sx * rx, cy + sy * ry, cz)))
        vert_rings.append(ring)

    bm.verts.ensure_lookup_table()
    for r in range(len(vert_rings) - 1):
        r0, r1 = vert_rings[r], vert_rings[r + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    bm.faces.new(list(reversed(vert_rings[0])))
    bm.faces.new(vert_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        apply_modifiers(obj)
    shade_smooth(obj)
    return obj


def create_tube(name, points, radii, segments=12, mat=None, parent=None, subsurf=0):
    """Smooth tapered anatomical tube along a 3D curve."""
    bm = bmesh.new()
    vert_rings = []
    n = len(points)
    prev_up = Vector((0, 0, 1))

    for idx, (pt, rad) in enumerate(zip(points, radii)):
        p = Vector(pt)
        if idx == 0:
            tangent = (Vector(points[1]) - p).normalized()
        elif idx == n - 1:
            tangent = (p - Vector(points[n - 2])).normalized()
        else:
            tangent = (Vector(points[idx + 1]) - Vector(points[idx - 1])).normalized()

        if abs(tangent.dot(prev_up)) > 0.92:
            prev_up = Vector((1, 0, 0))
        side = tangent.cross(prev_up).normalized()
        up = side.cross(tangent).normalized()
        prev_up = up

        rx, ry = rad if isinstance(rad, tuple) else (rad, rad)
        ring = []
        for i in range(segments):
            ang = (i / segments) * math.tau
            offset = side * (math.cos(ang) * rx) + up * (math.sin(ang) * ry)
            ring.append(bm.verts.new(p + offset))
        vert_rings.append(ring)

    for r in range(len(vert_rings) - 1):
        r0, r1 = vert_rings[r], vert_rings[r + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    bm.faces.new(list(reversed(vert_rings[0])))
    bm.faces.new(vert_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        apply_modifiers(obj)
    shade_smooth(obj)
    return obj


def create_beveled_part(name, size, loc, rot=(0, 0, 0), mat=None, parent=None, bevel=0.012, taper_top=1.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    for v in bm.verts:
        t = taper_top if v.co.z > 0 else 1.0
        v.co.x *= sx * t
        v.co.y *= sy * t
        v.co.z *= sz
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.context.collection.objects.link(obj)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        apply_modifiers(obj)
    shade_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def create_cylinder(name, radius, depth, loc, rot=(0, 0, 0), vertices=14, mat=None, parent=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    shade_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def create_sphere(name, radius, loc, scale=(1, 1, 1), segments=14, rings=10, mat=None, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.select_set(False)
    shade_smooth(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def build_curved_band(name, z_bot, z_top, r_in, r_out, angle_deg_start, angle_deg_end, y_off=0.0, segs=12, mat=None, parent=None):
    """Curved wrap-around facial band / eye cutout / helmet rim that hugs head curvature cleanly."""
    bm = bmesh.new()
    ob, ot, ib, it = [], [], [], []
    for i in range(segs + 1):
        ang = math.radians(angle_deg_start + (angle_deg_end - angle_deg_start) * i / segs)
        ca, sa = math.cos(ang), math.sin(ang)
        ob.append(bm.verts.new((ca * r_out, sa * r_out + y_off, z_bot)))
        ot.append(bm.verts.new((ca * r_out, sa * r_out + y_off, z_top)))
        ib.append(bm.verts.new((ca * r_in, sa * r_in + y_off, z_bot)))
        it.append(bm.verts.new((ca * r_in, sa * r_in + y_off, z_top)))
    for i in range(segs):
        bm.faces.new((ob[i], ob[i + 1], ot[i + 1], ot[i]))
        bm.faces.new((ib[i + 1], ib[i], it[i], it[i + 1]))
        bm.faces.new((ot[i], ot[i + 1], it[i + 1], it[i]))
        bm.faces.new((ib[i], ib[i + 1], ob[i + 1], ob[i]))
    bm.faces.new((ib[0], ob[0], ot[0], it[0]))
    bm.faces.new((ob[-1], ib[-1], it[-1], ot[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    shade_smooth(obj)
    return obj


def build_baggy_cs_legs(root, torso_pivot, mat_pants, mat_gear, mat_boots, with_kneepads=True, with_holster=True):
    """
    Seamless anatomical pelvis + classic Counter-Strike baggy BDU cargo trousers
    with articulated Hip + Knee pivots so legs bend organically when running & crouching!
    """
    # Seamless sculpted trouser pelvis bridging waist into tops of thighs (eliminates flat robot seam!)
    create_loft(
        "TrouserPelvis",
        [
            (0, -0.005, -0.15, 0.125, 0.100),
            (0, 0.0, -0.08, 0.194, 0.132),
            (0, 0.0, 0.00, 0.202, 0.138),
            (0, 0.0, 0.06, 0.194, 0.132),
        ],
        segments=14,
        mat=mat_pants,
        parent=torso_pivot,
        subsurf=1,
        flat_front=0.18,
    )

    for side_name, sx in (("Left", -0.114), ("Right", 0.114)):
        hip_pivot = create_empty(f"{side_name}LegPivot", (sx, 0.0, 0.85), parent=root)

        # Rounded thigh top buried smoothly inside TrouserPelvis -> tapers gently to knee
        create_loft(
            f"{side_name}Thigh",
            [
                (0, 0.0, 0.08, 0.086, 0.092),
                (0, 0.006, 0.00, 0.108, 0.114),
                (0, 0.012, -0.15, 0.104, 0.110),
                (0, 0.014, -0.32, 0.094, 0.100),
                (0, 0.008, -0.41, 0.078, 0.084),
            ],
            segments=14,
            mat=mat_pants,
            parent=hip_pivot,
            subsurf=1,
        )

        # Classic BDU side cargo pocket on outer thigh
        out_x = -0.098 if side_name == "Left" else 0.098
        create_beveled_part(
            f"{side_name}CargoPocket",
            (0.032, 0.120, 0.145),
            (out_x, 0.0, -0.18),
            rot=(0.0, 0.06 if side_name == "Right" else -0.06, 0.0),
            mat=mat_pants,
            parent=hip_pivot,
            bevel=0.010,
        )

        # CT drop-leg pistol holster on right thigh
        if with_holster and side_name == "Right":
            create_beveled_part(
                "DropLegHolster",
                (0.048, 0.108, 0.165),
                (0.108, 0.015, -0.16),
                rot=(0.05, 0.0, 0.0),
                mat=mat_gear,
                parent=hip_pivot,
                bevel=0.012,
                taper_top=1.08,
            )
            create_loft(
                "HolsterStrap",
                [
                    (0, 0.010, -0.20, 0.108, 0.114),
                    (0, 0.010, -0.16, 0.108, 0.114),
                ],
                segments=14,
                mat=mat_gear,
                parent=hip_pivot,
            )

        # Articulated knee pivot (z = -0.37 below hip -> 0.48m off ground)
        knee_pivot = create_empty(f"{side_name}KneePivot", (0.0, 0.012, -0.37), parent=hip_pivot)

        # Rounded bloused trouser calf overlapping smoothly inside thigh knee joint -> tucked into boot
        create_loft(
            f"{side_name}Calf",
            [
                (0, 0.0, 0.05, 0.080, 0.086),
                (0, 0.0, -0.02, 0.090, 0.096),
                (0, -0.012, -0.14, 0.092, 0.098),
                (0, -0.010, -0.28, 0.084, 0.090),
                (0, -0.004, -0.34, 0.068, 0.074),
            ],
            segments=14,
            mat=mat_pants,
            parent=knee_pivot,
            subsurf=1,
        )

        if with_kneepads:
            create_beveled_part(
                f"{side_name}KneePad",
                (0.105, 0.046, 0.120),
                (0.0, 0.078, -0.01),
                rot=(0.08, 0, 0),
                mat=mat_gear,
                parent=knee_pivot,
                bevel=0.018,
                taper_top=0.88,
            )

        # Classic laced tactical combat boot
        create_loft(
            f"{side_name}BootShaft",
            [
                (0, 0.006, -0.43, 0.070, 0.090),
                (0, -0.002, -0.30, 0.066, 0.074),
            ],
            segments=12,
            mat=mat_boots,
            parent=knee_pivot,
        )
        create_beveled_part(
            f"{side_name}BootFoot",
            (0.128, 0.258, 0.098),
            (0.0, 0.050, -0.432),
            rot=(0.03, 0, 0),
            mat=mat_boots,
            parent=knee_pivot,
            bevel=0.022,
            taper_top=0.84,
        )


def build_counter_terrorist(export_glb=True, root_offset=(0, 0, 0)):
    """
    Classic Counter-Strike Counter-Terrorist (CS 1.6 / CS:Source SAS / SEAL Team 6):
    - Full-coverage rounded PASGT Kevlar helmet wrapping low over ears & brow
    - Iconic SAS gas mask respirator snout + left cheek filter + twin-lens dark tactical goggles
    - Deep navy blue BDU fatigues + heavy charcoal-olive Kevlar flak vest with high throat collar,
      4 rifle mag pouches, groin flap, shoulder radio handset, assault pack, kneepads & drop-leg holster.
    """
    if export_glb:
        clear_scene()

    mat_uniform = make_material("MatUniform", (0.13, 0.23, 0.38, 1.0), roughness=0.78, metallic=0.04)
    mat_pants = make_material("MatPants", (0.12, 0.21, 0.34, 1.0), roughness=0.80, metallic=0.04)
    mat_vest = make_material("MatVest", (0.17, 0.20, 0.18, 1.0), roughness=0.68, metallic=0.08)
    mat_helmet = make_material("MatHelmet", (0.16, 0.22, 0.24, 1.0), roughness=0.58, metallic=0.14)
    mat_gear = make_material("MatGear", (0.10, 0.11, 0.13, 1.0), roughness=0.58, metallic=0.16)
    mat_goggles = make_material("MatGoggles", (0.06, 0.16, 0.26, 1.0), roughness=0.15, metallic=0.50)
    mat_accent = make_material("MatAccent", (0.18, 0.62, 0.88, 1.0), roughness=0.45, metallic=0.12)

    root = create_empty("OperatorRoot", root_offset)

    # --- TORSO PIVOT (waist z = 0.88m) ---
    torso_pivot = create_empty("TorsoPivot", (0, 0, 0.88), parent=root)

    # Broad CS navy BDU torso (athletic tactical proportions, sturdy neck base)
    create_loft(
        "TorsoBDU",
        [
            (0, 0.0, -0.04, 0.194, 0.134),
            (0, 0.008, 0.12, 0.198, 0.138),
            (0, 0.015, 0.28, 0.228, 0.152),
            (0, 0.012, 0.42, 0.252, 0.152),
            (0, 0.0, 0.50, 0.216, 0.128),
            (0, -0.004, 0.56, 0.110, 0.096),
        ],
        segments=14,
        mat=mat_uniform,
        parent=torso_pivot,
        subsurf=1,
        flat_front=0.22,
    )

    # Heavy classic Counter-Strike Kevlar flak vest (cleanly wraps outside BDU with crisp hem!)
    create_loft(
        "KevlarFlakVest",
        [
            (0, 0.010, 0.06, 0.214, 0.156),
            (0, 0.020, 0.24, 0.244, 0.178),
            (0, 0.018, 0.41, 0.240, 0.172),
            (0, 0.006, 0.50, 0.194, 0.154),
        ],
        segments=14,
        mat=mat_vest,
        parent=torso_pivot,
        subsurf=1,
        flat_front=0.35,
    )

    # Thick Kevlar throat protector collar hugging neck tightly (zero neck gap!)
    create_loft(
        "KevlarCollar",
        [
            (0, 0.004, 0.47, 0.158, 0.148),
            (0, 0.004, 0.54, 0.142, 0.134),
            (0, 0.004, 0.585, 0.118, 0.112),
        ],
        segments=14,
        mat=mat_vest,
        parent=torso_pivot,
        subsurf=1,
    )

    # Groin flap + 4 classic vertical rifle mag pouches across abdomen
    create_beveled_part("GroinFlap", (0.175, 0.042, 0.14), (0, 0.142, 0.01), rot=(-0.10, 0, 0), mat=mat_vest, parent=torso_pivot, bevel=0.014, taper_top=1.12)
    for px in (-0.112, -0.037, 0.037, 0.112):
        create_beveled_part(f"MagPouch_{px:.2f}", (0.056, 0.050, 0.122), (px, 0.172, 0.19), rot=(-0.05, 0, 0), mat=mat_gear, parent=torso_pivot, bevel=0.009)

    # Vest shoulder straps + left chest radio handset & antenna
    for sx in (-0.115, 0.115):
        create_beveled_part(f"VestStrap_{sx:.2f}", (0.068, 0.17, 0.092), (sx, 0.012, 0.50), rot=(0.12, sx * 0.85, 0), mat=mat_gear, parent=torso_pivot, bevel=0.010)
    create_beveled_part("ChestRadio", (0.056, 0.050, 0.112), (-0.125, 0.162, 0.35), rot=(-0.08, 0, -0.08), mat=mat_gear, parent=torso_pivot, bevel=0.008)
    create_beveled_part("RadioAntenna", (0.009, 0.009, 0.21), (-0.135, 0.152, 0.50), rot=(-0.12, -0.10, 0), mat=mat_gear, parent=torso_pivot, bevel=0.002)

    # Classic CT assault pack on back
    create_beveled_part("AssaultPack", (0.28, 0.130, 0.36), (0, -0.195, 0.30), rot=(0.05, 0, 0), mat=mat_vest, parent=torso_pivot, bevel=0.030, taper_top=0.88)
    create_beveled_part("PackTopPouch", (0.22, 0.075, 0.12), (0, -0.252, 0.36), mat=mat_gear, parent=torso_pivot, bevel=0.018)

    # Softly beveled duty belt + side utility pouch
    create_loft(
        "DutyBelt",
        [
            (0, 0.0, -0.03, 0.198, 0.140),
            (0, 0.0, -0.01, 0.208, 0.148),
            (0, 0.0, 0.055, 0.208, 0.148),
            (0, 0.0, 0.072, 0.198, 0.140),
        ],
        segments=14,
        mat=mat_gear,
        parent=torso_pivot,
        flat_front=0.20,
    )
    create_beveled_part("LeftUtilityPouch", (0.052, 0.110, 0.110), (-0.21, 0.01, 0.01), mat=mat_gear, parent=torso_pivot, bevel=0.012)

    # Rounded seamless shoulder caps + Kevlar shoulder pads + crisp matte team patch
    for side_name, sx in (("L", -1), ("R", 1)):
        create_sphere(f"ShoulderBall_{side_name}", 0.078, (sx * 0.222, -0.005, 0.415), scale=(1.02, 1.0, 1.04), mat=mat_uniform, parent=torso_pivot)
        create_beveled_part(
            f"ShoulderPad_{side_name}",
            (0.068, 0.158, 0.168),
            (sx * 0.274, 0.0, 0.398),
            rot=(0.0, sx * -0.20, 0.0),
            mat=mat_vest,
            parent=torso_pivot,
            bevel=0.024,
            taper_top=0.84,
        )
        create_beveled_part(
            f"TeamPatch_{side_name}",
            (0.018, 0.084, 0.060),
            (sx * 0.304, 0.005, 0.382),
            rot=(0.0, sx * -0.20, 0.0),
            mat=mat_accent,
            parent=torso_pivot,
            bevel=0.004,
        )

    # Seamless baggy BDU sleeves rooted inside the shoulder caps -> bent elbows -> gloved hands
    create_tube(
        "RightArm",
        [(0.19, -0.01, 0.42), (0.265, 0.03, 0.34), (0.275, 0.09, 0.23), (0.21, 0.26, 0.24), (0.145, 0.36, 0.26)],
        [(0.076, 0.078), (0.072, 0.074), (0.064, 0.066), (0.056, 0.058), (0.044, 0.046)],
        segments=12,
        mat=mat_uniform,
        parent=torso_pivot,
    )
    create_beveled_part("RightGlove", (0.064, 0.090, 0.060), (0.145, 0.39, 0.26), rot=(0.14, 0, 0.18), mat=mat_gear, parent=torso_pivot, bevel=0.016)

    create_tube(
        "LeftArm",
        [(-0.19, -0.01, 0.42), (-0.265, 0.04, 0.34), (-0.255, 0.13, 0.23), (-0.06, 0.36, 0.24), (0.11, 0.50, 0.26)],
        [(0.076, 0.078), (0.072, 0.074), (0.064, 0.066), (0.056, 0.058), (0.044, 0.046)],
        segments=12,
        mat=mat_uniform,
        parent=torso_pivot,
    )
    create_beveled_part("LeftGlove", (0.064, 0.090, 0.060), (0.12, 0.53, 0.26), rot=(0.10, 0, -0.40), mat=mat_gear, parent=torso_pivot, bevel=0.016)

    # --- HEAD PIVOT (neck base z = 1.43m, sturdy tactical proportions!) ---
    head_pivot = create_empty("HeadPivot", (0, 0, 1.43), parent=root)

    # Sturdy neck + realistic human-proportioned balaclava head (22cm chin-to-crown!)
    create_loft(
        "NeckBalaclava",
        [
            (0, 0.004, -0.04, 0.088, 0.086),
            (0, 0.008, 0.025, 0.076, 0.076),
            (0, 0.012, 0.075, 0.074, 0.078),
        ],
        segments=14,
        mat=mat_gear,
        parent=head_pivot,
    )
    create_loft(
        "BalaclavaHead",
        [
            (0, 0.020, 0.048, 0.064, 0.078),
            (0, 0.016, 0.094, 0.092, 0.106),
            (0, 0.008, 0.152, 0.102, 0.116),
            (0, 0.002, 0.208, 0.098, 0.112),
            (0, -0.002, 0.248, 0.068, 0.076),
        ],
        segments=16,
        mat=mat_gear,
        parent=head_pivot,
        subsurf=1,
    )

    # Iconic SAS gas mask respirator snout + front valve + left cheek circular canister!
    create_cylinder("MaskSnout", 0.038, 0.068, (0, 0.112, 0.086), rot=(math.pi / 2 + 0.24, 0, 0), vertices=12, mat=mat_gear, parent=head_pivot)
    create_cylinder("MaskValve", 0.024, 0.018, (0, 0.146, 0.076), rot=(math.pi / 2 + 0.24, 0, 0), vertices=12, mat=mat_helmet, parent=head_pivot)
    create_cylinder("CheekFilterL", 0.036, 0.048, (-0.056, 0.096, 0.082), rot=(math.pi / 2 + 0.15, 0, 0.45), vertices=14, mat=mat_helmet, parent=head_pivot)

    # Classic SAS twin-lens dark tactical goggles tucked right under helmet brow!
    for side_name, gx in (("L", -0.044), ("R", 0.044)):
        create_cylinder(
            f"GoggleRim_{side_name}",
            0.034,
            0.028,
            (gx, 0.108, 0.152),
            rot=(math.pi / 2, 0, -0.22 if gx > 0 else 0.22),
            vertices=14,
            mat=mat_gear,
            parent=head_pivot,
        )
        create_cylinder(
            f"GoggleLens_{side_name}",
            0.026,
            0.016,
            (gx * 1.03, 0.118, 0.152),
            rot=(math.pi / 2, 0, -0.22 if gx > 0 else 0.22),
            vertices=14,
            mat=mat_goggles,
            parent=head_pivot,
        )
    create_beveled_part("GoggleBridge", (0.040, 0.026, 0.018), (0, 0.114, 0.156), mat=mat_gear, parent=head_pivot, bevel=0.004)

    # Iconic CS 1.6 / CS:Source full-coverage PASGT Kevlar helmet wrapping low over ears & nape!
    create_loft(
        "PasgtHelmet",
        [
            (0, -0.032, 0.108, 0.128, 0.128),  # Wide flared PASGT ear/nape skirt
            (0, -0.010, 0.162, 0.136, 0.146),  # Low brow / temple coverage
            (0, -0.004, 0.214, 0.132, 0.142),
            (0, -0.002, 0.258, 0.106, 0.116),
            (0, -0.002, 0.284, 0.054, 0.060),
        ],
        segments=18,
        mat=mat_helmet,
        parent=head_pivot,
        subsurf=1,
    )
    # Forward PASGT visor brim + matte black helmet band
    create_beveled_part("HelmetBrim", (0.168, 0.066, 0.020), (0, 0.112, 0.180), rot=(0.24, 0, 0), mat=mat_helmet, parent=head_pivot, bevel=0.008, taper_top=0.88)
    create_loft(
        "HelmetBand",
        [
            (0, -0.008, 0.172, 0.139, 0.149),
            (0, -0.006, 0.196, 0.138, 0.148),
        ],
        segments=18,
        mat=mat_gear,
        parent=head_pivot,
    )

    build_baggy_cs_legs(root, torso_pivot, mat_pants, mat_gear, mat_gear, with_kneepads=True, with_holster=True)

    if export_glb:
        out_path = os.path.join(ASSETS_DIR, "operator-ct.glb")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_normals=True,
            export_materials="EXPORT",
        )
        print(f"Exported classic CS Counter-Terrorist to {out_path} ({os.path.getsize(out_path)} bytes)")
    return root


def build_terrorist(export_glb=True, root_offset=(0, 0, 0)):
    """
    Classic Counter-Strike Terrorist (CS 1.6 / CS:Source Phoenix Connexion):
    - Properly proportioned rounded head wrapped in matte black knit ski mask (balaclava)
      with curved wrap-around skin eye slit & dark shaded eyes (zero boxy stickers!)
    - Rugged olive-khaki combat jacket with folded collar, rolled sleeves & bare forearms
    - Dark brown-black leather chest X-harness & tall AK-47 magazine pouches
    - Crimson cloth bicep armband on left arm + baggy dusty-slate cargo pants + boots.
    """
    if export_glb:
        clear_scene()

    mat_uniform = make_material("MatUniform", (0.39, 0.35, 0.24, 1.0), roughness=0.82, metallic=0.03)
    mat_pants = make_material("MatPants", (0.31, 0.29, 0.26, 1.0), roughness=0.84, metallic=0.03)
    mat_vest = make_material("MatVest", (0.20, 0.15, 0.11, 1.0), roughness=0.72, metallic=0.08)
    mat_gear = make_material("MatGear", (0.10, 0.10, 0.11, 1.0), roughness=0.78, metallic=0.08)
    mat_skin = make_material("MatSkin", (0.80, 0.60, 0.45, 1.0), roughness=0.72, metallic=0.0)
    mat_eyes = make_material("MatEyes", (0.12, 0.09, 0.08, 1.0), roughness=0.45, metallic=0.05)
    mat_accent = make_material("MatAccent", (0.80, 0.22, 0.12, 1.0), roughness=0.72, metallic=0.04)

    root = create_empty("OperatorRoot", root_offset)

    # --- TORSO PIVOT (waist z = 0.88m) ---
    torso_pivot = create_empty("TorsoPivot", (0, 0, 0.88), parent=root)

    # Classic Phoenix Connexion rugged field jacket
    create_loft(
        "FieldJacket",
        [
            (0, 0.0, -0.04, 0.188, 0.128),
            (0, 0.008, 0.14, 0.188, 0.130),
            (0, 0.014, 0.29, 0.218, 0.144),
            (0, 0.012, 0.43, 0.244, 0.146),
            (0, 0.0, 0.50, 0.206, 0.122),
            (0, -0.004, 0.56, 0.106, 0.092),
        ],
        segments=14,
        mat=mat_uniform,
        parent=torso_pivot,
        subsurf=1,
        flat_front=0.20,
    )

    # Folded jacket collar hugging neck cleanly
    create_loft(
        "JacketCollar",
        [
            (0, -0.002, 0.48, 0.142, 0.130),
            (0, -0.004, 0.545, 0.128, 0.118),
            (0, -0.002, 0.575, 0.112, 0.104),
        ],
        segments=14,
        mat=mat_uniform,
        parent=torso_pivot,
        subsurf=1,
    )

    # Phoenix Connexion chest harness + crossed X leather straps + 3 tall AK-47 mag pouches
    create_loft(
        "ChestRigBand",
        [
            (0, 0.010, 0.11, 0.198, 0.140),
            (0, 0.015, 0.25, 0.212, 0.148),
        ],
        segments=14,
        mat=mat_vest,
        parent=torso_pivot,
        flat_front=0.30,
    )
    for sx in (-1, 1):
        create_beveled_part(
            f"HarnessFront_{sx}",
            (0.054, 0.022, 0.33),
            (sx * 0.095, 0.146, 0.35),
            rot=(0.08, sx * 0.18, 0),
            mat=mat_vest,
            parent=torso_pivot,
            bevel=0.006,
        )
        create_beveled_part(
            f"HarnessBack_{sx}",
            (0.054, 0.022, 0.33),
            (sx * 0.085, -0.142, 0.35),
            rot=(-0.08, sx * -0.18, 0),
            mat=mat_vest,
            parent=torso_pivot,
            bevel=0.006,
        )
        create_beveled_part(
            f"HarnessShoulder_{sx}",
            (0.060, 0.165, 0.038),
            (sx * 0.125, 0.0, 0.492),
            rot=(0.06, sx * 0.30, 0),
            mat=mat_vest,
            parent=torso_pivot,
            bevel=0.008,
        )

    for px in (-0.088, 0.0, 0.088):
        create_beveled_part(f"AkMagPouch_{px:.2f}", (0.058, 0.050, 0.148), (px, 0.164, 0.18), rot=(-0.08, 0, 0), mat=mat_vest, parent=torso_pivot, bevel=0.009)

    # Softly contoured leather ammo belt + hip canvas pouches
    create_loft(
        "AmmoBelt",
        [
            (0, 0.0, -0.03, 0.194, 0.136),
            (0, 0.0, -0.01, 0.202, 0.142),
            (0, 0.0, 0.052, 0.202, 0.142),
            (0, 0.0, 0.068, 0.194, 0.136),
        ],
        segments=14,
        mat=mat_vest,
        parent=torso_pivot,
        flat_front=0.20,
    )
    for sx in (-0.196, 0.196):
        create_beveled_part(f"HipPouch_{sx:.2f}", (0.048, 0.112, 0.108), (sx, 0.0, 0.015), mat=mat_vest, parent=torso_pivot, bevel=0.012)
    create_beveled_part("RearButtPack", (0.21, 0.102, 0.140), (0, -0.165, 0.03), mat=mat_vest, parent=torso_pivot, bevel=0.020)

    # Rounded seamless shoulders + rolled-sleeve upper arms + bare forearms + fingerless gloves
    for side_name, sx in (("L", -1), ("R", 1)):
        create_sphere(f"ShoulderBall_{side_name}", 0.082, (sx * 0.218, -0.005, 0.415), scale=(1.04, 1.0, 1.06), mat=mat_uniform, parent=torso_pivot)

    create_tube(
        "RightUpperSleeve",
        [(0.185, -0.01, 0.42), (0.258, 0.03, 0.34), (0.272, 0.08, 0.24)],
        [(0.072, 0.074), (0.068, 0.070), (0.062, 0.064)],
        segments=12,
        mat=mat_uniform,
        parent=torso_pivot,
    )
    create_tube(
        "RightForearmSkin",
        [(0.272, 0.08, 0.24), (0.21, 0.25, 0.24), (0.145, 0.36, 0.26)],
        [(0.054, 0.056), (0.048, 0.048), (0.038, 0.040)],
        segments=12,
        mat=mat_skin,
        parent=torso_pivot,
    )
    create_beveled_part("RightGlove", (0.062, 0.088, 0.058), (0.145, 0.39, 0.26), rot=(0.14, 0, 0.18), mat=mat_gear, parent=torso_pivot, bevel=0.016)

    create_tube(
        "LeftUpperSleeve",
        [(-0.185, -0.01, 0.42), (-0.255, 0.04, 0.34), (-0.252, 0.12, 0.24)],
        [(0.072, 0.074), (0.068, 0.070), (0.062, 0.064)],
        segments=12,
        mat=mat_uniform,
        parent=torso_pivot,
    )
    # Classic Phoenix crimson-rust cloth armband tied cleanly around left bicep!
    create_tube(
        "LeftArmband",
        [(-0.246, 0.028, 0.362), (-0.258, 0.072, 0.295)],
        [(0.078, 0.080), (0.075, 0.077)],
        segments=12,
        mat=mat_accent,
        parent=torso_pivot,
    )
    create_tube(
        "LeftForearmSkin",
        [(-0.252, 0.12, 0.24), (-0.06, 0.35, 0.24), (0.11, 0.50, 0.26)],
        [(0.054, 0.056), (0.048, 0.048), (0.038, 0.040)],
        segments=12,
        mat=mat_skin,
        parent=torso_pivot,
    )
    create_beveled_part("LeftGlove", (0.062, 0.088, 0.058), (0.12, 0.53, 0.26), rot=(0.10, 0, -0.40), mat=mat_gear, parent=torso_pivot, bevel=0.016)

    # --- HEAD PIVOT (neck base z = 1.43m, natural human head proportions!) ---
    head_pivot = create_empty("HeadPivot", (0, 0, 1.43), parent=root)

    # Sturdy black ski-mask neck tucked inside jacket collar
    create_loft(
        "SkiMaskNeck",
        [
            (0, 0.002, -0.04, 0.084, 0.082),
            (0, 0.008, 0.03, 0.074, 0.074),
            (0, 0.012, 0.075, 0.072, 0.076),
        ],
        segments=14,
        mat=mat_gear,
        parent=head_pivot,
    )

    # Natural rounded human head wrapped in iconic matte black Phoenix ski mask (22cm tall, balanced width!)
    create_loft(
        "SkiMaskHead",
        [
            (0, 0.022, 0.048, 0.062, 0.076),  # Natural chin
            (0, 0.018, 0.095, 0.092, 0.108),  # Jaw / cheeks
            (0, 0.010, 0.155, 0.104, 0.118),  # Cheekbones / brow
            (0, 0.002, 0.214, 0.100, 0.114),  # Upper cranium
            (0, -0.002, 0.256, 0.068, 0.076), # Rounded crown
            (0, -0.002, 0.272, 0.030, 0.034),
        ],
        segments=16,
        mat=mat_gear,
        parent=head_pivot,
        subsurf=1,
    )

    # Curved contoured eye-opening hugging the rounded head + intense shadowed tactical brow & shades!
    build_curved_band("EyeCutoutSkin", 0.140, 0.172, 0.098, 0.116, 52, 128, y_off=0.012, segs=12, mat=mat_skin, parent=head_pivot)
    build_curved_band("MaskBrowRim", 0.168, 0.186, 0.100, 0.121, 48, 132, y_off=0.013, segs=12, mat=mat_gear, parent=head_pivot)
    build_curved_band("MaskCheekRim", 0.128, 0.142, 0.100, 0.120, 50, 130, y_off=0.013, segs=12, mat=mat_gear, parent=head_pivot)
    # Classic CS Phoenix / Leet angled dark tactical sunglasses across eye cutout (instantly badass!)
    build_curved_band("TacticalShades", 0.148, 0.169, 0.113, 0.122, 56, 124, y_off=0.013, segs=10, mat=mat_eyes, parent=head_pivot)

    build_baggy_cs_legs(root, torso_pivot, mat_pants, mat_vest, mat_gear, with_kneepads=False, with_holster=False)

    if export_glb:
        out_path = os.path.join(ASSETS_DIR, "operator-t.glb")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_normals=True,
            export_materials="EXPORT",
        )
        print(f"Exported classic CS Terrorist to {out_path} ({os.path.getsize(out_path)} bytes)")
    return root


def build_fp_carbine():
    """Classic Counter-Strike first-person M4A1-S carbine + connected tactical navy BDU sleeves & gloved hands."""
    clear_scene()

    mat_body = make_material("FpBody", (0.14, 0.16, 0.19, 1.0), roughness=0.44, metallic=0.45)
    mat_steel = make_material("FpSteel", (0.28, 0.31, 0.36, 1.0), roughness=0.34, metallic=0.60)
    mat_accent = make_material("FpAccent", (0.22, 0.72, 0.90, 1.0), roughness=0.25, metallic=0.18, emission=(0.22, 0.72, 0.90, 1.0), emission_strength=0.45)
    mat_sleeve = make_material("FpSleeve", (0.14, 0.24, 0.39, 1.0), roughness=0.78, metallic=0.04)
    mat_glove = make_material("FpGlove", (0.10, 0.11, 0.13, 1.0), roughness=0.68, metallic=0.12)

    root = create_empty("FpCarbineRoot", (0, 0, 0))

    create_beveled_part("UpperReceiver", (0.056, 0.36, 0.058), (0, 0.04, 0.026), mat=mat_body, parent=root, bevel=0.008)
    create_beveled_part("LowerReceiver", (0.052, 0.24, 0.048), (0, 0.02, -0.022), mat=mat_steel, parent=root, bevel=0.007)
    create_beveled_part("TopRail", (0.036, 0.32, 0.014), (0, 0.05, 0.058), mat=mat_steel, parent=root, bevel=0.003)

    # Classic CS M4 front triangle sight post & rear sight
    create_beveled_part("FrontSightBase", (0.024, 0.045, 0.068), (0, 0.44, 0.065), mat=mat_body, parent=root, bevel=0.004, taper_top=0.45)
    create_beveled_part("RearSightBase", (0.044, 0.085, 0.018), (0, -0.02, 0.066), mat=mat_body, parent=root, bevel=0.004)
    for sx in (-0.018, 0.018):
        create_beveled_part(f"RearEar_{sx:.2f}", (0.008, 0.052, 0.042), (sx, -0.02, 0.090), mat=mat_body, parent=root, bevel=0.002)
    create_beveled_part("SightDot", (0.005, 0.004, 0.005), (0, 0.44, 0.092), mat=mat_accent, parent=root, bevel=0.001)

    create_beveled_part("PistolGrip", (0.042, 0.062, 0.13), (0, -0.055, -0.085), rot=(-0.28, 0, 0), mat=mat_glove, parent=root, bevel=0.01)
    create_beveled_part("Magazine", (0.034, 0.066, 0.175), (0, 0.095, -0.112), rot=(0.14, 0, 0), mat=mat_steel, parent=root, bevel=0.007)

    create_cylinder("Handguard", 0.033, 0.25, (0, 0.32, 0.022), rot=(math.pi / 2, 0, 0), vertices=14, mat=mat_body, parent=root)
    create_cylinder("Barrel", 0.014, 0.12, (0, 0.48, 0.022), rot=(math.pi / 2, 0, 0), vertices=10, mat=mat_steel, parent=root)
    create_cylinder("Suppressor", 0.022, 0.26, (0, 0.65, 0.022), rot=(math.pi / 2, 0, 0), vertices=16, mat=mat_body, parent=root)
    create_beveled_part("StockTube", (0.042, 0.22, 0.044), (0, -0.22, 0.01), mat=mat_body, parent=root, bevel=0.01)

    create_tube(
        "FpRightArm",
        [(0.11, -0.34, -0.22), (0.06, -0.18, -0.14), (0.015, -0.065, -0.085)],
        [(0.056, 0.052), (0.048, 0.046), (0.040, 0.038)],
        segments=12,
        mat=mat_sleeve,
        parent=root,
    )
    create_beveled_part("FpRightHand", (0.058, 0.084, 0.068), (0.008, -0.055, -0.082), rot=(-0.22, 0, 0.1), mat=mat_glove, parent=root, bevel=0.016)

    create_tube(
        "FpLeftArm",
        [(-0.22, -0.18, -0.24), (-0.12, 0.06, -0.13), (-0.02, 0.27, -0.03)],
        [(0.056, 0.052), (0.048, 0.046), (0.038, 0.038)],
        segments=12,
        mat=mat_sleeve,
        parent=root,
    )
    create_beveled_part("FpLeftHand", (0.064, 0.088, 0.052), (-0.008, 0.29, -0.018), rot=(0.08, 0, -0.28), mat=mat_glove, parent=root, bevel=0.016)

    out_path = os.path.join(ASSETS_DIR, "fp-carbine.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported classic CS FP M4A1-S to {out_path} ({os.path.getsize(out_path)} bytes)")


def build_fp_ak47():
    """Classic Counter-Strike first-person AK-47 (rich wood furniture + curved banana mag) + gloved hands."""
    clear_scene()

    mat_steel = make_material("FpSteel", (0.16, 0.18, 0.20, 1.0), roughness=0.40, metallic=0.62)
    mat_dark = make_material("FpDark", (0.10, 0.11, 0.13, 1.0), roughness=0.55, metallic=0.35)
    mat_wood = make_material("FpWood", (0.52, 0.26, 0.11, 1.0), roughness=0.62, metallic=0.04)
    mat_sleeve = make_material("FpSleeve", (0.14, 0.24, 0.39, 1.0), roughness=0.78, metallic=0.04)
    mat_glove = make_material("FpGlove", (0.10, 0.11, 0.13, 1.0), roughness=0.68, metallic=0.12)

    root = create_empty("FpAk47Root", (0, 0, 0))

    create_beveled_part("AkReceiver", (0.054, 0.34, 0.068), (0, 0.03, 0.012), mat=mat_steel, parent=root, bevel=0.008)
    create_beveled_part("DustCover", (0.048, 0.28, 0.028), (0, 0.02, 0.050), mat=mat_dark, parent=root, bevel=0.010, taper_top=0.82)

    create_beveled_part("WoodHandguardLow", (0.056, 0.24, 0.048), (0, 0.31, 0.004), mat=mat_wood, parent=root, bevel=0.012)
    create_cylinder("WoodGasTube", 0.022, 0.20, (0, 0.31, 0.044), rot=(math.pi / 2, 0, 0), vertices=12, mat=mat_wood, parent=root)
    create_beveled_part("WoodStock", (0.048, 0.26, 0.082), (0, -0.25, -0.015), rot=(0.14, 0, 0), mat=mat_wood, parent=root, bevel=0.012)
    create_beveled_part("WoodGrip", (0.040, 0.056, 0.125), (0, -0.06, -0.082), rot=(-0.28, 0, 0), mat=mat_wood, parent=root, bevel=0.010)

    create_beveled_part("BananaMagTop", (0.036, 0.068, 0.11), (0, 0.105, -0.075), rot=(0.18, 0, 0), mat=mat_dark, parent=root, bevel=0.007)
    create_beveled_part("BananaMagBot", (0.035, 0.066, 0.11), (0, 0.140, -0.165), rot=(0.46, 0, 0), mat=mat_dark, parent=root, bevel=0.007)

    create_cylinder("AkBarrel", 0.015, 0.32, (0, 0.54, 0.014), rot=(math.pi / 2, 0, 0), vertices=12, mat=mat_steel, parent=root)
    create_cylinder("GasBlockTube", 0.014, 0.14, (0, 0.46, 0.044), rot=(math.pi / 2, 0, 0), vertices=10, mat=mat_steel, parent=root)
    create_beveled_part("FrontSightPost", (0.022, 0.036, 0.062), (0, 0.66, 0.048), mat=mat_steel, parent=root, bevel=0.004, taper_top=0.55)
    create_beveled_part("RearSightBlock", (0.042, 0.065, 0.024), (0, 0.17, 0.064), mat=mat_steel, parent=root, bevel=0.004)

    create_tube(
        "FpRightArm",
        [(0.11, -0.34, -0.22), (0.06, -0.18, -0.14), (0.015, -0.065, -0.085)],
        [(0.056, 0.052), (0.048, 0.046), (0.040, 0.038)],
        segments=12,
        mat=mat_sleeve,
        parent=root,
    )
    create_beveled_part("FpRightHand", (0.058, 0.084, 0.068), (0.008, -0.055, -0.082), rot=(-0.22, 0, 0.1), mat=mat_glove, parent=root, bevel=0.016)

    create_tube(
        "FpLeftArm",
        [(-0.22, -0.18, -0.24), (-0.12, 0.06, -0.13), (-0.02, 0.28, -0.03)],
        [(0.056, 0.052), (0.048, 0.046), (0.038, 0.038)],
        segments=12,
        mat=mat_sleeve,
        parent=root,
    )
    create_beveled_part("FpLeftHand", (0.064, 0.088, 0.052), (-0.008, 0.30, -0.018), rot=(0.08, 0, -0.28), mat=mat_glove, parent=root, bevel=0.016)

    out_path = os.path.join(ASSETS_DIR, "fp-ak47.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported classic CS FP AK-47 to {out_path} ({os.path.getsize(out_path)} bytes)")


def render_lineup_preview(out_png):
    clear_scene()
    ct = build_counter_terrorist(export_glb=False, root_offset=(-0.58, 0, 0))
    ct.rotation_euler = (0, 0, -0.22)
    t = build_terrorist(export_glb=False, root_offset=(0.58, 0, 0))
    t.rotation_euler = (0, 0, 0.22)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 840
    scene.render.filepath = out_png

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector((0.0, 4.15, 1.05))
    direction = Vector((0, 0, 0.90)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"Rendered full-color CT + T lineup preview to {out_png}")


if __name__ == "__main__":
    build_counter_terrorist(export_glb=True)
    build_terrorist(export_glb=True)
    build_fp_carbine()
    build_fp_ak47()
    if PREVIEW_PATH:
        render_lineup_preview(PREVIEW_PATH)
