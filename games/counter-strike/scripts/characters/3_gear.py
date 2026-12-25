"""Stage 3: dress one team. Every piece keeps its material tag and skinning rule for later stages."""
import bpy,sys,math,bmesh
from mathutils import Vector as V, Matrix as M, noise
from mathutils.bvhtree import BVHTree
S,TEAM=sys.argv[-2:]; CT=TEAM=='ct'
bpy.ops.wm.open_mainfile(filepath=S+'/work/s2.blend')
sc=bpy.context.scene; body=bpy.data.objects['Body']; vg=body.vertex_groups
R=math.radians
def ss(a,b,x):
    t=max(0,min(1,(x-a)/(b-a))); return t*t*(3-2*t)
def tag(o,mat,bind='body',low=.2,uv=1.0,col=None):
    o['mat']=mat; o['bind']=bind; o['low']=low; o['uvs']=uv
    if col: o['col']=col
    for p in o.data.polygons: p.use_smooth=True
    return o
def mk(name,vs,fs):
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in vs],[],fs); me.validate(); me.update()
    o=bpy.data.objects.new(name,me); sc.collection.objects.link(o); return o
def mods(o,*ms):
    for t,kw in ms:
        m=o.modifiers.new(t,t)
        for k,v in kw.items(): setattr(m,k,v)
    bpy.context.view_layer.update(); dg=bpy.context.evaluated_depsgraph_get()
    me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
    o.modifiers.clear(); o.data=me; return o
def recalc(o):
    bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]); bm.to_mesh(o.data); bm.free(); return o
SOL=lambda t,off=1.0:('SOLIDIFY',dict(thickness=t,offset=off,use_even_offset=False))
BEV=lambda w,s=2:('BEVEL',dict(width=w,segments=s,limit_method='ANGLE',angle_limit=R(40)))
SUB=lambda n=1:('SUBSURF',dict(levels=n,render_levels=n))
def bvh(objs,filt=None):
    vs=[];fs=[]
    for o in objs:
        b=len(vs); vs+=[o.matrix_world@v.co for v in o.data.vertices]
        for p in o.data.polygons:
            if filt is None or filt(o,p): fs.append([b+i for i in p.vertices])
    return BVHTree.FromPolygons(vs,fs)
def wsum(v,keys): return sum(g.weight for g in v.groups if any(k in vg[g.group].name for k in keys))
FING=('Index','Middle','Ring','Pinky','Thumb')
def cut_body(name,keep,offset=0,smooth=0,levels=0):
    me=body.data.copy(); o=bpy.data.objects.new(name,me); sc.collection.objects.link(o)
    for g in vg: o.vertex_groups.new(name=g.name)
    ok=[keep(v) for v in me.vertices]
    bm=bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not ok[v.index]],context='VERTS')
    for _ in range(smooth): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.normal_update()
    if offset:
        nc=[v.co+v.normal*(offset(v.co) if callable(offset) else offset) for v in bm.verts]
        for v,c in zip(bm.verts,nc): v.co=c
    bm.to_mesh(me); bm.free()
    if levels: mods(o,SUB(levels))
    return o
pants=bpy.data.objects['Pants']; top=bpy.data.objects['ShirtCT' if CT else 'JacketT']
bpy.data.objects.remove(bpy.data.objects['JacketT' if CT else 'ShirtCT'])
def hem(o,n=40):
    bm=bmesh.new(); bm.from_mesh(o.data)
    for k in range(n):
        new={}
        for v in bm.verts:
            if v.is_boundary:
                nb=[e.other_vert(v).co for e in v.link_edges if e.is_boundary]
                if len(nb)==2: new[v]=v.co*.4+(nb[0]+nb[1])*.3
        for v,c in new.items(): v.co=c
        if k%4==3:
            ring1={e.other_vert(v) for v in new for e in v.link_edges}-set(new)
            bmesh.ops.smooth_vert(bm,verts=list(ring1),factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
    bm.to_mesh(o.data); bm.free()
hem(pants); hem(top)
if not CT: # the jacket covers the waistband: tuck the trousers in underneath
    for v in pants.data.vertices:
        k=ss(.915,.955,v.co.z)
        if k>0: d=V((v.co.x,v.co.y,0)); v.co-=d.normalized()*.022*k
tag(pants,'camo' if CT else 'pants',low=.13); tag(top,'camo',low=.13,uv=1.2)
def torso_only(o,p):
    if 'armw' not in o.data.attributes: return True
    a=o.data.attributes['armw'].data
    return all(a[i].value<.45 for i in p.vertices)
TB=bvh([top,pants],torso_only)
def blur(g,n=6):
    H,W=len(g),len(g[0])
    for _ in range(n):
        g=[[ (g[j][i]*2+g[max(j-1,0)][i]+g[min(j+1,H-1)][i]+g[j][max(i-1,0)]+g[j][min(i+1,W-1)])/6 for i in range(W)] for j in range(H)]
    return g
# ---- wrap helpers
def panel(name,side,wf,z0,z1,off,thick,mat,bind='body',nx=26,nz=26,bev=.006,low=.12,tree=None,b=8,xc=0,puff=0,col=None):
    """Sheet draped on the chest (side -1) or back (+1); wf(z) is its half width."""
    tree=tree or TB; g=[];xs=[]
    for j in range(nz+1):
        z=z0+(z1-z0)*j/nz; row=[];xr=[]
        for i in range(nx+1):
            x=xc+wf(z)*(2*i/nx-1); h=tree.ray_cast(V((x,side,z)),V((0,-side,0)))[0]
            row.append(h.y if h and h.y*side>-.02 else None); xr.append((x,z))
        k=[r for r in row if r is not None]; f=(max if side<0 else min)(k) if k else side*.09
        g.append([f if r is None else r for r in row]); xs.append(xr)
    g=blur(g,b)
    vs=[(xs[j][i][0],g[j][i]+side*(off+puff*math.sin(math.pi*i/nx)*math.sin(math.pi*j/nz)),xs[j][i][1]) for j in range(nz+1) for i in range(nx+1)]
    W=nx+1; fs=[(j*W+i,j*W+i+1,(j+1)*W+i+1,(j+1)*W+i) for j in range(nz) for i in range(nx)]
    if side>0: fs=[f[::-1] for f in fs]
    return tag(mods(mk(name,vs,fs),SOL(thick),BEV(bev)),mat,bind,low,col=col)
def ring(name,c0,c1,axis_r,off,thick,mat,bind='body',tree=None,n=48,m=4,a0=0,a1=360,bev=.0015,low=.3,b=4,rmax=.4,col=None):
    """Band hugging a limb or the waist between centres c0 and c1 (bottom, top)."""
    tree=tree or TB; c0,c1=V(c0),V(c1); ax=(c1-c0).normalized(); u=ax.cross(V((1,0,0))).normalized()
    if u.y>0: u=-u     # azimuth 0 looks forward (-Y)
    w=u.cross(ax); closed=abs(a1-a0)>=360; N=n if closed else n+1; g=[]
    for j in range(m+1):
        c=c0.lerp(c1,j/m); row=[]
        for i in range(N):
            a=R(a0+(a1-a0)*i/n); d=u*math.cos(a)+w*math.sin(a)
            h=tree.ray_cast(c+d*rmax,-d,rmax)[0]; row.append((h-c).length if h else None)
        k=sorted(r for r in row if r is not None); med=k[len(k)//2] if k else axis_r
        g.append([min(r,med*1.45) if r is not None else med for r in row])
    g=blur(g,b); vs=[]
    for j in range(m+1):
        c=c0.lerp(c1,j/m)
        for i in range(N):
            a=R(a0+(a1-a0)*i/n); vs.append(c+(u*math.cos(a)+w*math.sin(a))*(g[j][i]+off))
    fs=[(j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i) for j in range(m) for i in range(N if closed else n)]
    o=mk(name,vs,fs); 
    me=o.data; f=me.polygons[0]
    if f.normal.dot(f.center-c0)<0: me.flip_normals()
    return tag(mods(o,SOL(thick),BEV(bev)),mat,bind,low,col=col)
def box(name,size,loc,normal,mat,bind,up=V((0,0,1)),bev=.005,puff=0.0,low=.35,taper=1.0,cuts=5,col=None,seg=2,lift=0):
    """Soft box standing on a surface: size=(w,h,depth), depth grows along the normal."""
    n=V(normal).normalized(); x=up.cross(n).normalized(); y=n.cross(x)
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1)
    if puff: bmesh.ops.subdivide_edges(bm,edges=bm.edges[:],cuts=cuts,use_grid_fill=True)
    w,h,d=size
    for v in bm.verts:
        p=v.co.copy(); q=1+puff*(1-(2*p.x)**2)*(1-(2*p.y)**2)*4
        t=1+(taper-1)*(p.y+.5)
        wr=noise.noise(V((p.x*w,p.y*h,p.z*d))*55+V(loc)*31)*puff*.05*max(w,h) if puff else 0
        v.co=V(loc)+x*p.x*w*t+y*p.y*h+n*((p.z+.5)*d*(q if p.z>0 else 1)+wr*(p.z>.1)+lift)
    me=bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]); bm.to_mesh(me); bm.free()
    o=bpy.data.objects.new(name,me); sc.collection.objects.link(o)
    return tag(mods(o,BEV(bev,seg)),mat,bind,low,col=col)
def tube(name,pts,r,mat,bind='body',n=8,low=.4,res=6,flat=1.0,col=None):
    cu=bpy.data.curves.new(name,'CURVE'); cu.dimensions='3D'; sp=cu.splines.new('NURBS'); sp.points.add(len(pts)-1)
    for p,q in zip(sp.points,pts): p.co=(*q,1)
    sp.use_endpoint_u=True; sp.order_u=min(4,len(pts)); cu.resolution_u=res; cu.bevel_depth=r; cu.bevel_resolution=max(1,n//4); cu.use_fill_caps=True
    o=bpy.data.objects.new(name,cu); sc.collection.objects.link(o); bpy.context.view_layer.update()
    me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    o=bpy.data.objects.new(name,me); sc.collection.objects.link(o); return tag(o,mat,bind,low,col=col)
def hit(tree,o,d):
    h=tree.ray_cast(V(o),V(d).normalized()); return h[0],h[1]
def strap(name,path,width,thick,mat,tree,off=.002,bind='body',col=None,n=26,low=.3):
    """Flat webbing laid over a surface along a guide path; path points are (origin, direction) rays."""
    P=[]
    for o,d in path:
        h,nn=hit(tree,o,d)
        if h: P.append((h,nn))
    # resample smooth
    pts=[p for p,_ in P]; ns=[q for _,q in P]
    for _ in range(3):
        pts=[pts[0]]+[(pts[i-1]+pts[i]*2+pts[i+1])/4 for i in range(1,len(pts)-1)]+[pts[-1]]
        ns=[ns[0]]+[(ns[i-1]+ns[i]*2+ns[i+1]).normalized() for i in range(1,len(ns)-1)]+[ns[-1]]
    vs=[]
    for i,p in enumerate(pts):
        t=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized(); s=t.cross(ns[i]).normalized()
        for k in(-1,-.33,.33,1): vs.append(p+ns[i]*off+s*k*width/2)
    fs=[(i*4+k,i*4+k+1,i*4+k+5,i*4+k+4) for i in range(len(pts)-1) for k in range(3)]
    o=mk(name,vs,fs); f=o.data.polygons[len(fs)//2]
    if f.normal.dot(ns[len(ns)//2])<0: o.data.flip_normals()
    return tag(mods(o,SOL(thick),BEV(.001,1)),mat,bind,low,col=col)
# ---- head
def headw(v): return wsum(v,('Head','Neck'))
def opening(p,m=1.0): return p.y<-.06 and (p.x/(.060*m))**4+((p.z-1.603)/(.0235*m))**4<1
def bala_off(p):
    return .0045+.0018*noise.noise(p*30)
bal=cut_body('Balaclava',lambda v: headw(v)>.25 and v.co.z>1.44 and not opening(v.co),0,0)
bm=bmesh.new(); bm.from_mesh(bal.data)
isl=[v for v in bm.verts if v.co.y>-.115 and False]
# press the ears flat, soften features the way knit does
for k in range(26): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if abs(v.co.x)>.066 and 1.53<v.co.z<1.67 and v.co.y>-.075],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
for k in range(5): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
for k in range(10): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
for k in range(45): bmesh.ops.smooth_vert(bm,verts=[v for v in bm.verts if v.co.y<-.105 and v.co.z<1.577 and abs(v.co.x)<.05 and not v.is_boundary],factor=.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
bm.normal_update(); nc=[v.co+v.normal*bala_off(v.co) for v in bm.verts]
for v,c in zip(bm.verts,nc): v.co=c
FT=bvh([body])
for v in bm.verts:
    if v.is_boundary and v.co.y<-.05 and v.co.z>1.55:
        q=V((v.co.x/.0625,(v.co.z-1.603)/.0255)); r=(abs(q.x)**3+abs(q.y)**3)**(1/3); x,z=v.co.x/r,1.603+(v.co.z-1.603)/r
        h=FT.ray_cast(V((x,-.4,z)),V((0,1,0)))[0]
        if h: v.co=V((x,h.y-.0016,z))
bm.to_mesh(bal.data); bm.free()
tag(bal,'knit',low=.20,uv=1.3)
eyel=[bpy.data.objects['Eye_L'],bpy.data.objects['Eye_R']]
for e in eyel: tag(e,'eye','Head',.12,1.2)
face=cut_body('Face',lambda v: opening(v.co,1.35))
for v in face.data.vertices: # rest the lids: a steady look instead of a stare
    d=math.hypot(abs(v.co.x)-.0329,(v.co.z-1.6065)*1.5)
    if v.co.z>1.6015 and d<.024: k=1-ss(.012,.024,d); v.co.z-=.0027*k; v.co.y-=.0007*k
tag(face,'skin','Head',.35,1.5)
HB=bvh([bal])
# ---- hands, forearms
def handw(v): return wsum(v,('Hand',)+FING)
WR=V((.378,-.086,.876)); AX=(V((.378,-.086,.876))-V((.2983,.0019,1.10))).normalized()
def along(p): return (V((abs(p.x),p.y,p.z))-WR).dot(AX)
def armw(v): return wsum(v,('UpperArm','ForeArm','Hand')+FING)
if CT:
    g=cut_body('Gloves',lambda v: armw(v)>.6 and along(v.co)>-.045,.0022,1); tag(g,'glove',low=.30,uv=1.6)
else:
    tips=lambda v: wsum(v,('Index2','Middle2','Ring2','Pinky2','Index3','Middle3','Ring3','Pinky3','Thumb3'))
    g=cut_body('Gloves',lambda v: armw(v)>.6 and along(v.co)>-.012 and tips(v)<.55,.0024,1); tag(g,'glove',low=.30,uv=1.6)
    sk=cut_body('Hands',lambda v: armw(v)>.6 and along(v.co)>-.19 and (along(v.co)<.0 or tips(v)>.3)); tag(sk,'skin',low=.28,uv=1.4)
AB=bvh([g])
for s,x in(('L',1),('R',-1)):
    m=lambda p:(p.x*x,p.y,p.z)
    c=WR-AX*(.030 if CT else .004); ring('GloveStrap_'+s,m(c-AX*.012),m(c+AX*.012),.03,.0015,.003,'nylon',tree=AB,n=24,m=2,rmax=.06,low=.4)
    # knuckle guard
    if CT:
        kn=V((x*.430,-.098,.832)); h,nn=hit(AB,kn+V((x*.05,0,.02)),V((-x,0,-.4)))
        if h: box('Knuckle_'+s,(.062,.018,.006),h,nn,'rubber','Hand_'+s,up=V((x*.25,-.2,.95)),bev=.0028,lift=-.001)
# ---- boots
for s,x in(('L',1),('R',-1)):
    b=cut_body('Boot_'+s,lambda v: v.co.z<.30 and v.co.x*x>0,lambda p:.0085+.004*ss(.16,.05,p.z)*ss(.0,-.06,p.y))
    bm=bmesh.new(); bm.from_mesh(b.data); bmesh.ops.holes_fill(bm,edges=[e for e in bm.edges if e.is_boundary],sides=0); bm.to_mesh(b.data); bm.free()
    mods(b,('REMESH',dict(mode='VOXEL',voxel_size=.0065)),('SMOOTH',dict(factor=.5,iterations=9)),SUB(1))
    for v in b.data.vertices:
        p=v.co; 
        if p.z<.022: p.z=.022
        if p.z>.05: # leather creases at the ankle
            p+= v.normal*.0022*math.sin(p.z*210+3*noise.noise(p*24))*ss(.09,.13,p.z)*ss(.22,.17,p.z)
    b.vertex_groups.clear(); tag(b,'leather',low=.075)
    foot=[v.co for v in b.data.vertices if v.co.z<.05]
    cx=sum(p.x for p in foot)/len(foot); cy=(min(p.y for p in foot)+max(p.y for p in foot))/2
    # sole from the outline of the foot
    N=40; out=[]
    for i in range(N):
        a=2*math.pi*i/N; d=V((math.cos(a),math.sin(a),0)); out.append(max((V((p.x-cx,p.y-cy,0))).dot(d) for p in foot))
    poly=[]
    for i in range(N): # support-function hull point
        a=2*math.pi*i/N; h0=out[i]; dh=(out[(i+1)%N]-out[i-1])/(4*math.pi/N); poly.append(V((cx+h0*math.cos(a)-dh*math.sin(a),cy+h0*math.sin(a)+dh*math.cos(a),0)))
    lv=[(.0,.985),(.008,1.03),(.024,1.035),(.030,1.0)]
    vs=[V((cx+(p.x-cx)*k,cy+(p.y-cy)*k,z)) for z,k in lv for p in poly]
    fs=[(j*N+i,j*N+(i+1)%N,(j+1)*N+(i+1)%N,(j+1)*N+i) for j in range(3) for i in range(N)]+[tuple(range(N))[::-1],tuple(range(3*N,4*N))]
    tag(recalc(mk('Sole_'+s,vs,fs)),'rubber',low=.6)
    FB=bvh([b])
    for k in range(8):
        z=.125+k*.019; q=[]
        for u in(-1,-.5,0,.5,1):
            c=.1735*x; h,nn=hit(FB,(c+.02*u,-.5,z+.012*u*(1 if k%2 else -1)),(0,1,0))
            if h: q.append(h+nn*.0015)
        if len(q)>3: tube(f'Lace_{s}{k}',q,.0021,'cord',low=.3,res=2,n=4)
# ---- legs
PB=bvh([pants]); PBS={k:bvh([pants],lambda o,p,k=k:p.center.x*(1 if k=='L' else -1)>.004) for k in 'LR'}; HIP=V((.095,0,.898)); KNEE=V((.1298,.0111,.498)); ANK=V((.1735,.0488,.118))
def leg(z,x): 
    p=KNEE.lerp(HIP,(z-KNEE.z)/(HIP.z-KNEE.z)) if z>KNEE.z else ANK.lerp(KNEE,(z-ANK.z)/(KNEE.z-ANK.z)); return V((p.x*x,p.y,p.z))
for s,x in(('L',1),('R',-1)):
    c=leg(.70,x); h,nn=hit(PB,c+V((x*.4,.01,0)),(-x,0,0))
    if nn.x*x<0: nn=-nn
    if not(CT and s=='R'):
        box('Cargo_'+s,(.135,.165,.016),h,nn,pants['mat'],'Thigh_'+s,bev=.006,puff=.12,low=.2)
        box('CargoFlap_'+s,(.142,.048,.006),h+V((0,0,.070))+nn*.018,nn,pants['mat'],'Thigh_'+s,bev=.002,low=.4)
if CT:
    for s,x in(('L',1),('R',-1)):
        a,b_=leg(.445,x),leg(.575,x)
        ring('KneePad_'+s,a,b_,.07,.008,.010,'nylon',tree=PBS[s],a0=-78,a1=78,n=20,m=10,bev=.004,b=14,rmax=.2,low=.2)
        KB=bvh([bpy.data.objects['KneePad_'+s]])
        ring('KneeCap_'+s,leg(.465,x),leg(.555,x),.07,.004,.009,'rubber',tree=KB,a0=-46,a1=46,n=14,m=8,bev=.005,b=6,rmax=.2,low=.3)
        for i,z in enumerate((.462,.552)): ring(f'KneeStrap_{s}{i}',leg(z-.010,x),leg(z+.010,x),.07,.002,.0025,'nylon',tree=PBS[s],rmax=.2,n=30,m=2,b=8)
    for i,z in enumerate((.655,.745)): ring(f'ThighStrap{i}',leg(z-.013,-1),leg(z+.013,-1),.09,.002,.003,'nylon',tree=PBS['R'],rmax=.2,n=30,m=2,b=8)
    c=leg(.715,-1); h,nn=hit(PB,c+V((-.4,0,0)),(1,0,0)); nn=V((-1,-.05,.12)).normalized()
    box('HolsterPlate',(.095,.19,.006),h+nn*.003,nn,'nylon','Thigh_R',bev=.003)
    box('Holster',(.058,.165,.036),h+nn*.009+V((0,0,-.004)),nn,'rubber','Thigh_R',bev=.010,taper=1.25,seg=3)
    box('PistolSlide',(.040,.040,.022),h+nn*.018+V((0,.004,.088)),nn,'metal','Thigh_R',bev=.003)
    box('PistolGrip',(.030,.075,.024),h+nn*.018+V((0,.036,.098)),nn,'rubber','Thigh_R',up=V((0,.55,.83)),bev=.006)
    box('HolsterDrop',(.036,.16,.003),h+nn*.004+V((0,0,.155)),V((-1,0,.10)),'nylon','Thigh_R',bev=.001)
# ---- waist
if CT:
    ring('Belt',(0,0,1.005),(0,0,1.050),.15,.006,.005,'nylon',n=64,m=4,b=10,low=.2)
    BB=bvh([bpy.data.objects['Belt']])
    h,nn=hit(BB,(0,-.6,1.028),(0,1,0)); box('Buckle',(.050,.036,.008),h,nn,'rubber','Hips',bev=.003)
    for i,(a,w_,h_,d_) in enumerate(((118,.10,.13,.05),(62+180,.07,.11,.045),(160,.12,.11,.055))):
        d=V((math.sin(R(a)),-math.cos(R(a)),0)); p,nn=hit(BB,d*.6+V((0,0,1.02)),-d)
        if p: box(f'BeltPouch{i}',(w_,h_,d_),p+V((0,0,-.02)),V((nn.x,nn.y,0)),'nylon','Hips',bev=.008,puff=.08,low=.18); box(f'BeltFlap{i}',(w_+.006,.045,.005),p+V((nn.x,nn.y,0)).normalized()*(d_*1.28)+V((0,0,.022)),V((nn.x,nn.y,.12)),'nylon','Hips',bev=.002)
# ---- torso gear
UP=V((0,0,1))
def pouch(name,tree,x,z,w,h,d,side=-1,mat='nylon',bind='Chest',flap=True,mag=None,puff=.07,col=None):
    p,nn=hit(tree,(x,side,z),(0,-side,0)); nn=V((nn.x*.8,nn.y,0)).normalized()
    box(name,(w,h,d),p-nn*.003,nn,mat,bind,bev=.006,puff=puff,low=.2,col=col)
    if flap:
        box(name+'F',(w+.005,h*.34,.005),p+nn*(d*(1+puff*2.6))+V((0,0,h*.33)),nn+V((0,0,.10)),mat,bind,bev=.002,low=.5,col=col)
        box(name+'S',(.012,.012,.004),p+nn*(d*(1+puff*2.6)+.005)+V((0,0,h*.21)),nn,'metal',bind,bev=.0018,low=.4)
    if mag: box(name+'M',(w*.80,.075,d*.62),p+nn*d*.17+V((0,0,h*.5+.004)),nn,mag,bind,bev=.004,low=.4)
if CT:
    wf=lambda z:.150-.052*ss(1.29,1.385,z)
    panel('PlateFront',-1,wf,1.115,1.395,.007,.026,'vest',bev=.011,b=16)
    panel('PlateBack',1,lambda z:.155-.045*ss(1.30,1.40,z),1.105,1.405,.007,.026,'vest',bev=.011,b=16)
    ring('Cummerbund',(0,.0,1.095),(0,.0,1.225),.17,.006,.012,'vest',n=64,m=6,b=12,bev=.005,low=.12)
    VB=bvh([bpy.data.objects[n] for n in('PlateFront','PlateBack','Cummerbund')])
    ALL=bvh([top,bpy.data.objects['PlateFront'],bpy.data.objects['PlateBack']])
    for i in range(4):
        z=1.262+i*.034; panel(f'MolleF{i}',-1,lambda zz,w=wf(z)-.012:w,z,z+.021,.0,.002,'nylon',tree=VB,nx=20,nz=2,b=2,bev=.0008,low=.35) if i<3 else None
        panel(f'MolleB{i}',1,lambda zz:.115,1.15+i*.045,1.172+i*.045,.0,.002,'nylon',tree=VB,nx=20,nz=2,b=2,bev=.0008,low=.35)
    for s,x in(('L',1),('R',-1)):
        path=[(( x*(.092+.012*math.sin(t*math.pi)),0.0,1.30),( 0,-math.cos(t*math.pi),math.sin(t*math.pi)*1.0)) for t in [i/20 for i in range(1,20)]]
        path=[((o[0],-d[1]*0+d[1]*.6,1.30+d[2]*.6),(0,-d[1],-d[2])) for o,d in path]
        strap('ShoulderPad_'+s,path,.062,.014,'vest',ALL,off=.003,low=.25)
    for i,x in enumerate((-.092,-.031,.031,.092)): pouch(f'Mag{i}',VB,x,1.155,.056,.135,.034,flap=(i in(0,3)),mag=None if i in(0,3) else 'metal',bind='Spine')
    pouch('Admin',VB,-.045,1.325,.10,.062,.018,bind='Chest'); pouch('RadioP',VB,.088,1.315,.050,.085,.032,flap=False)
    h,nn=hit(VB,(.088,-1,1.36),(0,1,0)); box('Radio',(.042,.060,.026),h+V((0,0,.012)),V((0,-1,0)),'rubber','Chest',bev=.004)
    tube('Antenna',[h+V((.012,-.012,.03)),h+V((.013,-.012,.09)),h+V((.016,-.008,.17))],.0032,'rubber','Chest',low=.5)
    tube('Cord',[h+V((-.012,-.018,.03)),h+V((-.03,-.03,.05)),h+V((-.05,-.02,.02)),h+V((-.055,-.01,-.02))],.0028,'rubber','Chest',low=.35)
    pouch('BackPack',VB,0,1.255,.20,.215,.058,side=1,puff=.10); pouch('BackLow',VB,0,1.205,.15,.10,.095,side=1,puff=.10,flap=False)
else:
    wf=lambda z:.158
    panel('ChestRig',-1,wf,1.115,1.262,.004,.006,'canvas',bev=.002,b=14)
    ring('RigWaist',(0,0,1.150),(0,0,1.180),.16,.004,.003,'canvas',a0=50,a1=310,n=50,m=3,b=8)
    VB=bvh([bpy.data.objects['ChestRig'],top],lambda o,p: o.name=='ChestRig' or torso_only(o,p))
    for i,x in enumerate((-.068,0,.068)): pouch(f'AkMag{i}',VB,x,1.180,.060,.175,.036,mat='canvas',bind='Spine',puff=.10)
    for i,x in enumerate((-.130,.130)): pouch(f'RigSide{i}',VB,x,1.172,.050,.115,.032,mat='canvas',bind='Spine',puff=.12)
    TOPB=bvh([top])
    for s,x in(('L',1),('R',-1)):
        path=[]
        for i in range(2,27):
            t=i/27*math.pi; d=V((0,-math.cos(t),math.sin(t))); xx=x*(.098 if t<math.pi*.6 else .098-(t-math.pi*.6)/(math.pi*.4)*.135)
            o=V((xx,0,1.24))+d*.7; path.append((o,-d))
        strap('RigStrap_'+s,path,.036,.004,'canvas',TOPB,off=.003,low=.35)
    # placket and collar
    panel('Placket',-1,lambda z:.017,.965,1.425,.002,.003,'camo',nx=4,nz=30,bev=.001,b=3,low=.3)
    AR=bvh([top]); a=V((.198,.0095,1.300)); b_=V((.218,.008,1.258))
    ring('Armband',(b_.x,b_.y,b_.z),(a.x,a.y,a.z),.07,.007,.003,'cloth',tree=AR,rmax=.16,n=36,m=4,b=5,col='#7c1f18')
if CT:
    AR=bvh([top]); 
    for s,x in(('L',1),('R',-1)):
        h,nn=hit(AR,(x*.45,0,1.275),(-1*x,0,-.05))
        if h: box('Patch_'+s,(.050,.050,.002),h,nn,'cloth','UpperArm_'+s,bev=.0008,col='#39424d' if s=='R' else '#4d5a68')
ring('Collar',(0,.022,1.440),(0,.006,1.492),.075,.0075,.005,'camo',tree=bvh([bal]),n=44,m=6,b=8,rmax=.2,bev=.002,a0=0 if CT else 10,a1=360 if CT else 350,low=.3)
# ---- helmet
if CT:
    C=V((0,-.030,1.602)); NA,NE=64,22; vs=[]
    def lower(a): # rim height by azimuth, 0 = front
        c=math.cos(a); f=ss(.45,.95,c); bk=ss(-.2,-.9,c); return 1.640*f+(1-f)*(1.578*(1-bk)+1.570*bk)
    for j in range(NE+1):
        for i in range(NA):
            a=2*math.pi*i/NA; zl=lower(a)-C.z; e0=math.asin(max(-.9,min(.9,zl/.140))); e=e0+(math.pi/2-e0)*(j/NE)
            ce,se=math.cos(e),math.sin(e); rx,ry,rz=.1085,.128,.142
            k=(abs(ce)**2.25+abs(se)**2.25)**(-1/2.25)
            fl=1+.045*(1-j/NE)**6
            p=V((math.sin(a)*ce*rx*k*fl,-math.cos(a)*ce*ry*k*fl,se*rz*k)); 
            vs.append(C+p+p.normalized()*.0010*noise.noise((C+p)*45))
    fs=[(j*NA+i,j*NA+(i+1)%NA,(j+1)*NA+(i+1)%NA,(j+1)*NA+i) for j in range(NE) for i in range(NA)]
    h=mk('Helmet',vs,fs); bm=bmesh.new(); bm.from_mesh(h.data); bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.0004); bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]); bm.to_mesh(h.data); bm.free()
    if h.data.polygons[0].normal.dot(h.data.polygons[0].center-C)<0: h.data.flip_normals()
    tag(mods(h,SOL(.008,-1),BEV(.003),SUB(1)),'helmet','Head',.13,1.2)
    H=bvh([h]); c=V((0,-.030,1.668))
    ring('HelmBand',c-UP*.012+V((0,.0,0)),c+UP*.010,.12,.0022,.002,'nylon','Head',tree=H,rmax=.25,n=56,m=2,b=1,low=.45)
    # goggles parked on the helmet
    c=V((0,-.030,1.684))
    ring('GogFrame',c-UP*.021,c+UP*.019,.12,.0025,.013,'rubber','Head',tree=H,rmax=.25,a0=-47,a1=47,n=24,m=6,b=4,bev=.005,low=.5)
    G=bvh([bpy.data.objects['GogFrame']])
    ring('GogLens',c-UP*.0135,c+UP*.0115,.12,.0008,.002,'lens','Head',tree=G,rmax=.25,a0=-40,a1=40,n=24,m=5,b=1,bev=.0008,low=.45)
    p,nn=hit(H,(0,.0,2.2),(0,-.05,-1)); p2,n2=hit(H,(0,-.6,1.735),(0,1,-.12))
    if p2: box('NvgMount',(.034,.030,.010),p2,n2,'metal','Head',bev=.003)
    for s,x in(('L',1),('R',-1)):
        q,_=hit(HB,(x*.5,-.030,1.565),(-1,0,0)) if x>0 else hit(HB,(-.5,-.030,1.565),(1,0,0))
        pts=[V((x*.098,-.040,1.585))]
        for t in(.25,.5,.75,1): 
            o=V((x*.5*(1-t),-.055-.055*t,1.555-.045*t)); d=(V((0,-.055-.055*t,1.54-.0*t))-o) if t<1 else V((0,0,1))
            if t==1: o=V((0,-.110,1.2))
            h_,n_=hit(HB,o,d); 
            if h_: pts.append(h_+n_*.003)
        tube('ChinStrap_'+s,pts,.0042,'nylon','Head',low=.4)
        box('EarCup_'+s,(.045,.060,.018),V((x*.083,-.028,1.592)),V((x,0,-.05)),'rubber','Head',bev=.008,low=.3)
bpy.data.objects.remove(body)
for o in [o for o in bpy.data.objects if o.type=='MESH']:   # closed pieces must face outward
    bm=bmesh.new(); bm.from_mesh(o.data)
    if not any(e.is_boundary for e in bm.edges) and bm.calc_volume(signed=True)<0: bmesh.ops.reverse_faces(bm,faces=bm.faces[:]); bm.to_mesh(o.data); print('flipped',o.name)
    bm.free()
print(TEAM,'pieces',len([o for o in bpy.data.objects if o.type=='MESH']),'verts',sum(len(o.data.vertices) for o in bpy.data.objects if o.type=='MESH'))
# flat preview colours
PAL={'pants':(.22,.19,.14),'camo':(.10,.13,.19) if CT else (.21,.20,.12),'vest':(.045,.05,.055),'nylon':(.05,.055,.055),'canvas':(.16,.13,.08),'knit':(.02,.02,.022),'skin':(.5,.32,.23),'eye':(.7,.7,.7),'glove':(.03,.03,.033),'leather':(.028,.025,.022),'rubber':(.03,.03,.032),'metal':(.05,.05,.055),'cord':(.06,.055,.05),'cloth':(.2,.03,.02),'helmet':(.07,.085,.10),'lens':(.02,.04,.06)}
for k,c in PAL.items():
    m=bpy.data.materials.new('P_'+k); m.diffuse_color=(*c,1)
for o in bpy.data.objects:
    if o.type=='MESH': o.data.materials.clear(); o.data.materials.append(bpy.data.materials['P_'+o['mat']])
bpy.ops.wm.save_as_mainfile(filepath=S+f'/work/s3_{TEAM}.blend',compress=True)
