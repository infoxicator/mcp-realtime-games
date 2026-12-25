"""Stage 2: simulate loose clothing over the body so folds are real, not painted."""
import bpy,sys,time,bmesh
from mathutils import Vector as V, noise
S,WHICH=sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=S+'/work/s1.blend')
sc=bpy.context.scene; body=bpy.data.objects['Body']
gi={g.name:g.index for g in body.vertex_groups}
def ss(a,b,x):
    t=max(0,min(1,(x-a)/(b-a))); return t*t*(3-2*t)
def arm_t(p):
    """0 at the shoulder, 1 at the elbow, 2 at the wrist; along the arm."""
    q=V((abs(p.x),p.y,p.z)); sh,el,wr=V((.175,.012,1.353)),V((.2983,.0019,1.10)),V((.378,-.086,.876))
    d1=(el-sh); d2=(wr-el)
    t1=(q-sh).dot(d1)/d1.length_squared; t2=(q-el).dot(d2)/d2.length_squared
    return 1+t2 if t2>0 else min(t1,1)
def isarm(v):
    w=sum(g.weight for g in v.groups if any(k in body.vertex_groups[g.group].name for k in('UpperArm','ForeArm','Hand','Index','Middle','Ring','Pinky','Thumb')))
    return w
armw=[isarm(v) for v in body.data.vertices]
def garment(name,keep,offset,pin,shrink,frames=45,subdiv=0,grav=.6,bend=4.0):
    t0=time.time()
    me=body.data.copy(); o=bpy.data.objects.new(name,me); sc.collection.objects.link(o)
    for g in body.vertex_groups: o.vertex_groups.new(name=g.name)
    a=me.attributes.new('armw','FLOAT','POINT'); a.data.foreach_set('value',armw)
    bm=bmesh.new(); bm.from_mesh(me); lay=bm.verts.layers.float['armw']
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not keep(v.co,v[lay])],context='VERTS')
    # drop stray islands
    seen=set(); isl=[]
    for v in bm.verts:
        if v in seen: continue
        st=[v]; seen.add(v); c=[]
        while st:
            x=st.pop(); c.append(x)
            for e in x.link_edges:
                y=e.other_vert(x)
                if y not in seen: seen.add(y); st.append(y)
        isl.append(c)
    big=max(len(c) for c in isl); bmesh.ops.delete(bm,geom=[v for c in isl if len(c)<big*.2 for v in c],context='VERTS')
    for _ in range(14): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.normal_update()
    nc=[v.co+v.normal*offset(v.co,v[lay]) for v in bm.verts]
    for v,c in zip(bm.verts,nc): v.co=c
    if subdiv: bmesh.ops.subdivide_edges(bm,edges=bm.edges[:],cuts=1,use_grid_fill=True,smooth=.3)
    bm.normal_update()
    for v in bm.verts: v.co+=v.normal*noise.noise(v.co*16)*.005
    bm.to_mesh(me); bm.free()
    pg=o.vertex_groups.new(name='Pin')
    for v in me.vertices:
        w=pin(v.co,me.attributes['armw'].data[v.index].value)
        if w>0: pg.add([v.index],w,'REPLACE')
    for p in me.polygons: p.use_smooth=True
    m=o.modifiers.new('Cloth','CLOTH'); s=m.settings
    s.quality=8; s.mass=.25; s.tension_stiffness=22; s.compression_stiffness=22; s.shear_stiffness=8; s.bending_stiffness=bend
    s.tension_damping=8; s.compression_damping=8; s.air_damping=3
    s.shrink_min=-shrink; s.shrink_max=-shrink; s.vertex_group_mass='Pin'; s.pin_stiffness=1
    s.effector_weights.gravity=grav
    c=m.collision_settings; c.use_collision=True; c.distance_min=.004; c.collision_quality=3; c.use_self_collision=True; c.self_distance_min=.003
    m.point_cache.frame_end=frames; sc.frame_end=frames
    for f in range(1,frames+1): sc.frame_set(f)
    dg=bpy.context.evaluated_depsgraph_get(); new=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
    o.modifiers.clear(); o.data=new
    sm=o.modifiers.new('S','SUBSURF'); sm.levels=1; bpy.context.view_layer.update(); dg=bpy.context.evaluated_depsgraph_get()
    new=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg); o.modifiers.clear(); o.data=new; sc.frame_set(1)
    print(name,len(new.vertices),'verts',round(time.time()-t0,1),'s', [round(x,3) for x in o.dimensions],flush=True)
    return o
bpy.context.view_layer.objects.active=body
for m in list(body.modifiers): m.show_viewport=False
cm=body.modifiers.new('Collision','COLLISION'); body.collision.thickness_outer=.004; body.collision.cloth_friction=12
rig=bpy.data.objects['Rig']
# Trousers: waist to calf, bloused over the boot
if WHICH=='Pants': garment('Pants',lambda p,a: .185<p.z<1.075 and a<.3,
  lambda p,a: .010+.012*ss(1.0,.85,p.z)+.014*ss(.62,.45,p.z)+.010*ss(.42,.32,p.z)-.016*ss(.25,.19,p.z),
  lambda p,a: max(ss(1.03,1.06,p.z),ss(.235,.205,p.z)),.11)
# CT combat shirt: tucked, long sleeves gathered at the cuff
if WHICH=='ShirtCT': garment('ShirtCT',lambda p,a: (p.z>.98 or a>.5) and p.z<1.475 and not(a>.5 and arm_t(p)>1.97),
  lambda p,a: .009+.013*(a>.5)*ss(.1,.5,arm_t(p))*ss(2.0,1.8,arm_t(p))+.008*ss(1.35,1.2,p.z)*(a<.5),
  lambda p,a: max(ss(1.02,.99,p.z)*(a<.5),ss(1.455,1.468,p.z)*(a<.3),(a>.5)*ss(1.88,1.94,arm_t(p))),.07)
# T field jacket: hem hangs over the belt, sleeves pushed up below the elbow
if WHICH=='JacketT': garment('JacketT',lambda p,a: (p.z>.925 or a>.5) and p.z<1.485 and not(a>.5 and arm_t(p)>1.42),
  lambda p,a: .013+.014*(a>.5)*ss(.1,.5,arm_t(p))+.016*ss(1.3,1.1,p.z)*(a<.5)+.012*ss(1.0,.88,p.z)*(a<.5),
  lambda p,a: max(ss(1.46,1.475,p.z)*(a<.3),(a>.5)*ss(1.33,1.39,arm_t(p)),.35*ss(.965,.935,p.z)*(a<.5)),.07,grav=1.0)
bpy.data.libraries.write(S+f'/work/g_{WHICH}.blend',{bpy.data.objects[WHICH]},compress=True)
