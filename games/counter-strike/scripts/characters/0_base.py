"""Stage 0: take the CC0 male base mesh (Dan Ulrich, Blender Studio) out of the Human Base Meshes bundle."""
import bpy,sys,mathutils
S=sys.argv[-1]
src=[p for p in __import__('glob').glob(S+'/hbm/*/human_base_meshes_bundle.blend')][0]
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(src) as (a,b):
    print([n for n in a.objects if 'male_realistic' in n and 'body' in n], [c for c in a.collections if 'male' in c.lower()])
    b.objects=['GEO-body_male_realistic','GEO-body_male_realistic.eye.L','GEO-body_male_realistic.eye.R']
for o in b.objects:
    bpy.context.collection.objects.link(o); 
    if o.asset_data: print(o.asset_data.license,o.asset_data.author)
bpy.context.view_layer.update()
body=b.objects[0]
dx=body.matrix_world.translation.x
for o in b.objects:
    mw=o.matrix_world.copy(); o.parent=None; mw.translation.x-=dx; o.matrix_world=mw
bpy.context.view_layer.update()
print(body.modifiers[0].type, body.modifiers[0].total_levels, len(body.data.vertices), list(body.data.attributes.keys()), body.matrix_world)
m=body.modifiers[0]; m.levels=min(1,m.total_levels)
for o in b.objects:
    o.parent=None
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=S+'/work/body.blend',compress=True)
