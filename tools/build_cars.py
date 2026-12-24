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

def wheel(side, front, pos, modern, alloy, rim_trim, spokes):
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
    for i in range(spokes):
        a = i*TAU/spokes
        rod(((w-.034)*side,.041*cos(a),.041*sin(a)),
            ((w-.014)*side,(rim-.008)*cos(a),(rim-.008)*sin(a)),
            .15/spokes,alloy,6)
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

# Sidepod stations from inlet to diffuser. Depth, centre, half width, sill, crown.
pods = {
    # Crownwell: broad flanks and a long, level deck.
    'formula-car': [
        (-.69,.502,.221,.287,.558),(-.58,.51,.266,.202,.595),(-.3,.515,.287,.15,.607),
        (.13,.513,.294,.142,.609),(.59,.495,.278,.14,.56),(.91,.433,.235,.14,.472),
        (1.22,.342,.185,.146,.35),(1.54,.27,.12,.17,.29)],
    # Hartmere: a very shallow letterbox above a hollowed waist.
    'retro-force': [
        (-.55,.47,.168,.485,.596),(-.47,.485,.235,.34,.639),(-.26,.49,.263,.237,.648),
        (.09,.482,.264,.198,.61),(.41,.463,.237,.17,.521),(.7,.39,.189,.16,.366),
        (1.04,.308,.162,.148,.277),(1.54,.226,.103,.172,.252)],
    # Vespardi: a short, rounded shoulder dropping into a low tail.
    'rosso-corsa': [
        (-.678,.512,.209,.286,.552),(-.569,.529,.261,.209,.607),(-.331,.543,.299,.156,.642),
        (.054,.542,.323,.127,.639),(.341,.513,.312,.126,.565),(.61,.46,.255,.142,.414),
        (1.09,.314,.181,.146,.28),(1.54,.251,.129,.169,.258)],
    # Eisenhardt: flat facets, with a second kick up over the rear suspension.
    'silver-arc': [
        (-.75,.531,.214,.406,.567),(-.52,.535,.26,.282,.59),(-.202,.523,.278,.204,.594),
        (.21,.502,.271,.161,.565),(.53,.472,.249,.136,.476),(.896,.416,.218,.14,.319),
        (1.19,.34,.187,.213,.383),(1.57,.269,.139,.24,.347)],
    # Voltfox: two high outboard ridges flanking sunken cooling channels.
    'blue-shift': [
        (-.715,.545,.233,.37,.571),(-.614,.551,.284,.288,.636),(-.226,.55,.311,.209,.668),
        (.21,.547,.322,.162,.657),(.578,.526,.313,.141,.56),(.961,.451,.261,.14,.384),
        (1.29,.341,.201,.152,.298),(1.61,.251,.132,.179,.256)],
}

def sidepod_shell(name,s,paint_id,trim,primary):
    pod = pods[name]
    power,undercut = {
        'formula-car': (.44,.03), 'retro-force': (.52,.175), 'rosso-corsa': (.81,.04),
        'silver-arc': (.31,.10), 'blue-shift': (.46,.115),
    }[name]

    def point(row,t,offset=0):
        z,x,w,a,b = row
        u,v = spow(cos(t),power),spow(sin(t),power)
        # Displace the lower outside face inwards, leaving the inside attached.
        inset = undercut * max(-v,0)**2 * (1+u)/2
        y = (a+b)/2 + ((b-a)/2+offset)*v
        if name == 'blue-shift':
            y -= .32*(b-a)*max(0,v)**3*(1-u*u)**2
        return s*(x+(w+offset)*u-inset),y,z

    skin([[point(row,i*TAU/32) for i in range(32)] for row in pod],paint_id)
    height,centre,length = {
        'formula-car': (.355,.06,1.14), 'retro-force': (.391,.055,1.02),
        'rosso-corsa': (.351,.008,1.12), 'silver-arc': (.352,.028,1.16),
        'blue-shift': (.37,.055,1.18),
    }[name]
    project(parts[-1],primary,lambda z,nx,ny,nz: s*nx > .22 and -.60 < z < .87,
            lambda x,y,z: (.5-s*(z-centre)/length,.5+(y-height+.059*z)/(length*.32)))

    # Rolled lips follow each inlet's actual aperture.
    z,x,w,a,b = pod[0]
    h = b-a
    lip = cobalt if paint_id == navy else trim
    loft([(z-.021,s*x,w*.95,a+.04*h,b-.04*h),(z+.022,s*x,w*.98,a,b)],lip,power)
    loft([(z-.026,s*x,w*.88,a+.135*h,b-.135*h),(z-.016,s*x,w*.88,a+.135*h,b-.135*h)],void,power)

    def stripe(mat,centres,widths):
        band = []
        for row,t,width in zip(pod,centres,widths,strict=True):
            angles = [t+width*i/4 for i in range(-4,5)]
            band.append([point(row,angle,offset) for offset,arc in
                         [(.004,angles),(-.009,reversed(angles))] for angle in arc])
        skin(band,mat)

    if paint_id == silver:
        stripe(carbon,[.59]*8,[.05,.24,.31,.34,.33,.28,.16,.01])
        stripe(trim,[1.03]*8,[.03,.085,.085,.085,.085,.085,.06,.01])
    elif paint_id == navy:
        stripe(cobalt,[.28,.39,.6,.81,1.02,1.21,1.29,1.31],[.05,.24,.36,.4,.35,.23,.13,.01])
        stripe(trim,[.41,.7,1.04,1.31,1.46,1.51,1.51,1.47],[.01,.035,.06,.07,.05,.03,.02,.01])
    elif paint_id == black:
        stripe(trim,[.65,.52,.62,.49,.63,.77,.94,1.08],[.1,.19,.16,.065,.09,.13,.08,.01])
        for i in range(3):
            box((s*(.722+i*.038),.127,-.12),(.018,.122,.922),carbon,.008,.024)
    elif paint_id == scarlet:
        stripe(ivory,[1.09]*8,[.06,.22,.33,.32,.27,.15,.08,.01])
        stripe(trim,[.68]*8,[.04,.055,.055,.055,.05,.04,.03,.01])
    else:
        stripe(trim,[.69]*8,[.06,.1,.11,.11,.11,.1,.09,.02])

    # Cooling slots laid across the deck between the same two shoulder rings.
    count = {'formula-car':8,'retro-force':3,'rosso-corsa':5,'silver-arc':4,'blue-shift':0}[name]
    angles = [1.26,1.45,pi/2,1.7,1.83]
    deck = [(Vector(point(pod[3],t,.009)), Vector(point(pod[4],t,.009))) for t in angles]
    for i in range(count):
        verts = [a.lerp(b,(i+f)/count) for a,b in deck for f in (.15,.68)]
        mesh(verts,[(j,j+1,j+3,j+2) for j in range(0,len(verts)-2,2)],void)

# Each Baku profile has two chains of (depth, height) pairs. The first
# chain also defines the coloured piping along the exposed upper edge.
front_profiles = {
    'formula-car': (
        [(-2.66,0.164), (-2.56,0.237), (-2.42,0.247), (-2.36,0.304), (-2.09,0.304)],
        [(-2.09,0.115), (-2.18,0.059), (-2.66,0.059)]),
    'retro-force': (
        [(-2.54,0.129), (-2.31,0.188), (-2.12,0.354), (-2.05,0.354)],
        [(-2.07,0.144), (-2.16,0.06), (-2.57,0.06)]),
    'rosso-corsa': (
        [(-2.62,0.147), (-2.48,0.195), (-2.34,0.294), (-2.2,0.341), (-2.065,0.346)],
        [(-2.08,0.255), (-2.26,0.056), (-2.66,0.056)]),
    'silver-arc': (
        [(-2.67,0.11), (-2.36,0.259), (-2.04,0.281)],
        [(-2.1,0.165), (-2.13,0.055), (-2.67,0.055)]),
    'blue-shift': (
        [(-2.58,0.156), (-2.43,0.216), (-2.38,0.365), (-2.12,0.405), (-2.19,0.275), (-2.05,0.297)],
        [(-2.12,0.053), (-2.66,0.053)]),
}

rear_profiles = {
    'formula-car': (
        [(1.88,0.887), (2.02,1.032), (2.49,1.032)],
        [(2.49,0.562), (2.24,0.562), (2.13,0.49), (1.98,0.49), (1.88,0.585)]),
    'retro-force': (
        [(1.97,0.865), (2.11,1.025), (2.485,1.025)],
        [(2.485,0.525), (2.41,0.502), (2.29,0.58), (2.16,0.645), (1.85,0.64)]),
    'rosso-corsa': (
        [(1.94,0.838), (2.04,0.958), (2.17,1.022), (2.48,1.022)],
        [(2.48,0.575), (2.26,0.54), (2.05,0.572), (1.89,0.68)]),
    'silver-arc': (
        [(1.99,1.025), (2.485,1.025)],
        [(2.485,0.893), (2.43,0.87), (2.485,0.743), (2.485,0.533), (2.33,0.473), (1.82,0.555)]),
    'blue-shift': (
        [(1.95,0.9), (2.16,1.03), (2.49,1.03)],
        [(2.45,0.822), (2.49,0.547), (2.38,0.502), (2.11,0.632), (1.975,0.582), (1.81,0.66)]),
}

fin_profiles = {
    'formula-car': (
        [(0.385,1.018), (0.72,1.018), (0.74,0.956), (1.04,0.956), (1.07,0.864), (1.32,0.864), (1.34,0.775), (1.53,0.775)],
        [(1.61,0.515), (0.45,0.7)]),
    'retro-force': (
        [(0.38,1.035), (0.55,1.025), (0.84,0.916), (1.12,0.76), (1.52,0.59), (1.69,0.504)],
        [(0.5,0.68)]),
    'rosso-corsa': (
        [(0.412,1.025), (0.81,0.975), (1.21,0.906), (1.55,0.85)],
        [(1.505,0.764), (1.23,0.752), (1.24,0.556), (0.57,0.64)]),
    'silver-arc': (
        [(0.42,1.04), (0.75,1.033), (1.78,0.955)],
        [(1.45,0.547), (0.5,0.6)]),
    'blue-shift': (
        [(0.415,1.04), (0.68,1.03), (1.58,0.782), (1.27,0.745)],
        [(1.45,0.583), (1.24,0.54), (0.55,0.658)]),
}

def plate(x,width,outline,mat):
    skin([[(x+dx,y,z) for z,y in outline] for dx in (-width/2,width/2)],mat,False)

def edged_plate(x,width,profile,base,trim):
    edge,lower = profile
    plate(x,width,edge+lower,base)
    radius = min(width/2+.001,.018)
    for (z,y),(zz,yy) in zip(edge,edge[1:]):
        rod((x,y,z),(x,yy,zz),radius,trim)

def front_wing(name,trim):
    # Spanwise control sections at centre, inboard shoulder, valley and tip.
    # Each tuple is leading edge, chord, rise between the three elements.
    sections = {
        'formula-car': [(-2.70,.615,.054),(-2.68,.59,.056),(-2.61,.53,.069),(-2.64,.52,.064)],
        'retro-force': [(-2.61,.57,.062),(-2.68,.58,.051),(-2.66,.56,.052),(-2.516,.422,.061)],
        'rosso-corsa': [(-2.69,.55,.053),(-2.64,.56,.075),(-2.58,.51,.092),(-2.60,.483,.086)],
        'silver-arc': [(-2.745,.61,.043),(-2.69,.56,.049),(-2.65,.53,.051),(-2.60,.47,.063)],
        'blue-shift': [(-2.66,.59,.055),(-2.58,.53,.045),(-2.68,.61,.082),(-2.59,.48,.092)],
    }[name]
    colours = {
        'formula-car': (teal,ivory,teal), 'retro-force': (carbon,black,black),
        'rosso-corsa': (scarlet,carbon,scarlet), 'silver-arc': (carbon,carbon,silver),
        'blue-shift': (navy,carbon,cobalt),
    }[name]
    stations = list(zip([0,.297,.641,.953],sections))
    span = [(-x,row) for x,row in stations[:0:-1]] + stations
    for i,mat in enumerate(colours):
        # Cambered cross-section with a rounded leading edge and fine trailing edge.
        foil = [(0,0),(.07,.014),(.34,.023),(1,.042),(1,.029),(.28,-.009),(.06,-.01)]
        skin([[(x,.087+i*rise+y,z+chord*(.282*i+.436*t)) for t,y in foil]
              for x,(z,chord,rise) in span],mat)
        if i == 2 or (i == 0 and name in ('blue-shift','retro-force')):
            edge = [(x,.128+i*rise,z+chord*(.282*i+.428)) for x,(z,chord,rise) in span]
            for a,b in zip(edge,edge[1:]):
                rod(a,b,.011,trim)
    for s in [-1,1]:
        for x,(z,chord,rise) in stations[1:3]:
            plate(s*x,.014,[(z+.06,.094),(z+.21,.099+rise*2),
                             (z+chord-.03,.12+rise*2),(z+chord*.4,.089)],carbon)

def nose_stations(name):
    # Keep common stations at the badge and sponsor boundaries for the UVs.
    return {
        'formula-car': [(-2.67,0,.148,.135,.234),(-2.57,0,.179,.124,.301),
                        (-2.18,0,.188,.18,.408),(-1.6,0,.215,.255,.534)],
        'retro-force': [(-2.51,0,.085,.168,.247),(-2.46,0,.139,.132,.284),
                        (-2.13,0,.169,.138,.371),(-1.6,0,.18,.204,.48)],
        'rosso-corsa': [(-2.65,0,.065,.149,.213),(-2.57,0,.129,.124,.283),
                        (-2.18,0,.15,.171,.392),(-1.6,0,.194,.237,.492)],
        'silver-arc': [(-2.724,0,.047,.118,.165),(-2.57,0,.118,.102,.226),
                       (-2.18,0,.14,.132,.306),(-1.6,0,.168,.199,.427)],
        'blue-shift': [(-2.63,0,.115,.132,.204),(-2.57,0,.145,.116,.271),
                       (-2.18,0,.19,.134,.328),(-1.6,0,.226,.173,.437)],
    }[name]

def engine_cover(name,body,trim,small):
    # Shoulder width, mid-cover height, tail height, scoop half-width and curvature.
    width,mid,tail,scoop,power = {
        'formula-car': (.302,.846,.645,.137,.42),
        'retro-force': (.249,.767,.568,.091,.88),
        'rosso-corsa': (.288,.812,.585,.151,.93),
        'silver-arc': (.258,.833,.629,.118,.35),
        'blue-shift': (.309,.864,.588,.134,.65),
    }[name]
    loft([(.195,0,.23,.49,.82),(.31,0,width,.46,1.005),(.58,0,width*.97,.4,.962),
          (.95,0,width*.87,.36,mid),(1.45,0,width*.54,.34,tail),(1.98,0,.08,.33,.495)],body,.83)
    project(parts[-1],small,lambda z,nx,ny,nz: abs(nx) > .15 and z > .3,
            lambda x,y,z: (.5-copysign(1,x)*(z-.773)/.752, .5+(y-.692+.22*(z-.773))/.285))
    blade = {'formula-car':teal, 'retro-force':black, 'rosso-corsa':ivory,
             'silver-arc':carbon, 'blue-shift':cobalt}[name]
    edged_plate(0,.034,fin_profiles[name],blade,trim)
    shell = trim if body == black else blade
    loft([(.174,0,scoop,.864,1.045),(.313,0,scoop*1.12,.856,1.064),
          (.469,0,scoop*.94,.867,1.031),(.70,0,.038,.835,.94)],shell,power)
    loft([(.165,0,scoop*.8,.883,1.026),(.183,0,scoop*.8,.883,1.026)],void,power)
    if body == black:
        for s in [-1,1]:
            loft([(.25,s*.106,.035,.94,.984),(.397,s*.165,.064,.939,1.028),
                  (.59,s*.194,.032,.91,1.051),(.676,s*.21,.014,.96,1.054)],black)
            rod((s*.165,1.027,.397),(s*.21,1.054,.676),.009,trim)
    rod((0,.975,.375),(0,1.11,.375),.022,carbon)
    box((0,1.123,.375),(.25,.055,.071),carbon,.02)

def tail(name,trim):
    # The upper flap is the common animated assembly. Everything below is fixed.
    # Centre and tip heights of the beam wing, mast spacing, exhaust outlets.
    centre,tip,mast,pipes = {
        'formula-car': (.505,.536,.115,[(-.095,.055),(.095,.055)]),
        'retro-force': (.525,.667,0,[(0,.079)]),
        'rosso-corsa': (.571,.592,.119,[(0,.086),(-.116,.032),(.116,.032)]),
        'silver-arc': (.56,.501,.093,[(0,.077)]),
        'blue-shift': (.527,.63,.123,[(0,.085)]),
    }[name]
    for x in ([-mast,mast] if mast else [0]):
        plate(x,.042 if mast else .065,[(1.94,.311),(1.96,.417),(2.09,.791),
                                       (2.248,.839),(2.16,.71),(2.064,.318)],carbon)
    span = [(-.551,tip),(-.34,tip),(-.16,centre),(0,centre),(.16,centre),(.34,tip),(.551,tip)]
    skin([[(x,y+dy,z) for z,dy in [(2.052,-.014),(2.094,.008),(2.318,.051),
                                   (2.318,.029),(2.095,-.038)]] for x,y in span],carbon)
    for (x,y),(xx,yy) in zip(span,span[1:]):
        rod((x,y+.04,2.31),(xx,yy+.04,2.31),.011,trim)
    for x,r in pipes:
        rod((x,.417,1.9),(x,.417,2.341),r,steel,24)
        rod((x,.417,2.332),(x,.417,2.37),r*1.07,steel,24)
        rod((x,.417,2.366),(x,.417,2.372),r*.87,void,24)
    for s in [-1,1]:
        # Housings connect the LED strips to the backs of the cut-away endplates.
        box((s*.542,.689,2.467),(.044,.231,.068),carbon,.008)
        box((s*.542,.689,2.503),(.025,.206,.014),red,.005)
    for i in range(-4,5):
        box((i*.123,.124,2.075),(.017,.152,.486),carbon,.006,-.108)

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
        z = -2.37+i*.064
        skin([[(s*x,.12,z-.067),(s*x,.12,z-.029),(s*x,.238,z+.073),(s*x,.238,z+.035)]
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
    # Crownwell uses the ivory body colour behind the print on its teal pod.
    primary, _ = printed(body, sponsors / (partner+'.webp'))
    rear, _ = printed(body, sponsors / (wing+'.webp'))
    small, _ = printed(body, sponsors / (secondary+'.webp'))
    swept = number is not None
    accent = cobalt if body == navy else trim
    rim_trim = accent if swept else None
    front = -1.65 if modern else -1.52
    back = 1.77 if modern else 1.61
    # Tapered survival cell, lower plank and rising engine cowl.
    nose = nose_stations(name) + [
        (-.95,0,.253,.205,.604),(-.57,0,.32,.11,.647),(-.27,0,.345,.09,.63),
        (.44,0,.348,.09,.655),(1.2,0,.24,.14,.55),(1.66,0,.18,.2,.485),(2.12,0,.13,.24,.405)]
    if modern:
        nose[4:] = [(z,x,w*1.065,a*.81,b-.045 if z<-.6 else b) for z,x,w,a,b in nose[4:]]
    loft(nose,body,{ivory:.55,black:.72,scarlet:.82,silver:.43,navy:.34}[body])
    start,end = nose[1][0],nose[2][0]
    badge_width = min(.244,(end-start)/aspect/1.26)
    crest_depth = badge_width * aspect * 1.24
    project(parts[-1],crest,lambda z,nx,ny,nz: start < z < end and ny > .15,
            lambda x,y,z: (.5-x/badge_width,.5+(z-(start+end)/2)/crest_depth))
    project(parts[-1],small,lambda z,nx,ny,nz: end < z < -1.60 and ny > .15,
            lambda x,y,z: (.5-x/.276,.5+(z+1.84)/.15))
    nose = nose[3:]
    if body in (silver,navy):
        loft([(z,0,w*.32,b-.016,b+.004) for z,x,w,a,b in nose],carbon if body == silver else cobalt,.4,12)
        loft([(z,0,w*.08,b-.008,b+.007) for z,x,w,a,b in nose],trim,.4,12)
    else:
        loft([(z,0,w*.21,b-.016,b+.005) for z,x,w,a,b in nose],trim,.4,12)
    loft([(-.96,0,.255,.058,.11),(-.73,0,.775,.052,.11),(-.32,0,.824,.052,.108),
          (1.32,0,.78,.052,.13),(1.6,0,.54,.06,.14),(2.27,0,.51,.14,.238)],carbon,.25)
    engine_cover(name,body,trim,small)
    # Swap the exterior driver and halo for the detailed onboard assembly.
    shell = parts.copy()
    parts.clear()
    has_halo = name != 'formula-car'
    halo = carbon if body == black else body
    oval((0,.619,-.08),(.253,.088,.443),carbon)
    oval((0,.68,.007),(.145,.159,.156),trim if modern else teal)
    oval((0,.72,-.03),(.147,.063,.149),visor)
    oval((0,.778,.005),(.13,.072,.135),accent if swept else ivory)
    for s in [-1,1]:
        if has_halo:
            path = [(0,.783,-.444),(.164*s,.803,-.369),(.25*s,.805,-.234),(.282*s,.797,.067),(.24*s,.737,.285)]
            for a,b in zip(path,path[1:]):
                rod(a,b,.026,halo)
        rod((s*.25,.55,-.482),(s*.47,.674,-.394),.017,carbon)
        box((s*.484,.685,-.39),(.166,.072,.084),accent,.026)
        box((s*.484,.683,-.345),(.13,.045,.009),steel,.003)
    if has_halo:
        rod((0,.61,-.459),(0,.787,-.443),.024,halo)
    bundle('ExteriorCockpit')
    parts.extend(shell)
    spokes = {'formula-car':12, 'retro-force':7, 'rosso-corsa':5, 'silver-arc':10, 'blue-shift':8}[name]
    for s in [-1,1]:
        sidepod_shell(name,s,sidepod,trim,primary)
        # Double wishbones, pushrods, steering arms and uprights stay on chassis.
        for axle in [front,back]:
            for y in [.24,.458]:
                for d in [-.367,.343]:
                    rod((s*.143,y,axle+d),(s*.79,y*.83+.053,axle),.022,carbon)
            rod((s*.17,.49,axle-.12),(s*.757,.235,axle),.019,steel)
            rod((s*.14,.345,axle+.28),(s*.77,.343,axle+.063),.018,carbon)
        edged_plate(.955*s,.031,front_profiles[name],sidepod,trim)
        edged_plate(.552*s,.044,rear_profiles[name],sidepod,trim)
        if swept:
            numbered_endplates(s,number,carbon if body == silver else trim,accent)
        elif body == ivory:
            # Twin coachlines on the broad square fences.
            for y in (.63,.682):
                plate(.574*s,.004,[(1.89,y),(1.89,y+.029),(2.433,y+.103),(2.433,y+.074)],trim)
        else:
            plate(.574*s,.004,[(1.957,.734),(2.349,.705),(2.431,.939),(2.301,.763)],trim)
        wheel(s,True,(s*.835,.354,front),modern,alloy,rim_trim,spokes)
        wheel(s,False,(s*.799,.374,back),modern,alloy,rim_trim,spokes)
    front_wing(name,trim)
    # Rear plane, flap, DRS actuator and ground-effect diffuser vanes.
    box((0,.795,2.103),(1.11,.072,.365),carbon if swept else sidepod,.029,-.32)
    box((0,.921,2.364),(1.11,.055,.281),body,.022,-.64)
    box((0,.92,2.465),(1.115,.182,.06),body,.015)
    project(parts[-1],rear,lambda z,nx,ny,nz: nz > .99,
            lambda x,y,z: (.5+x/.875,.5+(y-.919)/.245))
    box((0,1.01,2.473),(1.112,.028,.045),trim,.011)
    box((0,.905,2.183),(.069,.075,.22),carbon,.024,-.36)
    tail(name,trim)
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
