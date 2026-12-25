"""Stage 1: base body + skeleton + heat weights."""
import bpy,sys
from mathutils import Vector as V
S=sys.argv[-1]; LIFT=.028
bpy.ops.wm.open_mainfile(filepath=S+'/work/body.blend')
body=bpy.data.objects['GEO-body_male_realistic']; body.name='Body'
eyes=[o for o in bpy.data.objects if '.eye.' in o.name]
for o in [body]+eyes:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    o.location.z+=LIFT
    if o is body:
        o.modifiers[0].levels=1; o.modifiers[0].show_viewport=True
        bpy.ops.object.modifier_apply(modifier=o.modifiers[0].name)
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
for i,o in enumerate(eyes): o.name='Eye_'+('L' if '.L' in o.name else 'R')
print('verts',len(body.data.vertices))
L=V((0,0,LIFT))
B=[ # name,parent,head,tail
('Hips',None,(0,.0,.93),(0,.005,1.03)),
('Spine','Hips',(0,.005,1.03),(0,.012,1.17)),
('Chest','Spine',(0,.012,1.17),(0,.03,1.40)),
('Neck','Chest',(0,.03,1.40),(0,-.005,1.505)),
('Head','Neck',(0,-.005,1.505),(0,-.02,1.68)),
('Weapon','Chest',(-.088,-.300,1.322),(-.088,-.45,1.322)),
('Clavicle_L','Chest',(.02,-.02,1.375),(.165,.012,1.345)),
('UpperArm_L','Clavicle_L',(.175,.012,1.325),(.2983,.0019,1.072)),
('ForeArm_L','UpperArm_L',(.2983,.0019,1.072),(.378,-.086,.848)),
('Hand_L','ForeArm_L',(.378,-.086,.848),(.412,-.108,.806)),
('Thigh_L','Hips',(.095,0,.87),(.1298,.0111,.4701)),
('Shin_L','Thigh_L',(.1298,.0111,.4701),(.1735,.0488,.0898)),
('Foot_L','Shin_L',(.1735,.0488,.0898),(.195,-.05,.025)),
('Toe_L','Foot_L',(.195,-.05,.025),(.215,-.11,.02)),
]
F={'Index':[(.405,-.122,.820),(.4196,-.150,.779),(.42,-.1605,.7598),(.418,-.169,.741)],
'Middle':[(.412,-.108,.806),(.4285,-.128,.760),(.4314,-.1379,.735),(.429,-.143,.718)],
'Ring':[(.414,-.090,.800),(.4295,-.1005,.755),(.427,-.107,.7325),(.425,-.115,.713)],
'Pinky':[(.409,-.074,.797),(.4205,-.064,.7615),(.424,-.0625,.740),(.425,-.067,.722)],
'Thumb':[(.378,-.108,.845),(.369,-.135,.8365),(.3697,-.1575,.820),(.374,-.175,.804)]}
for f,p in F.items():
    for i in range(3): B.append((f'{f}{i+1}_L','Hand_L' if i==0 else f'{f}{i}_L',p[i],p[i+1]))
ad=bpy.data.armatures.new('Rig'); rig=bpy.data.objects.new('Rig',ad); bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig; bpy.ops.object.mode_set(mode='EDIT')
def add(n,p,h,t):
    b=ad.edit_bones.new(n); b.head=V(h)+L; b.tail=V(t)+L; b.use_connect=False
    if p: b.parent=ad.edit_bones[p]
for n,p,h,t in B:
    add(n,p,h,t)
    if n.endswith('_L'):
        m=lambda q:(-q[0],q[1],q[2]); s=lambda k:k[:-2]+'_R' if k and k.endswith('_L') else k
        add(s(n),s(p),m(h),m(t))
for b in ad.edit_bones: b.align_roll(V((0,-1,0)) if abs(b.vector.normalized().y)<.9 else V((0,0,1)))
ad.edit_bones['Weapon'].use_deform=False
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active=rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
un=sum(1 for v in body.data.vertices if not v.groups); print('unweighted',un)
bpy.ops.wm.save_as_mainfile(filepath=S+'/work/s1.blend',compress=True)
