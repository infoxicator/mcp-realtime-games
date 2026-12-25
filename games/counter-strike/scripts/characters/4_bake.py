"""Stage 4: low-poly game mesh, one atlas, colour/normal/roughness baked from the dressed high-poly."""
import bpy,sys,math,bmesh,time
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree
import random
S,TEAM=sys.argv[-2:]; CT=TEAM=='ct'; G=.46; SIZE=2048; t0=time.time()
def log(*a): print(f'[{time.time()-t0:5.1f}s]',TEAM,*a,flush=True)
bpy.ops.wm.open_mainfile(filepath=S+f'/work/s3_{TEAM}.blend')
sc=bpy.context.scene; hi=[o for o in bpy.data.objects if o.type=='MESH']; rig=bpy.data.objects['Rig']
with bpy.data.libraries.load(S+'/work/s1.blend') as (a,b): b.objects=['Body']
body=b.objects[0]; sc.collection.objects.link(body); body.modifiers.clear(); body.parent=None
def act(*os):
    bpy.ops.object.select_all(action='DESELECT')
    for o in os: o.select_set(True)
    bpy.context.view_layer.objects.active=os[-1]
def join(os,name):
    act(*os); bpy.ops.object.join(); o=bpy.context.view_layer.objects.active; o.name=name; return o
# ---------- procedural surface materials
def material(kind,col=None):
    m=bpy.data.materials.new('B_'+kind+(col or '')); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); N=nt.nodes.new; L=nt.links.new
    def node(t,**kw):
        n=N(t)
        for k,v in kw.items():
            if k.startswith('i_'): n.inputs[k[2:].replace('_',' ')].default_value=v
            else: setattr(n,k,v)
        return n
    pos=node('ShaderNodeAttribute',attribute_name='opos').outputs['Vector']
    def noise(scale,detail=3,dist=0,vec=pos,rough=.5):
        n=node('ShaderNodeTexNoise',i_Scale=scale,i_Detail=detail,i_Distortion=dist,i_Roughness=rough); L(vec,n.inputs['Vector']); return n.outputs['Fac' if 'Fac' in n.outputs else 0]
    def math_(op,a,b=None,clamp=False):
        n=node('ShaderNodeMath',operation=op,use_clamp=clamp)
        for i,x in enumerate((a,b)):
            if x is None: continue
            if isinstance(x,(int,float)): n.inputs[i].default_value=x
            else: L(x,n.inputs[i])
        return n.outputs[0]
    def ramp(f,a,b_): # smoothstep-ish
        n=node('ShaderNodeMapRange',clamp=True,interpolation_type='SMOOTHSTEP'); L(f,n.inputs['Value']); n.inputs['From Min'].default_value=a; n.inputs['From Max'].default_value=b_; return n.outputs['Result']
    def mix(f,a,b_,mode='MIX'):
        n=node('ShaderNodeMix',data_type='RGBA',blend_type=mode); 
        fi,ai,bi=n.inputs[0],n.inputs[6],n.inputs[7]
        if isinstance(f,(int,float)): fi.default_value=f
        else: L(f,fi)
        for s_,x in((ai,a),(bi,b_)):
            if isinstance(x,tuple): s_.default_value=(*x,1)
            else: L(x,s_)
        return n.outputs[2]
    def grey(f):
        n=node('ShaderNodeCombineColor'); [L(f,n.inputs[i]) for i in range(3)]; return n.outputs[0]
    sep=node('ShaderNodeSeparateXYZ'); L(pos,sep.inputs[0]); X,Y,Z=sep.outputs
    ao=node('ShaderNodeAttribute',attribute_name='AO').outputs['Color']; aof=node('ShaderNodeSeparateColor'); L(ao,aof.inputs[0]); aof=aof.outputs[0]
    edge=ramp(node('ShaderNodeNewGeometry').outputs['Pointiness'],.505,.56); cav=ramp(node('ShaderNodeNewGeometry').outputs['Pointiness'],.50,.44)
    def camo(c1,c2,c3,c4,sc_=9):
        a=ramp(noise(sc_,2,1.1),.50,.515); b=ramp(noise(sc_*1.35,2,1.6),.56,.575); c=ramp(noise(sc_*2.1,2,1.2),.62,.632)
        return mix(c,mix(b,mix(a,c1,c2),c3),c4)
    # weave via two crossed waves
    def weave(freq):
        w=[]
        for d in('X','Z'):
            n=node('ShaderNodeTexWave',wave_type='BANDS',bands_direction=d,i_Scale=freq,i_Distortion=.6); L(pos,n.inputs['Vector']); w.append(n.outputs['Fac'])
        return math_('MULTIPLY',w[0],w[1])
    dust=(.34,.28,.19); r=.85; bump=None; bs=.0
    if kind in('camo','pants'):
        if CT: base=camo((.062,.082,.125),(.040,.055,.088),(.095,.118,.160),(.020,.026,.040),8.5)
        elif kind=='pants': base=mix(ramp(noise(7,4),.40,.62),(.215,.185,.130),(.168,.145,.102))
        else: base=camo((.112,.114,.058),(.078,.084,.042),(.150,.138,.080),(.044,.044,.028),7.5)
        base=mix(ramp(noise(26,5),.35,.7),base,mix(1.0,base,(.80,.80,.80),'MULTIPLY'))
        base=mix(math_('MULTIPLY',weave(190),.22),base,(.0,.0,.0))
        # sun-faded ridges, darker creases, dust low on the leg
        base=mix(math_('MULTIPLY',edge,.30),base,mix(1.0,base,(.20,.20,.19),'SCREEN')); 
        d=math_('MULTIPLY',ramp(Z,.62,.20),ramp(noise(13,6),.30,.80)); base=mix(math_('MULTIPLY',d,.42),base,dust); r=.93
        bump=weave(190); bs=.10
    elif kind in('nylon','canvas','vest','cloth'):
        c={'nylon':(.046,.050,.052),'vest':(.058,.064,.068),'canvas':(.165,.128,.072),'cloth':tuple(((int(col[i:i+2],16)/255)**2.2) for i in(1,3,5)) if col else (.2,.03,.02)}[kind]
        if kind=='nylon' and not CT: c=(.12,.10,.06)
        base=mix(ramp(noise(30,5),.35,.70),c,tuple(x*.68 for x in c)); base=mix(math_('MULTIPLY',edge,.55),base,tuple(min(1,x*2.1+.03) for x in c)); base=mix(math_('MULTIPLY',weave(150),.30),base,(0,0,0))
        base=mix(math_('MULTIPLY',ramp(noise(9,5),.52,.80),.22),base,dust); r=.88; bump=weave(150); bs=.22
    elif kind=='knit':
        w=node('ShaderNodeTexWave',wave_type='BANDS',bands_direction='X',i_Scale=95,i_Distortion=1.2); L(pos,w.inputs['Vector']); f=w.outputs['Fac']
        base=mix(f,(.013,.013,.014),(.036,.036,.038)); base=mix(math_('MULTIPLY',ramp(noise(40,5),.45,.8),.35),base,(.075,.072,.068)); r=.96; bump=f; bs=.35
    elif kind=='skin':
        base=mix(ramp(noise(28,4),.35,.68),(.42,.235,.150),(.335,.175,.108)); base=mix(math_('MULTIPLY',ramp(noise(160,2),.52,.7),.18),base,(.25,.10,.06)); r=.55
        # shaded sockets and brow
        if True:
            b_=math_('MULTIPLY',ramp(Z,1.6135,1.6185),ramp(Z,1.6255,1.6215)); ax=math_('ABSOLUTE',X); b_=math_('MULTIPLY',b_,math_('MULTIPLY',ramp(ax,.013,.019),ramp(ax,.052,.044)))
            fr=ramp(Y,-.10,-.115); hair=ramp(noise(300,2,.4),.18,.55); base=mix(math_('MULTIPLY',math_('MULTIPLY',b_,fr),math_('MULTIPLY',hair,.88)),base,(.030,.018,.012))
    elif kind=='eye':
        dx=math_('SUBTRACT',math_('ABSOLUTE',X),.0329); dz=math_('SUBTRACT',Z,1.6012); d=math_('SQRT',math_('ADD',math_('MULTIPLY',dx,dx),math_('MULTIPLY',dz,dz)))
        base=mix(ramp(d,.0066,.0056),(.56,.50,.46),(.115,.065,.034)); base=mix(ramp(d,.0032,.0026),base,(.004,.004,.004)); r=.22
    elif kind=='glove':
        base=mix(ramp(noise(36,5),.35,.7),(.034,.034,.036),(.020,.020,.021)); base=mix(math_('MULTIPLY',edge,.5),base,(.10,.095,.085)); r=.78; bump=noise(300,2); bs=.2
    elif kind=='leather':
        base=mix(ramp(noise(22,5),.35,.7),(.030,.026,.022),(.017,.015,.013)); base=mix(math_('MULTIPLY',edge,.55),base,(.115,.095,.070)); d=math_('MULTIPLY',ramp(Z,.16,.02),ramp(noise(26,6),.30,.80)); base=mix(math_('MULTIPLY',d,.42),base,dust); r=.55; bump=noise(150,3); bs=.12
    elif kind=='rubber':
        base=mix(ramp(noise(40,4),.35,.7),(.026,.027,.029),(.016,.017,.018)); base=mix(math_('MULTIPLY',edge,.55),base,(.085,.085,.085)); base=mix(math_('MULTIPLY',math_('MULTIPLY',ramp(Z,.035,.0),ramp(noise(30,4),.3,.6)),.7),base,dust); r=.62
    elif kind=='metal':
        base=mix(ramp(noise(50,4),.35,.7),(.040,.041,.045),(.022,.023,.026)); base=mix(math_('MULTIPLY',edge,.6),base,(.20,.20,.21)); r=.42
    elif kind=='cord': base=mix(noise(200),(.05,.045,.036),(.10,.09,.07)); r=.9
    elif kind=='helmet':
        base=camo((.060,.074,.098),(.040,.050,.070),(.086,.100,.124),(.022,.027,.038),11); base=mix(math_('MULTIPLY',ramp(noise(34,6),.50,.75),.35),base,(.16,.16,.15)); base=mix(math_('MULTIPLY',weave(170),.2),base,(0,0,0)); r=.8; bump=noise(48,3); bs=.25
    elif kind=='lens':
        base=mix(ramp(Z,1.672,1.694),(.006,.007,.009),(.075,.070,.055)); r=.12
    # bake occlusion and a soft overhead light into the colour: the classic GoldSrc/Source look
    shade=math_('ADD',math_('MULTIPLY',math_('POWER',aof,1.25),.86),.14) if kind not in('eye','lens') else math_('ADD',math_('MULTIPLY',aof,.5),.5)
    base=mix(1.0,base,grey(shade),'MULTIPLY'); base=mix(math_('MULTIPLY',cav,.28),base,(0,0,0))
    em=node('ShaderNodeEmission'); L(base,em.inputs[0]); em.name='COL'
    er=node('ShaderNodeEmission'); er.inputs[0].default_value=(r,r,r,1); er.name='RGH'
    bs_=node('ShaderNodeBsdfDiffuse'); bs_.name='NRM'
    if bump is not None:
        b=node('ShaderNodeBump',i_Strength=bs,i_Distance=.0016); L(bump,b.inputs['Height']); L(b.outputs[0],bs_.inputs['Normal'])
    out=node('ShaderNodeOutputMaterial'); out.name='OUT'; return m
cache={}
for i,o in enumerate(hi):
    k=(o['mat'],o.get('col')); cache.setdefault(k,material(*k)); o.data.materials.clear(); o.data.materials.append(cache[k])
    for a in [a.name for a in o.data.attributes if a.name in('armw','opos','pid')]: o.data.attributes.remove(o.data.attributes[a])
# ---------- low poly
lows=[]
bpy.context.view_layer.update()
for i,o in enumerate(hi):
    act(o); l=o.copy(); l.data=o.data.copy(); l.name='L_'+o.name; sc.collection.objects.link(l)
    bm=bmesh.new(); bm.from_mesh(l.data); rim=[v.index for v in bm.verts if v.is_boundary]; bm.free()
    m=l.modifiers.new('d','DECIMATE')
    if rim and l['mat'] in('knit','camo','pants'):
        g=l.vertex_groups.new(name='Rim'); g.add(range(len(l.data.vertices)),1,'REPLACE'); g.add(rim,.12 if l['mat']=='knit' else .5,'REPLACE'); m.vertex_group='Rim'; m.vertex_group_factor=1
    if False: pass
    m=m; n=len(l.data.polygons); m.ratio=max(min(1,o['low']*G),min(1,20/max(1,n)))
    act(l); bpy.ops.object.modifier_apply(modifier='d'); lows.append(l)
log('low tris',sum(sum(len(p.vertices)-2 for p in l.data.polygons) for l in lows))
# drop faces nobody can ever see
vs=[];fs=[]
for l in lows:
    b=len(vs); vs+=[v.co.copy() for v in l.data.vertices]; fs+=[[b+k for k in p.vertices] for p in l.data.polygons]
T=BVHTree.FromPolygons(vs,fs); random.seed(3); dirs=[]
while len(dirs)<70:
    d=V([random.gauss(0,1) for _ in range(3)]).normalized(); dirs.append(d)
for l in lows:
    bm=bmesh.new(); bm.from_mesh(l.data); kill=[]
    for f in bm.faces:
        if l.name.endswith(('Eye_L','Eye_R')) : 
            if f.normal.y>-.1: kill.append(f)
            continue
        cen=f.calc_center_median(); seen=0
        for c in [cen]+[cen.lerp(v.co,.8) for v in f.verts]:
            c=c+f.normal*.0012
            for d in dirs:
                if d.dot(f.normal)>.08 and T.ray_cast(c,d,.6)[0] is None: seen=1; break
            if seen: break
        if not seen: kill.append(f)
    ks=set(kill); kill=[f for f in kill if all(g in ks for v in f.verts for g in v.link_faces)] if 'Eye' not in l.name else kill
    if len(kill)==len(bm.faces): kill=kill[1:]
    bmesh.ops.delete(bm,geom=kill,context='FACES'); bmesh.ops.triangulate(bm,faces=bm.faces[:]); bm.to_mesh(l.data); bm.free()
log('after hidden-face removal',sum(len(l.data.polygons) for l in lows))
# weights
bones=[b.name for b in rig.data.bones if b.use_deform]; ARM=('UpperArm','ForeArm','Hand','Clavicle','Index','Middle','Ring','Pinky','Thumb')
for l in lows:
    bind=l['bind']
    if bind!='body' or not l.vertex_groups:
        l.vertex_groups.clear()
        if bind!='body': l.vertex_groups.new(name=bind).add(range(len(l.data.vertices)),1,'REPLACE')
        else:
            for b_ in bones: l.vertex_groups.new(name=b_)
            m=l.modifiers.new('t','DATA_TRANSFER'); m.object=body; m.use_vert_data=True; m.data_types_verts={'VGROUP_WEIGHTS'}; m.vert_mapping='POLYINTERP_NEAREST'
            act(l); bpy.ops.object.modifier_apply(modifier='t')
            if l['mat'] in('vest','canvas','nylon') and max(v.co.z for v in l.data.vertices)>1.09 and 'Glove' not in l.name:
                names={g.index:g.name for g in l.vertex_groups}; ch=l.vertex_groups['Chest']
                for v in l.data.vertices:
                    w=0
                    for g in list(v.groups):
                        if names[g.group].startswith(ARM): w+=g.weight*(.65 if names[g.group].startswith('Clav') and 'Shoulder' in l.name else 1); l.vertex_groups[g.group].remove([v.index]) if 'Shoulder' not in l.name or not names[g.group].startswith('Clav') else None
                    if w>0: ch.add([v.index],w,'ADD')
    xs=[v.co.x for v in l.data.vertices]
    if xs and l['mat'] not in('camo','pants','knit') and (min(xs)>.015 or max(xs)<-.015): # gear on one limb never follows the other
        bad='_R' if min(xs)>0 else '_L'
        for g in list(l.vertex_groups):
            if g.name.endswith(bad): l.vertex_groups.remove(g)
    for q in('Pin','Rim'):
        if q in l.vertex_groups: l.vertex_groups.remove(l.vertex_groups[q])
log('weights')
# UVs: garments keep the body's hand-made seams, gear gets projected
for l in lows:
    act(l)
    if not l.data.uv_layers or l.data.uv_layers.active is None or l.name.startswith(('L_Boot',)):
        while l.data.uv_layers: l.data.uv_layers.remove(l.data.uv_layers[0])
        l.data.uv_layers.new(name='UVMap'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.01); bpy.ops.object.mode_set(mode='OBJECT')
    else:
        while len(l.data.uv_layers)>1: l.data.uv_layers.remove(l.data.uv_layers[-1])
    l.data.uv_layers[0].name='UVMap'
# explode so neighbouring pieces never bleed into each other
off=[V(((i%14)*2.2,(i//14)*2.2,0)) for i in range(len(hi))]
for o in hi:
    a=o.data.attributes.new('opos','FLOAT_VECTOR','POINT'); a.data.foreach_set('vector',[c for v in o.data.vertices for c in v.co])
bpy.context.view_layer.update(); idx={}
for i,(o,l) in enumerate(zip(hi,lows)):
    l.data.attributes.new('pid','INT','POINT').data.foreach_set('value',[i]*len(l.data.vertices)); o.data.attributes.new('pid','INT','POINT').data.foreach_set('value',[i]*len(o.data.vertices))
    f=l.data.attributes.new('uvs','FLOAT','FACE'); f.data.foreach_set('value',[l['uvs']]*len(l.data.polygons))
    for u in list(o.data.uv_layers): o.data.uv_layers.remove(u)
bpy.data.objects.remove(body)
low=join(lows,'Operator'); high=join(hi,'High')
sc.render.engine='CYCLES'; cy=sc.cycles
pr=bpy.context.preferences.addons['cycles'].preferences
try:
    pr.compute_device_type='METAL'; pr.get_devices(); [setattr(d,'use',d.type=='METAL') for d in pr.devices]; cy.device='GPU'
except Exception as e: log('cpu',e)
low.hide_render=True; high.data.color_attributes.new('AO','FLOAT_COLOR','POINT'); high.data.color_attributes.active_color=high.data.color_attributes['AO']
sc.world=sc.world or bpy.data.worlds.new('w'); sc.world.light_settings.distance=.22
cy.samples=48; act(high); bpy.ops.object.bake(type='AO',target='VERTEX_COLORS'); log('ao')
low.hide_render=False
for o in(low,high):
    p=o.data.attributes['pid'].data
    for v in o.data.vertices: v.co+=off[p[v.index].value]
# pack: even texel density, then favour faces, gloves and sleeves
act(low); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
uv=low.data.uv_layers['UVMap'].data; us=low.data.attributes['uvs'].data
for p in low.data.polygons:
    k=us[p.index].value
    if k!=1:
        for li in p.loop_indices: uv[li].uv*=k
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True,margin=.0022,shape_method='CONCAVE' if len(low.data.polygons)<9000 else 'AABB'); bpy.ops.object.mode_set(mode='OBJECT'); log('packed')
for p in low.data.polygons: p.use_smooth=True
mat=bpy.data.materials.new('Operator'); mat.use_nodes=True; nt=mat.node_tree; low.data.materials.clear(); low.data.materials.append(mat)
for p in low.data.polygons: p.material_index=0
tex=nt.nodes.new('ShaderNodeTexImage'); nt.nodes.active=tex
sc.render.bake.use_selected_to_active=True; sc.render.bake.cage_extrusion=.010; sc.render.bake.max_ray_distance=.030; sc.render.bake.margin=6
def bake(kind,typ,size,samples):
    img=bpy.data.images.new(kind,size,size,alpha=False,float_buffer=False); img.colorspace_settings.name='sRGB' if kind=='COL' else 'Non-Color'
    for m in cache.values():
        n=m.node_tree; o_=n.nodes['OUT']; n.links.new(n.nodes[kind].outputs[0],o_.inputs[0])
    tex.image=img; cy.samples=samples; bpy.ops.object.select_all(action='DESELECT'); high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active=low
    bpy.ops.object.bake(type=typ); img.filepath_raw=S+f'/work/{TEAM}_{kind}.png'; img.file_format='PNG'; img.save(); img.pack(); log('baked',kind); return img
c=bake('COL','EMIT',SIZE,8); n=bake('NRM','NORMAL',SIZE,6); r=bake('RGH','EMIT',512,2)
p=low.data.attributes['pid'].data
for v in low.data.vertices: v.co-=off[p[v.index].value]
for a in('pid','uvs'): low.data.attributes.remove(low.data.attributes[a])
bpy.data.objects.remove(high)
b=nt.nodes['Principled BSDF']; tex.image=c; nt.links.new(tex.outputs[0],b.inputs['Base Color'])
t2=nt.nodes.new('ShaderNodeTexImage'); t2.image=n; nm=nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t2.outputs[0],nm.inputs[1]); nt.links.new(nm.outputs[0],b.inputs['Normal'])
t3=nt.nodes.new('ShaderNodeTexImage'); t3.image=r; nt.links.new(t3.outputs[0],b.inputs['Roughness'])
act(low); bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL',limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL',lock_active=False)
low.parent=rig; m=low.modifiers.new('Armature','ARMATURE'); m.object=rig
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=S+f'/work/s4_{TEAM}.blend',compress=True); log('saved verts',len(low.data.vertices),'tris',len(low.data.polygons))
