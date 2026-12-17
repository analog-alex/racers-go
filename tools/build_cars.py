"""Run with Blender --background --factory-startup --python tools/build_cars.py.
Design coordinates are metres, Y up, nose along -Z. Export a chassis, exterior cockpit and
four axle-centred wheel nodes, batching parts by material within each node.
"""
from pathlib import Path
from math import sin, cos, pi, copysign
import bpy
import bmesh
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'public' / 'models'
TAU = pi * 2
bpy.ops.wm.read_factory_settings(use_empty=True)
mats = []
parts = []

def paint(name, rgb, rough=.32, metal=False, glow=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    rgba = [((int(rgb[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4)] + [1]
    p.inputs['Base Color'].default_value = rgba
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = int(metal)
    if glow:
        p.inputs['Emission Color'].default_value = rgba
        p.inputs['Emission Strength'].default_value = glow
    mats.append(m)
    return len(mats)-1

ivory = paint('Porcelain','fff6e2',.21)
teal = paint('Petrol','00616b',.22)
gold = paint('Champagne alloy','ffc477',.31,True)
black = paint('Obsidian','202431',.21)
yellow = paint('Signal','ffbf00',.25)
rubber = paint('Rubber','21212a',.67)
carbon = paint('Graphite','141821',.44)
void = paint('Recess','080b11',.9)
steel = paint('Titanium','acb7be',.25,True)
visor = paint('Iridium','ff8633',.15,True)
red = paint('Rear LED','ff1020',.18,False,1.8)
brake = paint('Caliper','cc1426')

def mesh(verts, faces, mat, smooth=False, bevel=0):
    data = bpy.data.meshes.new("Surface")
    data.from_pydata([(x,-z,y) for x,y,z in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
    for f in bm.faces:
        f.smooth = smooth
    bm.to_mesh(data)
    bm.free()
    data.materials.append(mats[mat])
    obj = bpy.data.objects.new('GEO-part',data)
    bpy.context.collection.objects.link(obj)
    parts.append(obj)

def bundle(name, pivot=(0,0,0)):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts)>1:
        bpy.ops.object.join()
    obj = parts[0]
    obj.name = 'GEO-'+name
    obj.data.name = name
    x,y,z = pivot
    obj.location = (x,-z,y)
    parts.clear()
    return obj

def skin(rows, mat, smooth=True, caps=True):
    n = len(rows[0])
    faces = [(j+i,j+(i+1)%n,j+n+(i+1)%n,j+n+i)
             for j in range(0,n*(len(rows)-1),n) for i in range(n)]
    if caps:
        faces.extend([tuple(range(n)),tuple(range(n*(len(rows)-1),n*len(rows)))])
    mesh(sum(rows,[]),faces,mat,smooth)

def box(c, size, mat, bevel=0, angle=0):
    x,y,z = c
    w,h,d = (v/2 for v in size)
    verts = [(x+i,y+j*cos(angle)-k*sin(angle),z+k*cos(angle)+j*sin(angle))
             for k in (-d,d) for i,j in [(-w,-h),(w,-h),(w,h),(-w,h)]]
    mesh(verts,[(0,1,2,3),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)],mat,False,bevel)

def rod(a,b,r,mat,n=8):
    axis = Vector(b)-Vector(a)
    u = axis.orthogonal().normalized()*r
    v = axis.normalized().cross(u)
    rings = [[Vector(p)+cos(i*TAU/n)*u+sin(i*TAU/n)*v for i in range(n)] for p in (a,b)]
    skin(rings,mat)

def spow(a,p):
    return copysign(abs(a)**p,a)

def loft(rows,mat,p=.55,n=24):
    # Station: depth, centre x, half width, sill, crown
    skin([[(x+w*spow(cos(i*TAU/n),p),(a+b)/2+(b-a)/2*spow(sin(i*TAU/n),p),z)
           for i in range(n)] for z,x,w,a,b in rows],mat)

def oval(c,size,mat):
    x,y,z = c
    w,h,d = size
    loft([(z-d*cos(a),x,w*sin(a),y-h*sin(a),y+h*sin(a))
          for a in [.01]+[i*pi/12 for i in range(1,12)]+[pi-.01]],mat,1)

def wheel(side, front, pos, modern):
    chassis = parts.copy()
    parts.clear()
    r = pos[1]
    w = .155 if front else .205
    rim = .226 if modern else .188
    ring = yellow if modern else ivory
    def lathe(profile,mat,n=48):
        skin([[(side*x,radius*cos(a),radius*sin(a)) for x,radius in profile]
              for a in [i*TAU/n for i in range(n+1)]],mat,True,False)
    lathe([(-w+.02,rim-.01),(-w,rim+.04),(-w,r-.034),(-w+.012,r-.01),(-w+.04,r),
           (w-.04,r),(w-.012,r-.01),(w,r-.034),(w,rim+.04),(w-.02,rim-.01)],rubber)
    for x in (w,-w):
        lathe([(x-.002,r-.05),(x+.002,r-.05),(x+.002,r-.042),(x-.002,r-.042)],ring)
    lathe([(-w+.012,rim),(w,rim),(w,rim-.013),(w-.06,rim-.018),(-w+.012,rim-.018)],gold)
    rod((-w*side,0,0),((w-.058)*side,0,0),rim-.019,carbon,32)
    rod(((w-.056)*side,0,0),((w-.05)*side,0,0),rim*.73,steel,28)
    for i in range(10):
        a = i*TAU/10
        rod(((w-.034)*side,.041*cos(a),.041*sin(a)),
            ((w-.014)*side,(rim-.008)*cos(a),(rim-.008)*sin(a)),
            .015,gold,6)
    rod(((w-.052)*side,0,0),(w*side,0,0),.059,carbon,16)
    rod((w*side,0,0),((w+.004)*side,0,0),.031,brake,8)
    for i in range(3):
        a = i*TAU/3
        for j in range(4):
            t = a+.073*j
            rod(((w+.001)*side,(r-.092)*cos(t),(r-.092)*sin(t)),
                ((w+.001)*side,(r-.067)*cos(t+.035),(r-.067)*sin(t+.035)),.006,ring,5)
    obj = bundle(('Front' if front else 'Rear')+('L' if side<0 else 'R'),pos)
    obj['radius'] = r
    parts.extend(chassis)

def formula(modern):
    body,sidepod,trim = (black,black,yellow) if modern else (ivory,teal,gold)
    front = -1.65 if modern else -1.52
    back = 1.77 if modern else 1.61
    # Tapered survival cell, lower plank and rising engine cowl.
    nose = [(-2.66,0,.085,.16,.235),(-2.57,0,.135,.14,.29),(-2.18,0,.155,.20,.38),
            (-1.6,0,.19,.26,.505),(-.95,0,.253,.205,.604),(-.57,0,.32,.11,.647),
            (-.27,0,.345,.09,.63),(.44,0,.348,.09,.655),(1.2,0,.24,.14,.55),
            (1.66,0,.18,.2,.485),(2.12,0,.13,.24,.405)]
    if modern:
        nose = [(z,x,w*1.065,a*.81,b-.045 if z<-.6 else b) for z,x,w,a,b in nose]
    loft(nose,body,.46 if modern else .84)
    loft([(z,0,w*.21,b-.016,b+.005) for z,x,w,a,b in nose],trim,.4,12)
    loft([(-.96,0,.255,.058,.11),(-.73,0,.775,.052,.11),(-.32,0,.824,.052,.108),
          (1.32,0,.78,.052,.13),(1.6,0,.54,.06,.14),(2.27,0,.51,.14,.238)],carbon,.25)
    loft([(.195,0,.23,.49,.82),(.31,0,.295,.46,1.005),(.58,0,.29,.4,.968),
          (.95,0,.255,.36,.845),(1.45,0,.155,.34,.64),(1.98,0,.08,.33,.495)],body,.83)
    loft([(.205,0,.09,.925,1.05),(.39,0,.12,.934,1.055),(.65,0,.086,.89,.972),
          (1.39,0,.045,.644,.708),(1.92,0,.022,.49,.537)],trim,.65,16)
    loft([(.178,0,.117,.86,1.036),(.25,0,.138,.85,1.05),(.49,0,.1,.86,.993)],trim)
    loft([(.166,0,.094,.878,1.018),(.186,0,.094,.878,1.018)],void)
    if modern:
        # Tall blade behind the airbox with a narrow upper stripe.
        loft([(.422,0,.026,.824,1.032),(.8,0,.022,.7,.981),
              (1.24,0,.014,.56,.903),(1.54,0,.009,.52,.85)],black,.24,12)
        rod((0,1.026,.42),(0,.848,1.538),.012,yellow)
    rod((0,.975,.375),(0,1.11,.375),.022,carbon)
    box((0,1.123,.375),(.25,.055,.071),carbon,.02)
    # Swap the exterior driver and halo for the detailed onboard assembly.
    shell = parts.copy()
    parts.clear()
    halo = carbon if modern else ivory
    oval((0,.619,-.08),(.253,.088,.443),carbon)
    oval((0,.68,.007),(.145,.159,.156),yellow if modern else teal)
    oval((0,.72,-.03),(.147,.063,.149),visor)
    oval((0,.778,.005),(.13,.072,.135),ivory)
    for s in [-1,1]:
        path = [(0,.783,-.444),(.164*s,.803,-.369),(.25*s,.805,-.234),(.282*s,.797,.067),(.24*s,.737,.285)]
        for a,b in zip(path,path[1:]):
            rod(a,b,.026,halo)
        rod((s*.25,.55,-.482),(s*.47,.674,-.394),.017,carbon)
        box((s*.484,.685,-.39),(.166,.072,.084),trim,.026)
        box((s*.484,.683,-.345),(.13,.045,.009),steel,.003)
    rod((0,.61,-.459),(0,.787,-.443),.024,halo)
    bundle('ExteriorCockpit')
    parts.extend(shell)
    for s in [-1,1]:
        # Undercut sidepods. Flared mouth with contrasting rolled lip.
        pod = [(-.646,.493,.218,.323,.559),(-.558,.503,.261,.243,.594),(-.19,.504,.286,.167,.602),
               (.24,.484,.293,.156,.566),(.71,.445,.265,.15,.457),(1.24,.317,.194,.142,.355),(1.55,.272,.133,.17,.29)]
        if modern:
            pod = [(z,x+.032,w*1.09,a+.025,b+.032) for z,x,w,a,b in pod]
            for i in range(3):
                box((s*(.735+i*.037),.127,-.12),(.018,.122,.922),carbon,.008,.024)
            # Yellow lightning stroke slashed along each sidepod.
            loft([(-.555,s*.786,.014,.301,.367),(-.176,s*.842,.017,.399,.48),
                  (.105,s*.847,.014,.494,.515),(.44,s*.817,.012,.417,.444),
                  (.721,s*.769,.012,.377,.389)],yellow,.37,8)
        loft([(z,x*s,w,a,b) for z,x,w,a,b in pod],sidepod,.42 if modern else .59)
        loft([(z,(x+w*.74)*s,w*.23,b-.068,b-.027) for z,x,w,a,b in pod],trim,.45,12)
        loft([(-.662,s*.495,.185,.347,.537),(-.638,s*.495,.186,.347,.537)],void)
        for i in range(6):
            box((.524*s,(.624 if modern else .592)-i*.008,.061+i*.077),(.187,.018,.036),carbon,.007,.12)
        # Double wishbones, pushrods, steering arms and uprights stay on chassis.
        for axle in [front,back]:
            for y in [.24,.458]:
                for d in [-.367,.343]:
                    rod((s*.143,y,axle+d),(s*.79,y*.83+.053,axle),.022,carbon)
            rod((s*.17,.49,axle-.12),(s*.757,.235,axle),.019,steel)
            rod((s*.14,.345,axle+.28),(s*.77,.343,axle+.063),.018,carbon)
        # Wing fences
        box((.955*s,.179,-2.323),(.031,.248,.646),sidepod,.013)
        box((.956*s,.311,-2.316),(.033,.023,.639),trim,.009)
        if modern:
            loft([(1.86,s*.552,.018,.593,.872),(1.996,s*.552,.022,.478,1.015),
                  (2.483,s*.552,.022,.561,1.015)],black,.27,12)
        else:
            box((.556*s,.751,2.185),(.037,.524,.614),sidepod,.018)
        box((.556*s,1.02,2.185),(.04,.023,.61),trim,.009)
        rod((s*.146,.298,1.98),(s*.146,.828,2.19),.033,carbon)
        box((s*.533,.685,2.501),(.025,.206,.014),red,.005)
        wheel(s,True,(s*.835,.354,front),modern)
        wheel(s,False,(s*.799,.374,back),modern)
    for i in range(3):
        box((0,.092+.058*i,-2.54+.176*i),(1.93,.038,.236),sidepod if i!=1 else carbon,.016,-.15)
        box((0,.115+.058*i,-2.44+.176*i),(1.92,.013,.032),trim,.006,-.15)
    for x in [-.77,-.49,.49,.77]:
        box((x,.16,-2.366),(.016,.16,.403),carbon,.006,-.19)
    # Rear plane, flap, DRS actuator and ground-effect diffuser vanes.
    box((0,.795,2.103),(1.11,.072,.365),sidepod,.029,-.32)
    box((0,.921,2.364),(1.11,.055,.281),body,.022,-.64)
    box((0,.92,2.465),(1.115,.182,.06),body,.015)
    box((0,1.01,2.473),(1.112,.028,.045),trim,.011)
    box((0,.905,2.183),(.069,.075,.22),carbon,.024,-.36)
    box((0,.482,2.19),(1.104,.032,.246),carbon,.012,-.24)
    for i in range(-4,5):
        box((i*.123,.124,2.075),(.017,.152,.486),carbon,.006,-.108)
    rod((0,.421,1.9),(0,.421,2.357),.084,steel,24)
    rod((0,.421,2.352),(0,.421,2.36),.07,void,24)
    box((0,.283,2.319),(.129,.145,.105),carbon,.016)
    for i in range(4):
        box((0,.246+i*.027,2.375),(.096,.018,.01),red,.004)

for name in ['formula-car','retro-force']:
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    formula(name=='retro-force')
    bundle('Chassis')
    path=OUT/(name+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_apply=True,
                              export_yup=True,export_extras=True,export_animations=False)
    print(name,path.stat().st_size,sum(len(o.data.loop_triangles) for o in bpy.context.scene.objects))
