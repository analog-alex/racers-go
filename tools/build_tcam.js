// Run with Baku from the repository root (see README). Dimensions in mm,
// +Y up, -Z forward. Export the helmet about its own pivot for the driver rig.
if (!params.rebuild) await ba.session.reset({width:1152, height:720, samples:12});
const scene = C.scene;
const root = params.root;
const names = ["Halo", "Helmet"];
for (const name of names) {
  const old = D.objects.get(name);
  if (old) {
    const mesh = old.data;
    D.objects.remove(old, {do_unlink:true});
    D.meshes.remove(mesh);
  }
}

function finish(name, rgb, roughness, metallic = 0) {
  const mat = D.materials.get(name) || D.materials.new(name);
  mat.use_nodes = true;
  const shader = mat.node_tree.nodes.get("Principled BSDF");
  shader.inputs.get("Base Color").default_value = [...rgb, 1];
  shader.inputs.get("Roughness").default_value = roughness;
  shader.inputs.get("Metallic").default_value = metallic;
  return mat;
}
const lacquer = finish("Halo paint", [0.012,0.12,0.14], 0.32);
const deck = finish("Deck paint", [0.015,0.083,0.108], 0.39);
const shell = finish("Helmet paint", [0.87,0.84,0.75], 0.24);
const carbon = finish("Carbon", [0.011,0.016,0.024], 0.42, 0.23);
const support = finish("Halo support", [0.011,0.016,0.024], 0.42, 0.23);
const seal = finish("Seal", [0.004,0.005,0.009], 0.68);
const alloy = finish("Titanium", [0.32,0.36,0.4], 0.29, 0.76);
const glass = finish("Visor", [0.024,0.046,0.078], 0.14, 0.8);

const vertices = [], faces = [], slots = [], materials = [], uv = [];
function point(x,y,z,u = 0,v = 0) {
  uv.push([u,1-v]);
  return vertices.push([x/1000,-z/1000,y/1000])-1;
}
function face(indices, mat) {
  if (!materials.includes(mat)) materials.push(mat);
  faces.push(indices);
  slots.push(materials.indexOf(mat));
}
function build(name) {
  const mesh = D.meshes.new(name);
  mesh.from_pydata(vertices,[],faces);
  mesh.update();
  for (const mat of materials) mesh.materials.append(mat);
  mesh.polygons.foreach_set("material_index", new Int32Array(slots));
  const layer = mesh.uv_layers.new({name:"Livery"});
  layer.data.foreach_set("uv", new Float32Array(faces.flat().flatMap(i => uv[i])));
  mesh.shade_smooth();
  const obj = D.objects.new(name,mesh);
  scene.collection.objects.link(obj);
  vertices.length = faces.length = slots.length = materials.length = uv.length = 0;
  return obj;
}

// Stack elliptical sections [height, x, z, half width, half depth].
// The shell takes a planar crown print, continuous across the top pole.
function loft(rows, mat, sides = 32) {
  let prev;
  for (const [y,cx,cz,rx,rz] of rows) {
    const row = [];
    for (let j = 0; j < sides; j++) {
      const a = 2*Math.PI*j/sides;
      const x = cx + rx*Math.cos(a), z = cz + rz*Math.sin(a);
      row.push(point(x,y,z,0.5+x/330,0.5+z/380));
    }
    if (prev) {
      for (let j=0; j<sides; j++) {
        const k = (j+1)%sides;
        face([prev[j],row[j],row[k],prev[k]],mat);
      }
    } else face(row,mat);
    prev = row;
  }
  face(prev.reverse(),mat);
}

// Sweep an aerofoil around the cockpit. Section depth and thickness increase
// at the nose of the arch, where the underside blends into the pillar.
const rail = [
  [0,892,-569,1.08,1.09], [82,891,-559,1,0.93], [164,887,-520,0.86,0.78],
  [244,875,-448,0.72,0.71], [304,854,-333,0.61,0.68],
  [332,816,-180,0.53,0.69], [332,736,-16,0.49,0.73], [313,683,130,0.54,0.9],
  [300,650,176,0.62,1.05]
];
const spine = rail.slice(1).reverse().map(([x,...rest]) => [-x,...rest]).concat(rail);
const path = [];
for (let i=0; i<spine.length-1; i++) {
  for (let j=0; j<8; j++) {
    const t=j/8;
    path.push(spine[i].map((b,k) => {
      const a=spine[Math.max(0,i-1)][k], c=spine[i+1][k], d=spine[Math.min(spine.length-1,i+2)][k];
      return b + t*0.5*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
    }));
  }
}
path.push(spine.at(-1));
const distance=[0];
for (let i=1; i<path.length; i++) {
  const [x,y,z] = path[i], [a,b,c] = path[i-1];
  distance.push(distance[i-1]+Math.hypot(x-a,y-b,z-c));
}
// Horizontal offset, height and V along the top deck, bevel and inner face.
const foil = [
  [-67,19,0],[-62,30,0.04],[-53,35,0.09],[-36,36,0.18],[0,30,0.35],
  [33,19,0.5],[53,10,0.59],[59,5,0.62],[60,1,0.66],[60,-23,0.89],
  [57,-29,0.95],[50,-33,1],[27,-34,1],[-29,-22,1],[-58,-8,1],[-66,4,0],
];
let last;
for (let i=0; i<path.length; i++) {
  const [x,y,z,w,h] = path[i];
  const a=path[Math.max(0,i-1)], b=path[Math.min(path.length-1,i+1)];
  const angle=Math.atan2(b[2]-a[2],b[0]-a[0]);
  const row=foil.map(([r,dy,v]) => point(x-r*w*Math.sin(angle), y+dy*h, z+r*w*Math.cos(angle), distance[i]/distance.at(-1),v));
  if (last) {
    for (let j=0; j<row.length; j++) {
      const k=(j+1)%row.length;
      face([last[j],last[k],row[k],row[j]],j<11 ? lacquer : support);
    }
  } else face([...row].reverse(),support);
  last=row;
}
face(last,support);
loft([
  [630,0,-638,30,80],[672,0,-632,26,74],[684,0,-627,19,65],
  [707,0,-617,14,54],[744,0,-601,11,45],[813,0,-580,12,39],
  [843,0,-573,16,43],[858,0,-571,24,46],[868,0,-569,45,48],
  [875,0,-568,76,49],[887,0,-568,100,47]
],support);
loft([[657,0,-632,36,88],[675,0,-632,36,88],[680,0,-632,29,79]],seal);
for (const s of [-1,1]) {
  loft([[677,28*s,-617,4,4],[680,28*s,-617,4,4],[681,28*s,-617,3,3]],alloy,12);
  loft([[590,s*295,166,43,76],[648,s*300,166,41,68],[670,s*304,159,35,51]],support);
}
// Shoulder fairings with an inset carbon return on the cockpit opening.
// Each station gives Z, deck height, inner and outer edges.
const stations = [
  [-957,606,0,244],[-840,634,0,283],[-729,656,0,323],[-631,670,0,357],
  [-565,674,0,382],[-532,670,98,393],[-507,663,165,401],
  [-451,651,209,412],[-362,650,222,424],[-182,671,229,433],
  [-30,693,232,438],[110,689,223,412],[210,659,209,365],
];
for (const side of [-1,1]) {
  let prev;
  for (const [z,y,inside,outside] of stations) {
    const row = [];
    const lip = Math.min(inside/50,1);
    for (const [x,dy] of [[inside-9*lip,-78],[inside-9*lip,-22],[inside,-6],
      [inside+14*lip,0],[(inside+outside)/2,-3],[outside-30,-14],
      [outside-9,-22],[outside,-39],[outside,-110]]) {
      row.push(point(x*side, y+dy, z, 0.5+side*x/900, (z+960)/1200));
    }
    if (prev) {
      for (let j=0; j<row.length-1; j++) {
        const quad = [prev[j],row[j],row[j+1],prev[j+1]];
        face(side === 1 ? quad : quad.reverse(), j<3 || j>6 ? carbon : deck);
      }
    }
    prev=row;
  }
}
build("Halo");

loft([
  [-137,0,-14,103,127],[-128,0,-14,128,154],[-90,0,-12,146,169],
  [-48,0,-8,152,174],[-5,0,-4,154,176],[25,0,-1,153,174],
  [48,0,1,148,169],[72,0,3,138,159],[94,0,4,124,145],
  [112,0,4,106,125],[127,0,4,84,101],[138,0,4,61,73],
  [145,0,4,37,44],[148,0,4,15,18],[148.5,0,4,2,2]
],shell,72);
loft([[-47,0,-17,153,173],[12,0,-13,155,172],[24,0,-11,153,171]],glass,64);
loft([[21,0,-11,155,171],[26,0,-10,155,171],[29,0,-9,153,171]],seal,64);
// Paired air extractors let the reflections track the driver's head rotation.
for (const s of [-1,1]) {
  loft([[93,91*s,62,11,32],[111,91*s,57,11,28],[120,90*s,48,8,17],[123,89*s,42,4,8]],carbon,20);
}
const helmet = build("Helmet");
if (!scene.camera) {
  const cam = D.objects.new("Cockpit study",D.cameras.new("Cockpit study"));
  scene.collection.objects.link(cam);
  scene.camera = cam;
  cam.location = [-0.12,-0.27,1.155];
  cam.rotation_euler = [Math.PI/2-0.351,0,0];
  cam.data.lens = 19;
  const key=D.objects.new("Daylight",D.lights.new("Daylight","AREA"));
  scene.collection.objects.link(key);
  key.location = [-1,-0.5,2.4];
  key.data.size = 1.4;
  key.data.energy = 90;
  scene.world = D.worlds.new("Sky");
  scene.world.color = [0.24,0.31,0.44];
}
C.view_layer.update();
const model = await ba.asset.export({path:root+"/public/models/tcam.glb",objects:names,export_animations:false});
helmet.location = [0,0.014,0.752];
await ba.session.save({path:root+"/work/tcam.blend"});
const still = await ba.render.frame({path:root+"/work/tcam-study.png"});
return {bytes:model.bytes,luma:still.stats.mean_luma};
