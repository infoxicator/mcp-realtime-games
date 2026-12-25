"""Weapons, modelled from side profiles. Forward -Y, up Z, origin where the pistol grip meets the receiver."""
import bpy,sys,math,bmesh,os
from mathutils import Vector as V, noise
S=sys.argv[-1]; OUT=S+'/work/out'; os.makedirs(OUT,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; R=math.radians
C={'black':(.030,.031,.034,.50,.35),'poly':(.022,.022,.024,.72,.0),'steel':(.085,.088,.095,.38,.75),'bright':(.36,.37,.39,.30,.85),'wood':(.150,.058,.021,.50,0),'green':(.075,.092,.046,.70,0),'glass':(.02,.05,.09,.08,.5),'glow':(.010,.62,.85,.35,0)}
MT={}
for k,(r,g,b,ro,me) in C.items():
    m=bpy.data.materials.new('W_'+k); m.use_nodes=True; p=m.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value=(1,1,1,1); p.inputs['Roughness'].default_value=ro; p.inputs['Metallic'].default_value=me; MT[k]=m
    if k=='glow': p.inputs['Emission Color'].default_value=(.02,.70,.95,1); p.inputs['Emission Strength'].default_value=1
    a=m.node_tree.nodes.new('ShaderNodeVertexColor'); a.layer_name='Col'; m.node_tree.links.new(a.outputs[0],p.inputs['Base Color'])
P=[]
def add(me,mat,bev=0,seg=2):
    o=bpy.data.objects.new('p',me); sc.collection.objects.link(o); me.materials.append(MT[mat]); o['m']=mat
    bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]); bm.to_mesh(me); bm.free()
    if bev:
        m=o.modifiers.new('b','BEVEL'); m.width=bev; m.segments=seg; m.limit_method='ANGLE'; m.angle_limit=R(28)
    P.append(o); return o
def prof(pts,w,mat,bev=.0025,x=0,seg=2):
    bm=bmesh.new(); f=bm.faces.new([bm.verts.new((x-w/2,y,z)) for y,z in pts]); r=bmesh.ops.extrude_face_region(bm,geom=[f]); [setattr(v,'co',v.co+V((w,0,0))) for v in r['geom'] if isinstance(v,bmesh.types.BMVert)]
    bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>4]) if False else None
    me=bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free(); return add(me,mat,bev,seg)
def cyl(y0,y1,z,r,mat,r1=None,n=16,x=0,bev=.001,axis='Y'):
    bm=bmesh.new(); r1=r if r1 is None else r1; rings=[]
    for y,rr in((y0,r),(y1,r1)):
        rings.append([bm.verts.new((x+rr*math.cos(2*math.pi*i/n),y,z+rr*math.sin(2*math.pi*i/n)) if axis=='Y' else (y,x+rr*math.cos(2*math.pi*i/n),z+rr*math.sin(2*math.pi*i/n))) for i in range(n)])
    for i in range(n): bm.faces.new((rings[0][i],rings[0][(i+1)%n],rings[1][(i+1)%n],rings[1][i]))
    bm.faces.new(rings[0]); bm.faces.new(rings[1]); me=bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free(); return add(me,mat,bev,1)
def arc(cy,cz,ry,rz,a0,a1,n=8): return [(cy+ry*math.cos(R(a0+(a1-a0)*i/n)),cz+rz*math.sin(R(a0+(a1-a0)*i/n))) for i in range(n+1)]
def guard(y0,y1,z0,z1,t=.004,w=.009,mat='black'):
    prof([(y0,z0),(y0,z1+.006),(y0-.006,z1),(y1+.008,z1),(y1,z1+.010),(y1,z0),(y1+t,z0),(y1+t,z1+.012),(y1+.010,z1+t),(y0-.008,z1+t),(y0-t,z1+.009),(y0-t,z0)],w,mat,.0008,seg=1)
def trig(y): prof([(y+.004,0),(y-.004,0),(y-.007,-.014),(y-.005,-.022),(y-.002,-.022),(y-.001,-.012)],.006,'steel',.001,seg=1)
def rail(y0,y1,z,w=.020,mat='black',step=.0105):
    prof([(y0,z),(y1,z),(y1,z+.0035),(y0,z+.0035)],w*.8,mat,.0005,seg=1); n=int(abs(y1-y0)/step)
    for i in range(n): c=y0+(y1-y0)*(i+.5)/n; prof([(c-.0028,z+.0032),(c+.0028,z+.0032),(c+.0028,z+.0072),(c-.0028,z+.0072)],w,mat,.0,seg=1)
def finish(name,muzzle):
    # an empty marks the end of the barrel: the game hangs the flash and starts tracers there
    e=bpy.data.objects.new(name+'_muzzle',None); sc.collection.objects.link(e); e.location=muzzle
    dg=bpy.context.evaluated_depsgraph_get(); bpy.context.view_layer.update(); objs=[]
    for o in P:
        me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); c=C[o['m']]; at=me.color_attributes.new('Col','BYTE_COLOR','CORNER')
        for p in me.polygons:
            big=p.area>.00004
            for li in p.loop_indices:
                q=me.vertices[me.loops[li].vertex_index].co; k=(1 if big else 1.75)*(1+.22*noise.noise(q*70))*(.80+.20*min(1,max(0,(q.z+.10)/.16)))
                if o['m']=='wood': k*=1+.35*noise.noise(V((q.x*90,q.y*9,q.z*150)))
                at.data[li].color=(*[min(1,x*k) for x in c[:3]],1)
        n=bpy.data.objects.new('q',me); sc.collection.objects.link(n); objs.append(n); bpy.data.objects.remove(o)
    P.clear(); bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in objs]; bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join(); o=bpy.context.object; o.name=name; o.data.name=name
    bpy.ops.object.shade_smooth_by_angle(angle=R(35)) ; 
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    print(name,'tris',sum(len(p.vertices)-2 for p in o.data.polygons))
# ---- M4A1-S
prof([(.078,.0),(.078,.030),(-.150,.030),(-.150,-.012),(-.146,-.046),(-.080,-.046),(-.074,-.010),(0,-.009),(.040,-.004)],.026,'black')
prof([(.078,.030),(.078,.056),(.066,.066),(-.155,.066),(-.155,.030)],.029,'black',.003)
prof([(-.050,.040),(-.105,.040),(-.105,.054),(-.050,.054)],.0305,'steel',.0008,seg=1); cyl(.052,.040,.050,.0065,'black',x=-.018,n=10)
prof([(.014,-.004),(-.022,-.004),(-.012,-.030),(-.006,-.050),(.012,-.104),(.046,-.098),(.036,-.062),(.032,-.030)],.028,'poly',.006,seg=3)
guard(-.020,-.076,-.008,-.034); trig(-.044)
prof([(-.086,-.030),(-.140,-.030),(-.145,-.085),(-.156,-.140),(-.164,-.168),(-.110,-.182),(-.101,-.140),(-.090,-.085)],.021,'steel',.0025)
for z in(-.075,-.105,-.135): prof([(-.096+(z+.075)*.18,z),(-.137+(z+.075)*.30,z),(-.138+(z+.075)*.30,z-.006),(-.097+(z+.075)*.18,z-.006)],.0235,'steel',.0008,seg=1)
prof([(.050,.066),(.046,.098),(.030,.112),(-.072,.112),(-.098,.100),(-.112,.066),(-.098,.066),(-.086,.090),(-.066,.099),(.016,.099),(.030,.088),(.034,.066)],.017,'black',.002)
prof([(.044,.108),(.020,.110),(.022,.126),(.040,.126)],.022,'black',.0015); cyl(.034,.028,.104,.009,'steel',x=.014,n=10)
cyl(.078,.250,.046,.0145,'black'); prof([(.135,.064),(.270,.070),(.283,.066),(.285,-.058),(.262,-.062),(.244,-.030),(.170,.012),(.135,.020)],.030,'poly',.005,seg=3); prof([(.282,.066),(.292,.064),(.293,-.058),(.283,-.058)],.032,'poly',.002)
cyl(-.150,-.166,.046,.0285,'black',n=20); cyl(-.166,-.342,.046,.0265,'poly',.0245,n=20); cyl(-.342,-.350,.046,.026,'black',n=20)
for i in range(9): y=-.180-i*.018; cyl(y,y-.007,.046,.0282,'poly',.0278,n=20,bev=0)
prof([(-.350,.030),(-.392,.030),(-.386,.062),(-.374,.110),(-.366,.110),(-.350,.060)],.013,'black',.002); cyl(-.368,-.372,.116,.0025,'steel',n=8); 
for x in(-.006,.006): prof([(-.362,.106),(-.378,.106),(-.376,.126),(-.366,.126)],.0025,'black',.0005,x=x,seg=1)
cyl(-.342,-.470,.046,.0085,'steel'); cyl(-.430,-.625,.046,.0185,'black',n=22,bev=.003); cyl(-.622,-.6265,.046,.007,'glass',n=12)
finish('carbine',(0, -.6265, .046))
# ---- AK-47
prof([(.088,-.006),(.088,.046),(-.172,.046),(-.172,.004),(-.160,-.012),(.060,-.012)],.031,'steel',.002)
prof([(.086,.046),(.082,.060),(.066,.069),(-.110,.069),(-.128,.060),(-.130,.046)],.028,'black',.006,seg=3)
for y in(-.02,-.05,-.08): prof([(y,.050),(y-.006,.050),(y-.006,.0705),(y,.0705)],.026,'black',.001,seg=1)
prof([(.012,.024),(-.090,.030),(-.090,.036),(.008,.036)],.0335,'black',.001); prof([(-.040,.047),(-.075,.047),(-.075,.053),(-.040,.053)],.050,'steel',.001,x=-.012)
prof([(.016,-.008),(-.020,-.008),(-.010,-.040),(.010,-.104),(.046,-.098),(.036,-.056),(.030,-.028)],.029,'wood',.007,seg=3)
guard(-.020,-.070,-.010,-.036,mat='steel'); trig(-.042)
prof([(-.074,-.008),(-.138,-.008),(-.150,-.060),(-.172,-.115),(-.206,-.170),(-.162,-.206),(-.122,-.150),(-.096,-.090)],.025,'black',.003)
for a,b in(((-.092,-.062),(-.148,-.050)),((-.110,-.112),(-.166,-.096)),((-.136,-.160),(-.190,-.143))): prof([a,b,(b[0]-.002,b[1]-.006),(a[0]-.002,a[1]-.006)],.0272,'black',.001,seg=1)
prof([(.088,.040),(.088,.002),(.130,-.004),(.200,-.024),(.315,-.076),(.322,-.070),(.326,.022),(.318,.028),(.180,.040)],.036,'wood',.009,seg=3); prof([(.322,-.070),(.331,-.068),(.334,.020),(.326,.022)],.034,'steel',.002)
prof([(-.130,.046),(-.172,.046),(-.172,.078),(-.150,.080),(-.130,.066)],.024,'steel',.002); prof([(-.085,.074),(-.165,.080),(-.165,.084),(-.085,.079)],.012,'black',.0008,seg=1)
prof([(-.172,.042),(-.172,.002),(-.195,-.006),(-.300,-.004),(-.336,.006),(-.336,.042)],.040,'wood',.009,seg=3); cyl(-.172,-.330,.064,.0165,'wood',.0155,n=16,bev=.003); prof([(-.334,.0),(-.350,.0),(-.350,.074),(-.334,.074)],.030,'steel',.002)
cyl(-.340,-.630,.026,.0085,'steel'); cyl(-.348,-.430,.060,.0085,'steel'); prof([(-.425,.014),(-.462,.014),(-.462,.044),(-.440,.072),(-.425,.072)],.020,'steel',.002)
cyl(-.44,-.60,.012,.003,'steel',n=8); prof([(-.545,.014),(-.580,.014),(-.576,.040),(-.566,.092),(-.556,.092),(-.546,.040)],.015,'steel',.002); cyl(-.628,-.660,.026,.0115,'black',n=14)
finish('rifle',(0, -.66, .026))
# ---- Desert Eagle
prof([(.052,.022),(.060,.050),(.052,.062),(-.150,.062),(-.166,.056),(-.170,.022)],.029,'bright',.003); prof([(-.050,.062),(-.166,.057),(-.166,.064),(-.050,.069)],.014,'bright',.001)
for i in range(6): y=.040-i*.007; prof([(y,.030),(y-.003,.030),(y-.003,.056),(y,.056)],.0305,'steel',.0,seg=1)
prof([(.046,.022),(-.168,.022),(-.168,.006),(-.060,.0),(.040,.002)],.027,'bright',.002); prof([(.044,.004),(-.018,.004),(-.010,-.035),(.012,-.104),(.066,-.096),(.052,-.045),(.050,-.012)],.032,'poly',.006,seg=3)
guard(-.016,-.070,.002,-.030,mat='bright'); trig(-.040); cyl(-.150,-.182,.044,.0125,'bright',n=16); cyl(-.180,-.1835,.044,.0068,'glass',n=12); prof([(.050,.062),(.040,.062),(.042,.071),(.050,.071)],.018,'black',.001); prof([(-.150,.063),(-.160,.063),(-.158,.073),(-.150,.073)],.005,'black',.0005,seg=1)
finish('deagle',(0, -.1835, .044))
# ---- AWP
prof([(.330,.050),(.330,-.070),(.300,-.074),(.215,-.052),(.130,-.036),(.085,-.060),(.070,-.108),(.030,-.112),(.012,-.040),(-.020,-.022),(-.080,-.024),(-.300,-.004),(-.330,.010),(-.330,.036),(.110,.036),(.165,.052)],.046,'green',.010,seg=3); prof([(.330,.050),(.346,.048),(.347,-.068),(.330,-.070)],.044,'poly',.003)
prof([(.180,.046),(.290,.046),(.288,.066),(.184,.066)],.038,'green',.008,seg=3); cyl(.085,-.180,.046,.0195,'black',n=18); cyl(-.180,-.40,.046,.0150,'black',.0125,n=18); cyl(-.40,-.80,.046,.0120,'black',.0105,n=16); cyl(-.80,-.862,.046,.0170,'black',n=16,bev=.002)
prof([(-.100,-.018),(-.170,-.018),(-.172,-.056),(-.102,-.060)],.026,'black',.003); guard(.000,-.070,-.018,-.046); trig(-.034); cyl(.018,.052,.030,.005,'steel',x=.045,axis='X',n=10); cyl(.050,.066,.026,.009,'steel',x=.047,axis='X',n=12)
cyl(.085,-.160,.106,.0155,'black',n=18); cyl(.130,.075,.106,.0225,'black',.0165,n=20); cyl(-.150,-.200,.106,.0165,'black',.0275,n=20); cyl(-.200,-.250,.106,.0275,'black',n=20); cyl(-.246,-.2515,.106,.024,'glass',n=20); cyl(.126,.1315,.106,.019,'glass',n=18); cyl(-.02,-.05,.128,.011,'black',n=12) ; cyl(-.028,.028,.106,.010,'black',x=-.035,axis='X',n=12)
for y in(.045,-.105): prof([(y,.060),(y-.022,.060),(y-.022,.124),(y,.124)],.024,'black',.004)
finish('sniper',(0, -.862, .046))
# ---- M3 pump
prof([(.070,-.012),(.076,.040),(.060,.050),(-.180,.050),(-.180,-.012)],.034,'black',.005,seg=3); prof([(-.040,.010),(-.115,.010),(-.115,.034),(-.040,.034)],.0355,'steel',.001)
cyl(-.180,-.600,.034,.0120,'black',n=16); cyl(-.180,-.560,.007,.0130,'black',n=16); cyl(-.56,-.575,.007,.0145,'steel',n=16); prof([(-.550,.0),(-.565,.0),(-.565,.044),(-.550,.044)],.016,'black',.002)
cyl(-.188,-.348,.007,.0235,'poly',n=18,bev=.003)
for i in range(9): y=-.201-i*.0155; cyl(y,y-.006,.007,.0250,'poly',n=18,bev=0)
prof([(.016,-.008),(-.020,-.008),(-.010,-.040),(.012,-.100),(.046,-.094),(.036,-.056),(.032,-.030)],.030,'poly',.007,seg=3); prof([(.070,.036),(.070,-.004),(.120,-.012),(.310,-.078),(.320,-.074),(.324,.014),(.314,.022),(.150,.034)],.036,'poly',.008,seg=3); guard(-.020,-.078,-.010,-.038); trig(-.046); cyl(-.590,-.594,.050,.003,'bright',n=8)
finish('shotgun',(0, -.6, .034))
# ---- RPG-7
cyl(.40,-.36,.060,.0200,'steel',n=20); cyl(.40,.52,.060,.0230,'steel',.0560,n=22); cyl(.52,.535,.060,.0560,'black',.0560,n=22); cyl(.330,.050,.060,.0315,'wood',n=20,bev=.004); cyl(-.105,-.320,.060,.0300,'wood',.0285,n=20,bev=.004)
for y in(.338,.048,-.098,-.322): cyl(y,y-.008,.060,.0325,'black',n=20)
prof([(.046,.044),(.046,.004),(.030,-.008),(-.070,-.008),(-.084,.010),(-.084,.044)],.028,'steel',.003); prof([(.016,-.006),(-.020,-.006),(-.010,-.040),(.010,-.104),(.046,-.098),(.036,-.056),(.030,-.028)],.029,'wood',.007,seg=3); guard(-.020,-.070,-.008,-.034,mat='steel'); trig(-.042)
prof([(-.010,.078),(-.024,.078),(-.022,.118),(-.012,.118)],.012,'black',.001); prof([(-.334,.078),(-.346,.078),(-.343,.122),(-.337,.122)],.006,'black',.001)
cyl(-.36,-.420,.060,.0135,'steel',n=16); cyl(-.420,-.485,.060,.0180,'green',.0430,n=22,bev=.002); cyl(-.485,-.505,.060,.0430,'green',n=22,bev=.002); cyl(-.505,-.665,.060,.0430,'green',.0120,n=22); cyl(-.665,-.700,.060,.0100,'steel',.0045,n=12)
finish('rocket_launcher',(0,-.700,.060))
# ---- plasma katana: s runs up the hilt, t is the edge side
def K(s,t,a=R(20)): return (-s*math.sin(a)-t*math.cos(a),s*math.cos(a)-t*math.sin(a))
def slab(s0,s1,t0,t1,w,mat,bev,seg=2): return prof([K(s0,t0),K(s1,t0),K(s1,t1),K(s0,t1)],w,mat,bev,seg=seg)
slab(-.200,.062,-.0165,.0165,.026,'poly',.009,3)
for i in range(9): s=-.182+i*.0268; slab(s,s+.0045,-.0178,.0178,.0285,'steel',.0015,1)
slab(-.210,-.196,-.0185,.0185,.029,'bright',.004); slab(.060,.069,-.036,.036,.060,'black',.004); slab(.069,.092,-.017,.017,.016,'bright',.003)
def edge(t,k): return [K(.090+.70*i/10,t-k*(i/10)**2) for i in range(11)]
prof(edge(.015,.050)+[K(.835,-.052)]+edge(-.012,.050)[::-1],.0075,'glow',.0025); prof(edge(-.010,.050)+edge(-.017,.050)[::-1],.0100,'steel',.001,seg=1)
finish('laser_blade',(0,*K(.80,0)))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT+'/weapons.glb',export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_materials='EXPORT',export_vertex_color='MATERIAL')
bpy.ops.wm.save_as_mainfile(filepath=S+'/work/s6.blend')
