"""Stage 5: pose and animate the rig, export the game GLB. Arms are solved onto the weapon grips."""
import bpy,sys,math
from mathutils import Vector as V, Matrix as M, Quaternion as Q
S,TEAM=sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=S+f'/work/s4_{TEAM}.blend')
sc=bpy.context.scene; rig=bpy.data.objects['Rig']; op=bpy.data.objects['Operator']; pb=rig.pose.bones; R=math.radians
sc.render.fps=30
for b in pb: b.rotation_mode='QUATERNION'
rest={b.name:b.bone.matrix_local.copy() for b in pb}
upd=bpy.context.view_layer.update
def reset():
    for b in pb: b.matrix_basis=M()
    upd()
def aim(b,head,direction,ref_rest,ref):
    """Point bone b (armature space) along direction; ref_rest is a rest-space side vector that must land near ref."""
    d=direction.normalized(); y0=(rest[b.name].to_3x3()@V((0,1,0))).normalized()
    def frame(y,s): s=(s-y*s.dot(y)).normalized(); return M((y,s,y.cross(s))).transposed()
    r=frame(d,ref)@frame(y0,ref_rest).transposed()@rest[b.name].to_3x3()
    b.matrix=M.Translation(head)@r.to_4x4(); upd()
def limb(a,b,target,pole):
    A,B=pb[a],pb[b]; h=A.head.copy(); la,lb=A.bone.length,(rest[b].to_3x3()@V((0,B.bone.length,0))).length
    d=target-h; L=min(d.length,(la+lb)*.998); d.normalize(); x=(la*la-lb*lb+L*L)/(2*L); y=math.sqrt(max(0,la*la-x*x)); p=(pole-d*pole.dot(d)).normalized()
    k=h+d*x+p*y; t=h+d*L; return h,k,t,p
def rs(v): return V(v)
def leg(s,ankle,toe_dir,pole=V((0,-1,0)),foot_pitch=0):
    x=1 if s=='L' else -1; h,k,t,p=limb(f'Thigh_{s}',f'Shin_{s}',ankle,pole)
    aim(pb[f'Thigh_{s}'],h,k-h,V((0,-1,0)),p); aim(pb[f'Shin_{s}'],pb[f'Shin_{s}'].head.copy(),t-k,V((0,-1,0)),p)
    f=pb[f'Foot_{s}']; y0=(rest[f.name].to_3x3()@V((0,1,0))); c=math.radians(foot_pitch); td=V(toe_dir).normalized()
    # keep the sole's rest pitch, then rotate about the lateral axis
    drop=math.asin(-y0.normalized().z); ang=-drop+c; d=V((td.x*math.cos(ang),td.y*math.cos(ang),math.sin(ang)))
    aim(f,f.head.copy(),d,V((0,0,1)),V((0,0,1)))
def finger_curl(s,curl,thumb=(20,25,20)):
    """Bend each finger joint toward the palm by degrees."""
    x=1 if s=='L' else -1
    a=(rest[f'Hand_{s}'].to_3x3()@V((0,1,0))).normalized(); palm=V((-x,0,0)); 
    for f,c in curl.items():
        for i in range(3):
            b=pb[f'{f}{i+1}_{s}']; r=rest[b.name].to_3x3(); y=(r@V((0,1,0))).normalized(); ax=y.cross(palm).normalized(); b.rotation_quaternion=Q(r.inverted()@ax,R(c[i]))
    for i in range(3):
        b=pb[f'Thumb{i+1}_{s}']; r=rest[b.name].to_3x3(); y=(r@V((0,1,0))).normalized(); ax=y.cross(V((-x*.4,.0,-.9))).normalized(); b.rotation_quaternion=Q(r.inverted()@ax,R(thumb[i]))
    upd()
def hand(s,wrist,point,palm,pole,twist=.5):
    """Place a wrist, aim the hand along `point` with its palm facing `palm`."""
    x=1 if s=='L' else -1; h,k,t,p=limb(f'UpperArm_{s}',f'ForeArm_{s}',wrist,pole)
    pr=V((-x,0,0)) # palms face the body at rest
    aim(pb[f'UpperArm_{s}'],h,k-h,V((0,1,0)),-p if False else (k-(h+t)/2).normalized()*-1 if False else V((0,1,0)).lerp((k-(h+t)/2).normalized(),.75))
    fd=(t-k).normalized(); f0=pb[f'UpperArm_{s}'].matrix.to_3x3()@rest[f'UpperArm_{s}'].to_3x3().inverted()@pr
    aim(pb[f'ForeArm_{s}'],pb[f'ForeArm_{s}'].head.copy(),fd,pr,f0.normalized().lerp(V(palm).normalized(),twist))
    b=pb[f'Hand_{s}']; aim(b,b.head.copy(),V(point),pr,V(palm))
# --------------------------------------------------------------- weapon frame: grip sits at the Weapon bone head
# Hands are fitted to the real weapon meshes: the palm slides in until it touches, then each finger closes until it does.
WEAPONS=('carbine','rifle','sniper','shotgun','rocket_launcher','deagle','laser_blade')
from mathutils.bvhtree import BVHTree
import bmesh
with bpy.data.libraries.load(S+'/work/s6.blend') as (src,dst): dst.objects=list(WEAPONS)
def solids(ob):
    """One closest-point tree per closed part, so the distance to their union has a reliable sign."""
    bm=bmesh.new(); bm.from_mesh(ob.data); seen=set(); out=[]
    for f0 in bm.faces:
        if f0 in seen: continue
        st=[f0]; seen.add(f0); part=[]
        while st:
            f=st.pop(); part.append(f)
            for v in f.verts:
                for g in v.link_faces:
                    if g not in seen: seen.add(g); st.append(g)
        vs=list({v for f in part for v in f.verts}); ix={v:i for i,v in enumerate(vs)}
        out.append(BVHTree.FromPolygons([v.co.copy() for v in vs],[[ix[v] for v in f.verts] for f in part])); vol=sum(f.calc_center_median().dot(f.normal)*f.calc_area() for f in part)
        if vol<=0: print('inside-out part in',ob.name,len(part))
    bm.free(); return out
SOLID={o.name:solids(o) for o in dst.objects}
def gap(weapon,p):
    best=1
    for t in SOLID[weapon]:
        co,n,_,d=t.find_nearest(p,best)
        if co: best=min(best,-d if (p-co).dot(n)<-.5*d else d) # beside a sharp edge the dot is ~0, which is outside
    return best
def gun():
    """Origin and orientation of the held weapon in armature space."""
    return pb['Weapon'].head.copy(),(pb['Weapon'].matrix@rest['Weapon'].inverted()).to_3x3()
FINGER=.0082; CURL_RATE={'Thumb':(.7,1,1)}; CURL_MAX={'Thumb':(30,45,50)}
def close(weapon,s,names,start=None):
    """Curl fingers a little at a time; a joint stops as soon as anything beyond it would enter the weapon."""
    x=1 if s=='L' else -1; o,r=gun(); ri=r.inverted(); H=pb[f'Hand_{s}'].matrix.copy()
    for f in names:
        bones=[f'{f}{i}_{s}' for i in(1,2,3)]; ax=[]
        for b in bones:
            m=rest[b].to_3x3(); y=(m@V((0,1,0))).normalized(); ax.append(m.inverted()@y.cross(V((-x,0,0)) if f!='Thumb' else V((-x*.4,0,-.9))).normalized())
        def chain(a):
            m=H; parent=f'Hand_{s}'; pts=[]
            for i,b in enumerate(bones):
                m=m@rest[parent].inverted()@rest[b]@Q(ax[i],R(a[i])).to_matrix().to_4x4(); parent=b; n=pb[b].bone.length
                pts.append([ri@(m@V((0,n*k,0))-o) for k in(.35,.7,1)])
            return pts
        lim=CURL_MAX.get(f,(82,98,62)); rate=CURL_RATE.get(f,(1,1.15,.8)); a=list((start or {}).get(f,(-16,0,0) if f!='Thumb' else (-10,0,0))); live=[True]*3; step=1.5
        while a[0]>-34 and min(gap(weapon,q) for seg in chain(a) for q in seg)<FINGER: a[0]-=2
        while any(live):
            for i in range(3):
                if not live[i]: continue
                t=a[:]; t[i]=min(lim[i],a[i]+step*rate[i])
                if t[i]==a[i] or min(gap(weapon,q) for seg in chain(t)[i:] for q in seg)<FINGER: live[i]=False
                else: a=t
        for i,b in enumerate(bones): pb[b].rotation_quaternion=Q(ax[i],R(a[i]))
        print('grip',weapon,s,f,[round(q) for q in a])
    upd()
def seat(weapon,s,wrist,point,palm):
    """Slide a hand along its palm normal until the palm rests on the weapon; returns the wrist in weapon space."""
    x=1 if s=='L' else -1; d,n=V(point).normalized(),V(palm); n=(n-d*n.dot(d)).normalized(); lat=d.cross(n)*x*-1
    pad=[d*a+n*.0135+lat*b for a in(.030,.045,.060) for b in(-.012,.004,.020)]; w=V(wrist)-n*.10
    for _ in range(80):
        g=min(gap(weapon,w+q) for q in pad)
        if g<.0006: break
        w+=n*g*.9
    else: print('palm never touched',weapon,s)
    return w
# support hand: wrist near this point (weapon space), pointing this way, palm this way
CRADLE=dict(point=(-.80,-.60,-.02),palm=(-.12,.0,1))
SUPPORT={w:dict(CRADLE,at=(.040,y)) for w,y in(('carbine',-.205),('rifle',-.222),('sniper',-.205),('shotgun',-.215),('rocket_launcher',-.170))}
seats={}
def reached(weapon,s,want):
    d=(pb[f'Hand_{s}'].head-want).length
    if d>.004 and (weapon,s,'far') not in seats: seats[weapon,s,'far']=d; print('out of reach',weapon,s,round(d,3))
def arms(weapon,reload=0.0,shoulder=None):
    """Pose both arms on a weapon. `shoulder` (weapon space) relocates the support shoulder for the first-person view."""
    o,r=gun(); W=lambda p:o+r@V(p); D=lambda v:r@V(v)
    def place(s,at,point,palm,pole,key=None,**kw):
        k=(weapon,s)
        if k not in seats: seats[k]=seat(weapon,s,at,point,palm)
        hand(s,W(seats[k]),D(point),D(palm),V(pole),**kw); reached(weapon,s,W(seats[k]))
    four=('Index','Middle','Ring','Pinky')
    if weapon=='laser_blade':
        place('R',(-.03,.080,-.052),(.02,-1,-.20),(1,.05,0),(-.75,.35,-.75)); close(weapon,'R',four+('Thumb',))
        place('L',(.03,.118,-.150),(-.02,-1,-.20),(-1,.05,0),(.8,.25,-.8)); close(weapon,'L',four+('Thumb',))
        return
    if weapon=='deagle':
        place('R',(-.012,.085,-.060),(.05,-1,.18),(1,0,0),(-.75,.35,-.75))
        finger_curl('R',{'Index':(12,30,18)},(8,8,4)); close(weapon,'R',four[1:])
        hand('L',W((.052,.070,-.082)),D((-.42,-.92,.12)),D((-.90,.36,.10)),V((.8,.25,-.8)))
        finger_curl('L',{'Index':(45,62,35),'Middle':(48,66,38),'Ring':(50,68,38),'Pinky':(52,70,40)},(6,6,4))
        return
    if shoulder: c=pb['Clavicle_L']; c.matrix=M.Translation(W(shoulder)-pb['UpperArm_L'].head)@c.matrix; upd()
    else: turn('Clavicle_L',(0,0,1),-26) # support shoulder reaches forward
    place('R',(-.030,.085,-.055),(.10,-1,.02),(1,.08,0),(-.80,.30,-.70))
    finger_curl('R',{'Index':(10,34,20)},(8,10,6)); close(weapon,'R',four[1:])
    h=SUPPORT[weapon]; k=(weapon,'L')
    if k not in seats: seats[k]=seat(weapon,'L',(*h['at'],-.03),h['point'],h['palm'])
    m=V((.050,-.050,-.215)); hand('L',W(seats[k].lerp(m,reload)),D(V(h['point']).lerp(V((-.5,-.75,.35)),reload)),D(V(h['palm']).lerp(V((-.8,-.1,.5)),reload)),V((.75,.25,-.95)))
    if reload<=0: reached(weapon,'L',W(seats[k])); close(weapon,'L',four+('Thumb',))
    else: finger_curl('L',{'Index':(38,48,26),'Middle':(42,52,28),'Ring':(44,54,30),'Pinky':(46,56,32)},(4,4,2))
def turn(b,ax,deg,frame='arm'):
    """Rotate a bone about an armature-space axis."""
    p=pb[b]; h=p.head.copy(); p.matrix=M.Translation(h)@M.Rotation(R(deg),4,V(ax))@M.Translation(-h)@p.matrix; upd()
def stand(bob=0,sway=0,lean=0,drop=.035,yaw=16,twist=0):
    """Bladed rifle stance: pelvis opened to the right, chest squared to the sights."""
    h=pb['Hips']; h.location=rest['Hips'].to_3x3().inverted()@V((sway,.0,-drop+bob)); upd()
    turn('Hips',(0,0,1),-yaw+twist); turn('Spine',(0,0,1),yaw*.5-twist*.5); turn('Chest',(0,0,1),yaw*.5-twist*.5)
    turn('Spine',(1,0,0),5+lean*.5); turn('Chest',(1,0,0),5+lean*.5); turn('Neck',(1,0,0),-3-lean*.4); turn('Head',(1,0,0),-5-lean*.6); turn('Head',(0,1,0),-5)
AN={'L':V((.1735,.0488,.1178)),'R':V((-.1735,.0488,.1178))}
def key(f,names=None):
    for b in pb:
        if names and not names(b.name): continue
        b.keyframe_insert('rotation_quaternion',frame=f)
        if b.name=='Hips': b.keyframe_insert('location',frame=f)
def action(name):
    a=bpy.data.actions.new(name); a.use_fake_user=True; rig.animation_data_create(); rig.animation_data.action=a
    return a
ISARM=lambda n:n.startswith(('Clavicle','UpperArm','ForeArm','Hand','Index','Middle','Ring','Pinky','Thumb')); BODY=lambda n:not ISARM(n) and n!='Weapon'
made=[]
def clip(name,frames,pose,filt):
    a=action(name); last={}
    for f in frames:
        reset(); pose(f)
        for b in pb: # keep quaternions on one hemisphere
            q=b.rotation_quaternion.copy() if b.rotation_mode=='QUATERNION' else None
            if b.name in last and last[b.name].dot(q)<0: q.negate(); b.rotation_quaternion=q
            last[b.name]=q
        key(f,filt)
    made.append((name,a))
def p_idle(f):
    t=f/90*2*math.pi; stand(bob=.004*math.sin(t),lean=.6*math.sin(t+.5))
    leg('L',V((.135,-.150,.1178)),(.14,-1,0)); leg('R',V((-.165,.165,.1178)),(-.55,-.85,0),pole=V((-.25,-1,0)))
def gait(f,n,stride,lift,drop,lean,crouch=False):
    t=f/n; a=t*2*math.pi
    stand(bob=(-.022 if not crouch else -.010)*math.cos(2*a+.6),sway=.012*math.sin(a),lean=lean,drop=drop,yaw=8,twist=9*math.sin(a))
    for s,ph in(('L',0),('R',.5)):
        x=1 if s=='L' else -1; u=(t+ph)%1
        if u<.42: # planted, sliding back under the body
            k=u/.42; y=-stride+2*stride*k; z=0; pitch=(1-k)**3*14-max(0,k-.6)/.4*24
        else:
            k=(u-.42)/.58; e=k*k*(3-2*k); y=stride-2*stride*e; z=lift*math.sin(math.pi*min(1,k*1.08))**1.0 if k<.93 else lift*math.sin(math.pi*.93*1.08)*(1-k)/.07; pitch=-24-26*math.sin(math.pi*min(1,k*1.5))*(k<.67)+38*max(0,(k-.35)/.65)
        z+=max(0,-pitch)/24*.030
        leg(s,V((x*.105,.03+y,.1178+z)),(x*.10,-1,0),pole=V((x*.12,-1,0)),foot_pitch=pitch)
def p_run(f): gait(f,20,.36,.22,.075,7)
def p_crouch(f):
    t=f/90*2*math.pi; stand(bob=.003*math.sin(t),lean=9,drop=.45,yaw=14)
    leg('L',V((.140,-.235,.1178)),(.12,-1,0),pole=V((.22,-1,.25))); leg('R',V((-.165,.215,.165)),(-.18,-1,0),pole=V((-.35,-1,-.15)),foot_pitch=-42)
def p_cwalk(f): gait(f,28,.20,.08,.41,11,True)
def p_death(f):
    k=min(1,f/20); e=k*k; g=min(1,max(0,(f-3)/17)); r=g*g*(3-2*g)
    stand(drop=.035+.30*r,yaw=14*(1-r))
    h=pb['Hips']; h.location=rest['Hips'].to_3x3().inverted()@V((.03*r,.42*r,-.035-.755*r**1.4-(.02*math.sin(max(0,f-20)/6*math.pi)*-1 if 20<f<26 else 0))); upd()
    turn('Hips',(1,0,0),-86*r); turn('Spine',(1,0,0),-6+10*r-22*math.sin(math.pi*min(1,k*1.2))*(1-r)); turn('Chest',(0,0,1),-8*r); turn('Head',(1,0,0),14*math.sin(math.pi*k)-8*r); turn('Head',(0,1,0),24*r)
    for s in 'LR':
        x=1 if s=='L' else -1; a0=V((.135,-.15,.1178)) if s=='L' else V((-.165,.165,.1178)); a1=V((.20,-.40,.115)) if s=='L' else V((-.17,-.30,.12))
        leg(s,a0.lerp(a1,r)+V((0,0,.05*math.sin(math.pi*r))),(x*.5*r+x*.1,-1,.0),pole=V((x*(.2+.5*r),-1*(1-.55*r),.9*r)),foot_pitch=62*r)
def p_armdeath(f):
    r=min(1,f/18); r=r*r*(3-2*r); arms('rifle') if r<.02 else None
    if r>=.02:
        arms('rifle'); ch=pb['Chest'].matrix.to_3x3()@rest['Chest'].to_3x3().inverted()
        for s in 'LR':
            x=1 if s=='L' else -1; w0=pb[f'Hand_{s}'].head.copy(); sh=pb[f'UpperArm_{s}'].head.copy(); w1=sh+ch@V((x*.40,-.05+.10*r,-.20 if s=='L' else .12)); 
            hand(s,w0.lerp(w1,r),ch@V((x*.8,-.2,-.3)).lerp(ch@V((x*.9,.0,-.2 if s=='L' else .3)),r),ch@V((-x*.2*(1-r),-1,0)),ch@V((x*.4,.6,-.5)))
            finger_curl(s,{k:(22,28,18) for k in('Index','Middle','Ring','Pinky')},(6,6,4))
clip('idle',range(0,91,15),p_idle,BODY); clip('run',range(0,21),p_run,BODY); clip('crouch',range(0,91,15),p_crouch,BODY); clip('crouchwalk',range(0,29,1),p_cwalk,BODY); clip('death',range(0,31,1),p_death,BODY)
# arms ride on the chest, so one frame each is enough whatever the legs do
for w in WEAPONS: clip('arms_'+w,(0,1),lambda f:arms(w),ISARM)
def rl(f):
    k=f/45; s=lambda a,b:max(0,min(1,(k-a)/(b-a))); u=s(.05,.28); d=s(.70,.95); q=u*u*(3-2*u)*(1-d*d*(3-2*d)); arms('rifle',reload=q+.10*math.sin(math.pi*s(.35,.65))*q)
clip('arms_reload',range(0,46,3),rl,ISARM); clip('arms_death',range(0,31,2),p_armdeath,ISARM)
ad=rig.animation_data; ad.action=None
for n,a in made:
    tr=ad.nla_tracks.new(); tr.name=n; st=tr.strips.new(n,0,a); tr.mute=True
# ---- export
import os
OUT=S+'/work/out'; os.makedirs(OUT,exist_ok=True)
mat0=op.data.materials[0]; op.data.materials.clear()
reset(); rig.name='Operator_Rig'
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); op.select_set(True); bpy.context.view_layer.objects.active=rig
bpy.ops.export_scene.gltf(filepath=OUT+f'/operator-{TEAM}.glb',export_format='GLB',use_selection=True,export_yup=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_force_sampling=True,export_optimize_animation_size=True,export_def_bones=False,export_materials='NONE',export_skins=True,export_influence_nb=4,export_morph=False,export_rest_position_armature=True)
# first-person arms: this character's own sleeves and hands, frozen around the grip; the support arm enters from below the screen
names={g.index:g.name for g in op.vertex_groups}; fps=[]
aw=[sum(g.weight for g in v.groups if names[g.group].startswith(('ForeArm','Hand','Index','Middle','Ring','Pinky','Thumb')))+1.0*sum(g.weight for g in v.groups if names[g.group].startswith('UpperArm')) for v in op.data.vertices]
upw=[sum(g.weight for g in v.groups if names[g.group].startswith(('UpperArm','Clavicle'))) for v in op.data.vertices]
for kind in WEAPONS:
    reset(); arms(kind,shoulder=(.155,.195,-.29)); dg=bpy.context.evaluated_depsgraph_get(); me=bpy.data.meshes.new_from_object(op.evaluated_get(dg),depsgraph=dg); o0=pb['Weapon'].head.copy()
    bm=bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); up={v:upw[v.index] for v in bm.verts}; bmesh.ops.delete(bm,geom=[v for v in bm.verts if aw[v.index]<.5],context='VERTS')
    seen=set()
    for v0 in list(bm.verts):
        if v0 in seen: continue
        st=[v0]; seen.add(v0); c=[]
        while st:
            q=st.pop(); c.append(q)
            for e in q.link_edges:
                w=e.other_vert(q)
                if w not in seen: seen.add(w); st.append(w)
        if len(c)<200 and sum(up[q] for q in c)/len(c)>.5: bmesh.ops.delete(bm,geom=c,context='VERTS')
    for v in bm.verts: v.co-=o0
    bm.to_mesh(me); bm.free(); ob=bpy.data.objects.new(f'Arms_{TEAM}_{kind}',me); sc.collection.objects.link(ob); fps.append(ob); print(ob.name,len(me.polygons))
bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in fps]
bpy.ops.export_scene.gltf(filepath=OUT+f'/arms-{TEAM}.glb',export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_materials='NONE',export_skins=False)
for o in fps: o.hide_render=True
op.data.materials.append(mat0); reset(); bpy.ops.wm.save_as_mainfile(filepath=S+f'/work/s5_{TEAM}.blend',compress=True)
print('clips',[n for n,_ in made])
