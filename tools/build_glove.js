// Baku script. Design in millimetres in the yoke's local frame (+Z toward driver).
// Build the right glove once. The game mirrors it and supplies the team colors.
if (!params.rebuild) await ba.session.reset({width: 960, height: 850, samples: 8});
const scene = C.scene;
const root = params.root;
const name = "Driver glove";
const old = D.objects.get(name);
if (old) {
  const mesh = old.data;
  D.objects.remove(old, {do_unlink: true});
  D.meshes.remove(mesh);
}

function fabric(label, color, roughness) {
  const mat = D.materials.get(label) || D.materials.new(label);
  mat.use_nodes = true;
  const shader = mat.node_tree.nodes.get("Principled BSDF");
  shader.inputs.get("Roughness").default_value = roughness;
  // Connect the exported vertex colours so the game gets the fold shading
  // in COLOR_0, multiplied by the driver's livery.
  const tree = mat.node_tree;
  let mix = tree.nodes.get("Knit shading");
  if (!mix) {
    const shadow = tree.nodes.new("ShaderNodeVertexColor");
    shadow.location = [-940,300];
    shadow.layer_name = "Occlusion";
    mix = tree.nodes.new("ShaderNodeMix");
    mix.location = [-700,300];
    mix.name = "Knit shading";
    mix.data_type = "RGBA";
    mix.blend_type = "MULTIPLY";
    mix.inputs[0].default_value = 1;
    tree.links.new(shadow.outputs[0],mix.inputs[7]);
    tree.links.new(mix.outputs[2],shader.inputs.get("Base Color"));
  }
  mix.inputs[6].default_value = [...color,1];
  return mat;
}
const cloth = fabric("Team fabric", [0.008, 0.075, 0.10], 0.88);
const suede = fabric("Suede", [0.009, 0.014, 0.022], 0.96);
const panel = fabric("Stretch panels", [0.01, 0.27, 0.29], 0.73);
const trim = fabric("Race trim", [1, 0.73, 0.33], 0.52);
const white = fabric("Transfer", [0.94, 0.97, 1], 0.58);
const patch = fabric("Cuff patch", [0.92,0.93,0.91], 0.74);
const materials = [cloth, suede, panel, trim, white, patch];
const vertices = [], faces = [], slots = [], shades = [], uv = [];
const clamp = x => Math.max(0, Math.min(1, x));
const bell = x => Math.exp(-x*x);

function vertex([x,y,z], shade, u, v) {
  shades.push(shade,shade,shade,1);
  uv.push([u,v]);
  return vertices.push([x / 1000, -z / 1000, y / 1000]) - 1;
}
function face(indices, mat) {
  faces.push(indices);
  slots.push(materials.indexOf(mat));
}

// Interpolate the center and both radii together at each section.
function sample(path, t) {
  const i = Math.floor(t), f = t - i;
  const get = offset => path[Math.max(0, Math.min(i + offset, path.length - 1))];
  return get(0).map((b, j) => {
    const a = get(-1)[j], c = get(1)[j], d = get(2)[j];
    return b + 0.5 * f * (c - a + f * (2*a - 5*b + 4*c - d + f * (3*(b-c) + d-a)));
  });
}

// Each section carries the centre and two radii. Round the bound edge of
// the gauntlet, cinch the wrist, then flare into the metacarpals.
const hand = [
  [168,-112,52, 37,36], [168,-110,52, 41,40], [168,-105,52, 41,40],
  [168,-85,52, 38,37], [168,-69,52, 35,34], [168,-56,52, 31,28],
  [167,-50,49, 32,29], [165,-42,45, 31,27], [163,-33,41, 32,27],
  [161,-20,38, 34,26], [162,-8,35, 36,25], [163, 5,33, 36,24],
  [166, 18,32, 34,22], [168, 30,30, 31,21], [170, 40,27, 26,17],
  [170, 45,24, 19,12], [171, 47,23, 10,7], [171, 48,22, 3,2],
];
const fingers = [[34,157,11.6,1],[11,157,11.7,0],[-12,154,11.2,2],[-33,152,10.2,7]];

// The back and all of its seams share one surface. Angle zero faces the
// driver, positive angles roll over the outside edge towards the fingers.
function back(t, angle, raised = 0) {
  const [cx,cy,cz,rx,rz] = sample(hand,t);
  const a = Math.sin(angle), b = Math.cos(angle);
  const x = cx + rx*a;
  let relief = 0, shade = 1;
  for (const [y] of fingers) {
    const line = cy-y + 0.27*(x-186);
    const prominence = bell(line/8.9)*bell((angle-1.08)/0.67);
    const crease = bell((line+11)/3.3)*bell((angle-1.05)/0.65);
    relief += 2.85*prominence - 1.45*crease;
    shade -= 0.54*crease;
  }
  // Fold the cloth into the wrist elastic and across the base of the thumb.
  const fold = cy + 48 + 4*Math.sin(angle*2+0.6);
  const pinch = bell(fold/2.5) + 0.7*bell((fold-7)/2.1);
  const web = bell((cy + 14 - (x-140)*1.12)/3.5)*bell((angle+0.43)/0.43);
  relief += 1.6*bell((fold+4)/3) - 2*pinch - 2.4*web;
  shade *= 1 - 0.46*pinch - 0.41*web;
  const r = relief+raised;
  // Flatten the palm against the handle. Compress the cloth in the shadow
  // of the thumb and under the wrist closure, independent of team colours.
  const webbing = clamp((x-171)/14)*clamp((cy+49)/18);
  const z = Math.max(14.5-9*webbing, cz + (rz+r)*b-10*webbing*clamp(-b*3));
  shade *= 1 - 0.57*bell((x-140)/14)*bell((cy-2)/23)*clamp(b*2);
  shade *= 1 - 0.45*bell((cy+69)/3.6);
  return vertex([cx + (rx+r)*a, cy, z], shade, angle*32, cy);
}

// Sew adjacent rows into the same mesh. Duplicate the fabric UV seam
// on the underside so the knit runs continuously over the visible back.
function surface(rows, columns, point, material, closed = false) {
  let prev;
  for (let i=0; i<=rows; i++) {
    const row = [];
    for (let j=0; j<=columns; j++) {
      row.push(point(i/rows,j/columns));
      if (prev && j) face([prev[j-1],prev[j],row[j],row[j-1]],material(i/rows,j/columns));
    }
    if (closed && i === 0) face(row.slice(1).reverse(), material(0,0));
    if (closed && i === rows) face(row.slice(1), material(1,0));
    prev = row;
  }
}

const end = hand.length-1;
surface(end*5, 48, (v,u) => back(v*end, (2*u-1)*Math.PI), (v,u) => {
  const t = v*end;
  if (t <= 1.6 || (t > 4 && (u <= 0.21 || u > 0.81))) return suede;
  if (t <= 1.8) return trim;
  if (t <= 4) return cloth;
  if (t <= 4.8) return suede;
  if (t <= 5.2) return panel;
  return u > 0.72 ? panel : cloth;
}, true);

// Transport each cross-section around the gripping arc. The thumb bends
// into the opening in Z as well as across the face of the wheel.
function digit(path, thumb) {
  const last = path.length-1;
  const sides = thumb ? 32 : 20;
  surface(last*(thumb ? 4 : 3), sides, (v,u) => {
    const t = v*last, angle = u*2*Math.PI;
    const [x,y,z,rx,ry] = sample(path,t);
    const before = sample(path,t-0.01), after = sample(path,t+0.01);
    const dx = after[0]-before[0], dy = after[1]-before[1], dz = after[2]-before[2];
    const bend = thumb ? Math.atan2(-dx,dy) : Math.atan2(dx,-dz);
    const joint = thumb ? bell((t-3.5)/0.28) : bell((t-3.8)/0.32)+bell((t-6.75)/0.4);
    const w = (rx-joint)*Math.cos(angle), h = (ry-joint)*Math.sin(angle);
    const shade = (1-0.42*joint)*(1-0.4*bell((t-last)/1.9));
    if (thumb) {
      const pitch = Math.atan2(dz,Math.hypot(dx,dy));
      const along = h*Math.sin(pitch);
      return vertex([x + w*Math.cos(bend) - along*Math.sin(bend),
        y + w*Math.sin(bend) + along*Math.cos(bend), z - h*Math.cos(pitch)],
        shade*(1-0.32*bell((t-2)/0.9)), angle*14, t*13);
    }
    return vertex([x+w*Math.cos(bend), y-h, z+w*Math.sin(bend)],
      shade*(1-0.52*Math.sin(angle)**6), angle*11, t*12);
  }, (v,u) => {
    const t = v*last;
    if (thumb) {
      if (u <= 0.44 || t > 6.5) return suede;
      if (u <= 0.56 || u > 0.91 || (t > 3.25 && t <= 3.75)) return panel;
      if (u <= 0.595 && t > 1.75 && t <= 5.75) return white;
      if (t > 2.25 && t <= 2.5) return panel;
      if (u > 0.68 && u <= 0.84 && (t === 4.5 || t === 5)) return trim;
      return cloth;
    }
    if ((u > 0.25 && u <= 0.75) || t > 7.5) return suede;
    if (u > 0.2 && u <= 0.8) return panel;
    if (t > 4 && t < 4.5) return trim;
    return t > 2.25 && t <= 3.75 ? panel : cloth;
  }, true);
}

for (const [y,x,r,reach] of fingers) {
  // Start deep in the palm and carry the first joint out to the knuckle.
  const splay = y*0.035;
  digit([
    [x+4,y+splay,33, 9,r*0.8], [x+20,y+splay,33, 13,r*1.1], [x+30,y+splay,25, 14,r*1.09],
    [x+31,y,9, 14,r*1.05], [x+27,y,-8, 12,r], [x+18,y-splay,-22, 11.6,r],
    [x+2,y,-27, 11,r], [x-12+reach,y,-25-reach*0.4, 10.3,r*0.93],
    [x-20+reach*0.55,y,-17-reach*0.55, 9.5,r*0.84],
    [x-24+reach*0.4,y,-11-reach*0.75, 6,5], [x-25+reach*0.4,y,-9-reach*0.75, 2,2],
  ],false);
}

digit([
  [164,-31,39, 12,10], [154,-19,41, 22,18], [144,-6,39, 20,18],
  [135, 5,34, 16,14], [127,13,26, 14,13], [123,18,15, 13,12],
  [121,20,6, 11,10], [120,21,1, 8,7], [119,22,-2, 3,3],
],true);

// Curved flatlock seam around the base of the thumb.
function thumbSeam(t) {
  return -0.81+0.58*bell((t-10.4)/1.62);
}
surface(32,4,(v,u) => {
  const t = 9.38+4.46*v;
  return back(t,thumbSeam(t)+0.085*u,0.65+0.48*Math.sin(Math.PI*u));
}, (v,u) => u <= 0.5 ? suede : cloth);
for (let i=0; i<15; i++) {
  surface(1,1,(v,u) => {
    const t = 9.46+0.28*(i+0.57*v);
    return back(t,thumbSeam(t)+0.012+u*0.025,1.3);
  },()=>panel);
}

// Swept knuckle reinforcement and its contrasting welt.
function edge(t) {
  return 0.14 + 0.22*bell((t-7)/2.2) - 0.42*bell((t-14.4)/1.6);
}
surface(50,14,(v,u) => {
  const t = 6.5 + v*8.6;
  const width = Math.min(1,0.12 + v*5,0.3+(1-v)*9);
  return back(t,edge(t)+u*width,0.42+1.15*Math.sin(Math.PI*u)*width);
},(v,u) => u < 0.1 || u > 0.94 ? suede : panel);
surface(54,2,(v,u) => {
  const t = 6.4+v*8.6;
  return back(t,edge(t)-0.07+u*0.06,0.75);
},()=>trim);
for (let i=0; i<27; i++) {
  surface(1,1,(v,u) => {
    const t = 6.6 + (i+v*0.58)*0.3;
    return back(t,edge(t)+0.085+u*0.026,1.12);
  },()=>cloth);
}
// Stretch pleats between the knuckles taper towards the fingers.
for (const center of [8.98, 10.83, 12.52]) {
  for (const shift of [-0.13,0.13]) {
    surface(3,10,(v,u) => {
      const t = center+shift+0.12*v-0.36*u;
      const a = edge(t)+0.2+0.65*u;
      return back(t,a,1.92+0.55*Math.sin(v*Math.PI)-1.0*(2*u-1)**2);
    },()=>cloth);
  }
}
// Twin chevrons printed over the heel of the hand.
for (const [start,mat] of [[8.0,trim],[8.79,white]]) {
  surface(5,20,(v,u) => back(start+v*0.48-1.14*Math.abs(u-0.5), -0.76+u*0.91,0.68),()=>mat);
}
// Rolled cuff binding and the woven race number patch. The game skins the
// straight gauntlet to the forearm and prints the number for each livery.
surface(16,48,(v,u) => back(2+1.8*v, (2*u-1)*Math.PI,0.75+1.35*Math.sin(v*Math.PI)),
  (v,u) => v <= 0.065 || v > 0.935 ? panel : suede);
surface(10,26,(v,u) => {
  const i = back(2.18+1.18*v,(u-0.5)*1.58,2.65);
  uv[i] = [32*u,32*v];
  return i;
},()=>patch);

const mesh = D.meshes.new(name);
mesh.from_pydata(vertices, [], faces);
mesh.update();
for (const m of materials) mesh.materials.append(m);
mesh.polygons.foreach_set("material_index", new Int32Array(slots));
const colors = mesh.color_attributes.new({name:"Occlusion",type:"FLOAT_COLOR",domain:"POINT"});
colors.data.foreach_set("color",new Float32Array(shades));
const layer = mesh.uv_layers.new({name:"Knit"});
layer.data.foreach_set("uv",new Float32Array(faces.flat().flatMap(i => uv[i].map(x => x/32))));
mesh.shade_smooth();
const glove = D.objects.new(name, mesh);
scene.collection.objects.link(glove);

if (!scene.camera) {
  const camera = D.objects.new("Grip study", D.cameras.new("Grip study"));
  scene.collection.objects.link(camera);
  scene.camera = camera;
  camera.data.type = "ORTHO";
  camera.data.ortho_scale = 0.19;
  camera.location = [0.155,-0.5,-0.032];
  camera.rotation_euler = [Math.PI/2,0,0];
  const key = D.objects.new("Softbox", D.lights.new("Softbox","AREA"));
  scene.collection.objects.link(key);
  key.location = [0.02,-0.24,0.28];
  key.rotation_euler = [0.65,0,-0.5];
  key.data.energy = 4;
  key.data.size = 0.25;
  scene.world = D.worlds.new("Studio");
  scene.world.color = [0.32,0.36,0.45];
}
C.view_layer.update();
await ba.session.save({path: root + "/work/glove.blend"});
const model = await ba.asset.export({path: root + "/public/models/glove.glb", objects:[name], export_animations:false});
const still = await ba.render.frame({path: root + "/work/glove-study.png"});
return {vertices: vertices.length, bytes: model.bytes, luma: still.stats.mean_luma};
