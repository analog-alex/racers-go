"""Run with Blender --background --factory-startup --python tools/build_cars.py.
Design coordinates are metres, Y up, nose along -Z. Export a chassis, exterior cockpit and
four axle-centred wheel nodes, batching parts by material within each node.
"""
from pathlib import Path
from math import sin, cos, pi, copysign
import bpy
import bmesh
import numpy as np
from mathutils import Color, Vector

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
    p.inputs['Metallic'].default_value = float(metal)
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
scarlet = paint('Scarlet','e50919',.24)
lemon = paint('Sunburst','ffda12',.26)
gunmetal = paint('Gunmetal','545462',.27,True)
silver = paint('Satin grey','999da3',.35,.42)
mint = paint('Mint','17edc6',.25)
navy = paint('Midnight blue','102962',.26)
cobalt = paint('Cobalt','185bff',.24)
ice = paint('Ice','cbebff',.23)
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

def wheel(side, front, pos, modern, alloy, rim_trim):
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
    lathe([(-w+.012,rim),(w,rim),(w,rim-.013),(w-.06,rim-.018),(-w+.012,rim-.018)],alloy)
    if rim_trim is not None:
        lathe([(w,rim),(w+.002,rim),(w+.002,rim-.007),(w,rim-.007)],rim_trim)
    rod((-w*side,0,0),((w-.058)*side,0,0),rim-.019,carbon,32)
    rod(((w-.056)*side,0,0),((w-.05)*side,0,0),rim*.73,steel,28)
    for i in range(10):
        a = i*TAU/10
        rod(((w-.034)*side,.041*cos(a),.041*sin(a)),
            ((w-.014)*side,(rim-.008)*cos(a),(rim-.008)*sin(a)),
            .015,alloy,6)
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

def swept_sidepod(s,body,trim):
    # High inlet, full shoulder and a steep ramp down to the rear floor.
    pod = [(-.65,.49,.221,.335,.558),(-.54,.51,.269,.29,.611),(-.22,.54,.297,.218,.633),
           (.16,.537,.309,.191,.616),(.48,.526,.298,.169,.523),(.82,.452,.254,.15,.369),
           (1.21,.326,.194,.142,.296),(1.54,.26,.125,.176,.275)]
    loft([(z,s*x,w,a,b) for z,x,w,a,b in pod],body,.42)
    pod_mesh = parts[-1]
    # Follow the shoulder's cross-section so the stripes wrap onto the top.
    def stripe(mat,centres,widths):
        band = []
        for (z,x,w,a,b),centre,width in zip(pod,centres,widths,strict=True):
            angles = [centre+width*i/3 for i in range(-3,4)]
            band.append([(s*(x+(w+offset)*cos(t)**.42), (a+b)/2+((b-a)/2+offset)*sin(t)**.42,z)
                         for offset,arc in [(.004,angles),(-.008,reversed(angles))] for t in arc])
        skin(band,mat)
    if body == silver:
        stripe(carbon,[.54]*8,[.045,.24,.31,.34,.33,.28,.16,.01])
        stripe(trim,[.97]*8,[.03,.085,.085,.085,.085,.085,.06,.01])
    elif body == navy:
        crest = [.22,.33,.59,.83,1.06,1.22,1.29,1.31]
        stripe(cobalt,crest,[.04,.23,.35,.37,.31,.21,.13,.01])
        stripe(trim,[.10,.61,1.03,1.29,1.47,1.51,1.51,1.47],[.01,.035,.06,.07,.05,.03,.02,.01])
    else:
        stripe(trim,[pi/4]*8,[.04,.29,.48,.54,.45,.31,.14,.01])
    for i in range(6):
        box((.532*s,.61-i*.016,.18+i*.055),(.176,.018,.033),carbon,.006,.28)
    return pod_mesh

def numbered_endplates(s,number,ink,trim):
    # Stencil both rear fences. Keep the digits readable from either side.
    def digit(points):
        skin([[(s*x,.68+.021*v,2.23-s*.021*(u-8+.2*v)) for u,v in points]
              for x in (.57,.576)],ink,False)
    digit([(0,1),(0,9),(1,10),(6,10),(7,9),(7,5),(5,5),(5,8),(2,8),
           (2,2),(5,2),(5,4),(7,4),(7,1),(6,0),(1,0)])
    digit({
        3: [(8,0),(8,2),(13,2),(13,4),(10,4),(10,6),(13,6),(13,8),(8,8),
            (8,10),(14,10),(15,9),(15,6),(14,5),(15,4),(15,1),(14,0)],
        4: [(8,3),(8,10),(10,10),(10,5),(13,5),(13,10),(15,10),(15,0),(13,0),(13,3)],
        5: [(8,0),(8,2),(13,2),(13,4),(8,4),(8,10),(15,10),(15,8),(10,8),
            (10,6),(14,6),(15,5),(15,1),(14,0)],
    }[number])
    # Repeat the halo's three slashes on the front wing tips.
    for i in range(3):
        z = -2.36+i*.071
        skin([[(s*x,.105,z-.067),(s*x,.105,z-.029),(s*x,.253,z+.073),(s*x,.253,z+.035)]
              for x in (.968,.973)],trim,False)

# Body, sidepods, trim, wheel alloy, endplate number.
cars = {
    'formula-car': (ivory,teal,gold,gold,None),
    'retro-force': (black,black,yellow,gold,None),
    'rosso-corsa': (scarlet,scarlet,lemon,gunmetal,3),
    'silver-arc': (silver,silver,mint,gunmetal,4),
    'blue-shift': (navy,navy,ice,steel,5),
}

# Garage badge, sidepod, rear flap, nose and airbox partner.
graphics = {
    'formula-car': ('crownwell', 'Mavero', 'KLYT', 'Orsail'),
    'retro-force': ('hartmere', 'BRAMWICK', 'OXREN', 'Lunivo'),
    'rosso-corsa': ('vespardi', 'VANTELLI', 'OCTARO', 'Zivola'),
    'silver-arc': ('eisenhardt', 'VECTRAIL', 'TQX', 'nuvvi'),
    'blue-shift': ('voltfox', 'FIZZIQ', 'bitloft', 'KOVX'),
}

def printed(paint_id, path):
    # Bake the ink over the underlying paint as an sRGB texture. Opaque paint
    # follows the original mesh and keeps its reflections, even at grazing angles.
    material = mats[paint_id].copy()
    material.name = 'Livery ' + path.stem
    tree = material.node_tree
    base = tree.nodes['Principled BSDF'].inputs['Base Color']
    art = bpy.data.images.load(str(path))
    w,h = art.size
    ink = np.empty((h,w,4), dtype=np.float32)
    art.pixels.foreach_get(ink.ravel())
    # Blank edges keep clamped UVs outside the print at the base colour.
    pad = w//24
    pixels = np.empty((h+2*pad,w+2*pad,4), dtype=np.float32)
    pixels[:,:,:3] = Color(base.default_value[:3]).from_scene_linear_to_srgb()[:]
    pixels[:,:,3] = 1
    alpha = ink[:,:,3:]
    panel = pixels[pad:-pad,pad:-pad,:3]
    panel += alpha * (ink[:,:,:3] - panel)
    image = bpy.data.images.new(material.name, w+2*pad, h+2*pad, alpha=False)
    image.pixels.foreach_set(pixels.ravel())
    image.file_format = 'PNG'
    image.pack()
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = image
    texture.extension = 'EXTEND'
    tree.links.new(texture.outputs['Color'], base)
    return material, (h+2*pad)/(w+2*pad)

def project(obj, material, select, uv):
    # Work in the same Y-up, -Z forward frame as loft(). UVs are per corner
    # so the unprinted faces keep their paint without splitting the surface.
    data = obj.data
    data.materials.append(material)
    layer = data.uv_layers.active or data.uv_layers.new()
    for face in data.polygons:
        depth = face.center.y
        nx,nz,ny = face.normal
        if not select(-depth,nx,ny,-nz):
            continue
        face.material_index = len(data.materials)-1
        for i in face.loop_indices:
            vx,d,vy = data.vertices[data.loops[i].vertex_index].co
            layer.data[i].uv = uv(vx,vy,-d)

def formula(name):
    modern = name != 'formula-car'
    body,sidepod,trim,alloy,number = cars[name]
    badge,partner,wing,secondary = graphics[name]
    sponsors = Path(__file__).parent / 'sponsors'
    crest, aspect = printed(body, OUT.parent / 'images' / 'teams' / (badge+'.webp'))
    # The ivory car needs a light field on its dark teal sidepods.
    primary, _ = printed(body, sponsors / (partner+'.webp'))
    rear, _ = printed(body, sponsors / (wing+'.webp'))
    small, _ = printed(body, sponsors / (secondary+'.webp'))
    swept = number is not None
    accent = cobalt if body == navy else trim
    rim_trim = accent if swept else None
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
    # Face the approaching spectator. End the centre stripe at the badge area.
    crest_depth = .244 * aspect * 1.24  # Foreshortening on the sloped nose.
    project(parts[-1],crest,lambda z,nx,ny,nz: -2.57 < z < -2.18 and ny > .15,
            lambda x,y,z: (.5-x/.244,.5+(z+2.36)/crest_depth))
    project(parts[-1],small,lambda z,nx,ny,nz: -2.18 < z < -1.60 and ny > .15,
            lambda x,y,z: (.5-x/.276,.5+(z+1.84)/.15))
    nose = nose[3:]
    if body in (silver,navy):
        loft([(z,0,w*.32,b-.016,b+.004) for z,x,w,a,b in nose],carbon if body == silver else cobalt,.4,12)
        loft([(z,0,w*.08,b-.008,b+.007) for z,x,w,a,b in nose],trim,.4,12)
    else:
        loft([(z,0,w*.21,b-.016,b+.005) for z,x,w,a,b in nose],trim,.4,12)
    loft([(-.96,0,.255,.058,.11),(-.73,0,.775,.052,.11),(-.32,0,.824,.052,.108),
          (1.32,0,.78,.052,.13),(1.6,0,.54,.06,.14),(2.27,0,.51,.14,.238)],carbon,.25)
    loft([(.195,0,.23,.49,.82),(.31,0,.295,.46,1.005),(.58,0,.29,.4,.968),
          (.95,0,.255,.36,.845),(1.45,0,.155,.34,.64),(1.98,0,.08,.33,.495)],body,.83)
    # Reverse the horizontal projection on the far side to keep the text readable.
    project(parts[-1],small,lambda z,nx,ny,nz: abs(nx) > .15 and z > .3,
            lambda x,y,z: (.5-copysign(1,x)*(z-.773)/.752, .5+(y-.711+.19*(z-.773))/.285))
    loft([(.205,0,.09,.925,1.05),(.39,0,.12,.934,1.055),(.65,0,.086,.89,.972),
          (1.39,0,.045,.644,.708),(1.92,0,.022,.49,.537)],body if swept else trim,.65,16)
    loft([(.178,0,.117,.86,1.036),(.25,0,.138,.85,1.05),(.49,0,.1,.86,.993)],accent)
    loft([(.166,0,.094,.878,1.018),(.186,0,.094,.878,1.018)],void)
    if body in (scarlet,navy):
        loft([(.42,0,.035,.83,1.04),(.86,0,.024,.68,.956),
              (1.38,0,.013,.54,.763),(1.65,0,.008,.48,.603)],body,.24,12)
        rod((0,1.04,.42),(0,.956,.86),.014,trim)
        rod((0,.956,.86),(0,.763,1.38),.014,trim)
    elif modern:
        # Tall blade behind the airbox with a narrow upper stripe.
        loft([(.422,0,.026,.824,1.032),(.8,0,.022,.7,.981),
              (1.24,0,.014,.56,.903),(1.54,0,.009,.52,.85)],body,.24,12)
        rod((0,1.026,.42),(0,.848,1.538),.012,trim)
    rod((0,.975,.375),(0,1.11,.375),.022,carbon)
    box((0,1.123,.375),(.25,.055,.071),carbon,.02)
    # Swap the exterior driver and halo for the detailed onboard assembly.
    shell = parts.copy()
    parts.clear()
    halo = carbon if body == black else body
    oval((0,.619,-.08),(.253,.088,.443),carbon)
    oval((0,.68,.007),(.145,.159,.156),trim if modern else teal)
    oval((0,.72,-.03),(.147,.063,.149),visor)
    oval((0,.778,.005),(.13,.072,.135),accent if swept else ivory)
    for s in [-1,1]:
        path = [(0,.783,-.444),(.164*s,.803,-.369),(.25*s,.805,-.234),(.282*s,.797,.067),(.24*s,.737,.285)]
        for a,b in zip(path,path[1:]):
            rod(a,b,.026,halo)
        rod((s*.25,.55,-.482),(s*.47,.674,-.394),.017,carbon)
        box((s*.484,.685,-.39),(.166,.072,.084),accent,.026)
        box((s*.484,.683,-.345),(.13,.045,.009),steel,.003)
    rod((0,.61,-.459),(0,.787,-.443),.024,halo)
    bundle('ExteriorCockpit')
    parts.extend(shell)
    for s in [-1,1]:
        # Undercut sidepods. Flared mouth with contrasting rolled lip.
        pod = [(-.646,.493,.218,.323,.559),(-.558,.503,.261,.243,.594),(-.19,.504,.286,.167,.602),
               (.24,.484,.293,.156,.566),(.71,.445,.265,.15,.457),(1.24,.317,.194,.142,.355),(1.55,.272,.133,.17,.29)]
        if swept:
            pod_mesh = swept_sidepod(s,sidepod,trim)
        elif modern:
            pod = [(z,x+.032,w*1.09,a+.025,b+.032) for z,x,w,a,b in pod]
            for i in range(3):
                box((s*(.735+i*.037),.127,-.12),(.018,.122,.922),carbon,.008,.024)
            # Yellow lightning stroke slashed along each sidepod.
            loft([(-.555,s*.786,.014,.439,.505),(-.176,s*.842,.017,.491,.55),
                  (.105,s*.847,.014,.494,.515),(.44,s*.817,.012,.417,.444),
                  (.721,s*.769,.012,.377,.389)],yellow,.37,8)
        if not swept:
            loft([(z,x*s,w,a,b) for z,x,w,a,b in pod],sidepod,.42 if modern else .59)
            pod_mesh = parts[-1]
            loft([(z,(x+w*.74)*s,w*.23,b-.068,b-.027) for z,x,w,a,b in pod],trim,.45,12)
            for i in range(6):
                box((.524*s,(.624 if modern else .592)-i*.008,.061+i*.077),(.187,.018,.036),carbon,.007,.12)
        project(pod_mesh,primary,lambda z,nx,ny,nz: s*nx > .22 and -.56 < z < .83,
                lambda x,y,z: (.5-s*(z-.048)/1.145,.5+(y-.357+.045*z)/.368))
        loft([(-.662,s*.495,.185,.347,.537),(-.638,s*.495,.186,.347,.537)],void)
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
                  (2.483,s*.552,.022,.561,1.015)],sidepod,.27,12)
        else:
            box((.556*s,.751,2.185),(.037,.524,.614),sidepod,.018)
        if swept:
            numbered_endplates(s,number,carbon if body == silver else trim,accent)
            box((.552*s,1.02,2.24),(.04,.023,.50),trim,.009)
        else:
            box((.556*s,1.02,2.185),(.04,.023,.61),trim,.009)
        rod((s*.146,.298,1.98),(s*.146,.828,2.19),.033,carbon)
        box((s*.533,.685,2.501),(.025,.206,.014),red,.005)
        wheel(s,True,(s*.835,.354,front),modern,alloy,rim_trim)
        wheel(s,False,(s*.799,.374,back),modern,alloy,rim_trim)
    for i in range(3):
        plane = carbon if i==1 or (swept and i==0) else sidepod
        box((0,.092+.058*i,-2.54+.176*i),(1.93,.038,.236),plane,.016,-.15)
        box((0,.115+.058*i,-2.44+.176*i),(1.92,.013,.032),carbon if swept and i!=2 else trim,.006,-.15)
    for x in [-.77,-.49,.49,.77]:
        box((x,.16,-2.366),(.016,.16,.403),carbon,.006,-.19)
    # Rear plane, flap, DRS actuator and ground-effect diffuser vanes.
    box((0,.795,2.103),(1.11,.072,.365),carbon if swept else sidepod,.029,-.32)
    box((0,.921,2.364),(1.11,.055,.281),body,.022,-.64)
    box((0,.92,2.465),(1.115,.182,.06),body,.015)
    project(parts[-1],rear,lambda z,nx,ny,nz: nz > .99,
            lambda x,y,z: (.5+x/.875,.5+(y-.919)/.245))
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

for name in cars:
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    formula(name)
    bundle('Chassis')
    path=OUT/(name+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_apply=True,
                              export_yup=True,export_extras=True,export_animations=False)
    print(name,path.stat().st_size,sum(len(o.data.loop_triangles) for o in bpy.context.scene.objects))
