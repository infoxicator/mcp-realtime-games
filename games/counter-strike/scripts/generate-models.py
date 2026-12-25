"""
Generates sculpted, stylized low-poly tactical FPS character (`operator.glb`) and
tactical rifle (`rifle.glb`) meshes using Blender (bpy + bmesh + Bevel + Smooth/Auto-smooth).

Design language: stylized tactical FPS (CS2 / Valorant proportions) — crisp athletic V-tapered
silhouette, sculpted limbs, contoured FAST helmet with panoramic visor, beveled plate carrier,
angled knee pads, combat boots, and ergonomic hands — ZERO boxy blocks and ZERO balloon spheres.

Coordinate convention:
- Blender +Z = Three.js +Y (Up)
- Blender +Y = Three.js -Z (Forward)
- Blender +X = Three.js +X (Right)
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


def make_material(name, rgba, roughness=0.6, metallic=0.1, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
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
    """
    Organic lofted mesh along Z. Each ring is (cx, cy, cz, rx, ry).
    flat_front > 0 subtly flattens the front/back chest/plate contour for crisp tactical form.
    """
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


def create_tube(name, points, radii, segments=12, mat=None, parent=None):
    """Smooth anatomically tapered tube along a 3D curve."""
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
    shade_smooth(obj)
    return obj


def create_beveled_part(name, size, loc, rot=(0, 0, 0), mat=None, parent=None, bevel=0.014, taper_top=1.0):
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


def build_curved_plate(name, z_bot, z_top, r_in, r_out, angle_deg_start, angle_deg_end, y_off=0.0, segs=10, mat=None, parent=None):
    """Curved wrap-around armor shell / visor / strap segment."""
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


def build_operator():
    clear_scene()

    mat_uniform = make_material("MatUniform", (0.16, 0.29, 0.45, 1.0), roughness=0.76, metallic=0.05)
    mat_vest = make_material("MatVest", (0.11, 0.17, 0.27, 1.0), roughness=0.58, metallic=0.14)
    mat_gear = make_material("MatGear", (0.14, 0.17, 0.21, 1.0), roughness=0.52, metallic=0.22)
    mat_accent = make_material(
        "MatAccent",
        (0.13, 0.83, 0.93, 1.0),
        roughness=0.22,
        metallic=0.25,
        emission=(0.13, 0.83, 0.93, 1.0),
        emission_strength=0.7,
    )
    mat_skin = make_material("MatSkin", (0.83, 0.65, 0.51, 1.0), roughness=0.72, metallic=0.0)

    root = create_empty("OperatorRoot", (0, 0, 0))

    # --- TORSO PIVOT (waist z = 0.88m) ---
    torso_pivot = create_empty("TorsoPivot", (0, 0, 0.88), parent=root)

    # Athletic V-tapered tactical jacket flowing continuously from pelvis -> waist -> broad chest -> sloped traps
    create_loft(
        "TorsoBody",
        [
            (0, 0.0, -0.10, 0.155, 0.105),
            (0, 0.0, -0.02, 0.178, 0.122),
            (0, 0.005, 0.10, 0.168, 0.116),
            (0, 0.015, 0.24, 0.205, 0.138),
            (0, 0.012, 0.40, 0.245, 0.145),
            (0, 0.0, 0.50, 0.215, 0.126),
            (0, -0.004, 0.57, 0.102, 0.088),
        ],
        segments=16,
        mat=mat_uniform,
        parent=torso_pivot,
        subsurf=1,
        flat_front=0.22,
    )

    # Contoured snug ballistic plate carrier (angled hexagon feel, sits flush on chest!)
    create_loft(
        "PlateCarrier",
        [
            (0, 0.008, 0.12, 0.184, 0.132),
            (0, 0.018, 0.24, 0.214, 0.152),
            (0, 0.016, 0.39, 0.218, 0.152),
            (0, 0.006, 0.48, 0.165, 0.132),
        ],
        segments=16,
        mat=mat_vest,
        parent=torso_pivot,
        subsurf=1,
        flat_front=0.35,
    )

    # Sleek tapered shoulder straps + low-profile chest mags
    for sx in (-0.105, 0.105):
        create_beveled_part(f"Strap_{sx:.2f}", (0.062, 0.16, 0.10), (sx, 0.01, 0.49), rot=(0.12, sx * 0.9, 0), mat=mat_gear, parent=torso_pivot, bevel=0.012)
    for px in (-0.075, 0.0, 0.075):
        create_beveled_part(f"MagPouch_{px:.2f}", (0.058, 0.044, 0.105), (px, 0.155, 0.19), rot=(-0.05, 0, 0), mat=mat_gear, parent=torso_pivot, bevel=0.01)

    # Sleek contoured low-profile tactical backpack (beveled ergonomic wedge, not a ball or cube)
    create_beveled_part("TacticalPack", (0.24, 0.10, 0.32), (0, -0.175, 0.31), rot=(0.06, 0, 0), mat=mat_gear, parent=torso_pivot, bevel=0.032, taper_top=0.82)
    create_beveled_part("RadioWhip", (0.012, 0.012, 0.24), (0.09, -0.19, 0.56), rot=(-0.14, 0.08, 0), mat=mat_gear, parent=torso_pivot, bevel=0.003)

    # Sleek tactical waist belt + slim beveled side pouches (no round balloons!)
    create_loft(
        "TacticalBelt",
        [
            (0, 0.0, -0.02, 0.186, 0.132),
            (0, 0.0, 0.055, 0.186, 0.132),
        ],
        segments=16,
        mat=mat_gear,
        parent=torso_pivot,
        flat_front=0.22,
    )
    for sx in (-0.195, 0.195):
        create_beveled_part(f"SideHolster_{sx:.2f}", (0.045, 0.10, 0.11), (sx, 0.0, 0.01), mat=mat_gear, parent=torso_pivot, bevel=0.012)

    # Sloped contoured shoulder armor caps + sleek glowing team accent chevron strips!
    for side_name, sx in (("L", -1), ("R", 1)):
        create_beveled_part(
            f"DeltoidPad_{side_name}",
            (0.068, 0.145, 0.155),
            (sx * 0.245, 0.0, 0.39),
            rot=(0.0, sx * -0.22, 0.0),
            mat=mat_vest,
            parent=torso_pivot,
            bevel=0.024,
            taper_top=0.82,
        )
        create_beveled_part(
            f"TeamChevron_{side_name}",
            (0.022, 0.125, 0.032),
            (sx * 0.275, 0.005, 0.375),
            rot=(0.0, sx * -0.22, 0.0),
            mat=mat_accent,
            parent=torso_pivot,
            bevel=0.006,
        )

    # Sculpted anatomical arms in natural two-handed rifle grip (tapered biceps -> elbows -> forearms -> ergonomic gloved hands!)
    create_tube(
        "RightArm",
        [(0.22, -0.01, 0.43), (0.27, 0.06, 0.24), (0.21, 0.25, 0.24), (0.15, 0.35, 0.26)],
        [(0.064, 0.068), (0.056, 0.058), (0.052, 0.052), (0.04, 0.042)],
        segments=12,
        mat=mat_uniform,
        parent=torso_pivot,
    )
    create_beveled_part("RightGlove", (0.062, 0.088, 0.058), (0.15, 0.38, 0.26), rot=(0.15, 0, 0.18), mat=mat_gear, parent=torso_pivot, bevel=0.016)

    create_tube(
        "LeftArm",
        [(-0.22, -0.01, 0.43), (-0.25, 0.11, 0.23), (-0.06, 0.35, 0.24), (0.11, 0.49, 0.26)],
        [(0.064, 0.068), (0.056, 0.058), (0.052, 0.052), (0.04, 0.042)],
        segments=12,
        mat=mat_uniform,
        parent=torso_pivot,
    )
    create_beveled_part("LeftGlove", (0.062, 0.088, 0.058), (0.12, 0.52, 0.26), rot=(0.1, 0, -0.4), mat=mat_gear, parent=torso_pivot, bevel=0.016)

    # --- HEAD PIVOT (neck base z = 1.45m) ---
    head_pivot = create_empty("HeadPivot", (0, 0, 1.45), parent=root)

    # Neck + tactical balaclava + sculpted scarf collar
    create_loft(
        "TacticalCollar",
        [
            (0, 0.005, -0.04, 0.125, 0.115),
            (0, 0.012, 0.01, 0.118, 0.112),
            (0, 0.005, 0.055, 0.082, 0.078),
        ],
        segments=16,
        mat=mat_vest,
        parent=head_pivot,
        subsurf=1,
    )

    # Contoured human head & angular jawline
    create_loft(
        "HeadSculpt",
        [
            (0, 0.026, 0.04, 0.054, 0.064),
            (0, 0.016, 0.088, 0.086, 0.102),
            (0, 0.005, 0.155, 0.098, 0.116),
            (0, 0.0, 0.22, 0.095, 0.112),
            (0, -0.005, 0.262, 0.066, 0.076),
        ],
        segments=16,
        mat=mat_skin,
        parent=head_pivot,
        subsurf=1,
    )

    # Contoured tactical half-face respirator/balaclava mask hugging jaw
    create_loft(
        "FaceMask",
        [
            (0, 0.032, 0.044, 0.062, 0.072),
            (0, 0.024, 0.092, 0.092, 0.108),
            (0, 0.015, 0.132, 0.095, 0.112),
        ],
        segments=16,
        mat=mat_gear,
        parent=head_pivot,
        subsurf=1,
    )

    # Sculpted high-cut FAST tactical ballistic helmet with curved nape & angled brow
    create_loft(
        "FastHelmet",
        [
            (0, -0.028, 0.13, 0.108, 0.122),
            (0, -0.008, 0.175, 0.120, 0.138),
            (0, -0.004, 0.228, 0.118, 0.136),
            (0, -0.004, 0.272, 0.092, 0.105),
            (0, -0.004, 0.296, 0.042, 0.048),
        ],
        segments=18,
        mat=mat_gear,
        parent=head_pivot,
        subsurf=1,
    )

    # Front NVG helmet shroud + sleek wraparound ballistic visor
    create_beveled_part("NvgShroud", (0.046, 0.032, 0.046), (0, 0.128, 0.222), rot=(0.24, 0, 0), mat=mat_vest, parent=head_pivot, bevel=0.008)
    build_curved_plate("Visor", 0.132, 0.184, 0.104, 0.118, 32, 148, y_off=0.014, segs=12, mat=mat_accent, parent=head_pivot)

    # Low-profile angled ear-pro comms cups
    for sx in (-0.112, 0.112):
        create_beveled_part(f"EarPro_{sx:.2f}", (0.036, 0.076, 0.092), (sx, -0.006, 0.138), mat=mat_gear, parent=head_pivot, bevel=0.014)

    # --- ORGANIC ATHLETIC LEGS (hip pivot z = 0.84m) ---
    for side_name, sx in (("Left", -0.108), ("Right", 0.108)):
        leg_pivot = create_empty(f"{side_name}LegPivot", (sx, 0, 0.84), parent=root)

        # Tapered athletic trouser leg (quad -> knee -> calf -> bloused boot cuff)
        create_loft(
            f"{side_name}LegMesh",
            [
                (0, 0.0, 0.04, 0.098, 0.102),
                (0, 0.008, -0.16, 0.092, 0.098),
                (0, 0.010, -0.35, 0.076, 0.082),
                (0, -0.010, -0.51, 0.078, 0.086),
                (0, -0.004, -0.68, 0.062, 0.068),
            ],
            segments=14,
            mat=mat_uniform,
            parent=leg_pivot,
            subsurf=1,
        )

        # Angled tactical knee pad cap (sleek beveled shield, not a round sphere)
        create_beveled_part(f"{side_name}KneePad", (0.105, 0.048, 0.115), (0, 0.072, -0.36), rot=(0.08, 0, 0), mat=mat_gear, parent=leg_pivot, bevel=0.018, taper_top=0.88)

        # Sculpted tactical combat boot (angled boot shaft + arched vamp + flat treaded sole!)
        create_loft(
            f"{side_name}BootShaft",
            [
                (0, 0.008, -0.78, 0.068, 0.095),
                (0, 0.0, -0.66, 0.062, 0.072),
            ],
            segments=14,
            mat=mat_gear,
            parent=leg_pivot,
        )
        create_beveled_part(f"{side_name}BootFoot", (0.125, 0.255, 0.095), (0, 0.048, -0.792), rot=(0.04, 0, 0), mat=mat_gear, parent=leg_pivot, bevel=0.024, taper_top=0.84)

    out_path = os.path.join(ASSETS_DIR, "operator.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"Exported Blender sculpted operator to {out_path} ({os.path.getsize(out_path)} bytes)")

    if PREVIEW_PATH:
        render_preview(PREVIEW_PATH)


def render_preview(out_png):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    scene.render.filepath = out_png

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector((1.7, 2.7, 1.15))
    direction = Vector((0, 0, 0.92)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"Rendered Blender preview to {out_png}")


if __name__ == "__main__":
    build_operator()
