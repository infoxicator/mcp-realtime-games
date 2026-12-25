"""Stage 2b: gather the separately simulated garments into one file."""
import bpy,sys
S=sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=S+'/work/s1.blend')
for n in('Pants','ShirtCT','JacketT'):
    with bpy.data.libraries.load(S+f'/work/g_{n}.blend') as (a,b): b.objects=[n]
    bpy.context.collection.objects.link(b.objects[0])
bpy.ops.wm.save_as_mainfile(filepath=S+'/work/s2.blend',compress=True)
