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

function fabric(label, color) {
  const mat = D.materials.get(label) || D.materials.new(label);
  mat.use_nodes = true;
  const shader = mat.node_tree.nodes.get("Principled BSDF");
  shader.inputs.get("Base Color").default_value = [...color, 1];
  shader.inputs.get("Roughness").default_value = 0.84;
  return mat;
}
const cloth = fabric("Team fabric", [0.01, 0.085, 0.11]);
const suede = fabric("Suede", [0.012, 0.016, 0.027]);
const panel = fabric("Stretch panels", [0.012, 0.26, 0.28]);
const trim = fabric("Race trim", [1, 0.83, 0.51]);
const white = fabric("Transfer", [0.94, 0.97, 1]);
const materials = [cloth, suede, panel, trim, white];
const vertices = [], faces = [], slots = [];

function vertex([x, y, z]) {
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

function sweep(path, shape, sides, material) {
  const count = (path.length - 1) * 3;
  let previous;
  for (let i = 0; i <= count; i++) {
    const t = i / 3;
    const [x,y,z,rx,ry] = sample(path, t);
    const before = sample(path, t - 0.01), after = sample(path, t + 0.01);
    const dx = after[0] - before[0], dy = after[1] - before[1], dz = after[2] - before[2];
    const bend = shape === "thumb" ? Math.atan2(-dx, dy) : Math.atan2(dx, -dz);
    const ring = [];
    for (let j = 0; j < sides; j++) {
      const angle = j * Math.PI * 2 / sides;
      const u = rx * Math.cos(angle), v = ry * Math.sin(angle);
      if (shape === "thumb") ring.push(vertex([x + u*Math.cos(bend), y + u*Math.sin(bend), z - v]));
      else if (shape === "finger") ring.push(vertex([x + u*Math.cos(bend), y - v, z + u*Math.sin(bend)]));
      else {
        // Flatten the inner palm where the fabric bears against the grip.
        const depth = shape === "palm" && v > 0 ? Math.min(v, z - 14.5) : v;
        ring.push(vertex([x + u, y, z - depth]));
      }
    }
    if (!previous) face([...ring].reverse(), material(0, 0));
    else for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      face([previous[j], previous[k], ring[k], ring[j]], material(t, j));
    }
    previous = ring;
  }
  face(previous, material(count / 3, 0));
}

// Rounded heel, narrowed wrist, padded back, then the index knuckle.
const hand = [
  [168,-77,65, 27,23], [168,-72,62, 35,30], [168,-61,56, 36,31],
  [168,-50,50, 34,30], [168,-37,43, 36,29], [169,-21,38, 38,27],
  [170, -2,35, 38,24], [171, 15,33, 36,22], [172, 30,30, 32,20],
  [173, 40,27, 24,16], [173, 45,25, 13,10], [173, 47,24, 4,3],
];
sweep(hand, "palm", 32, (t,j) => {
  if (t <= 1 || (j >= 2 && j < 15)) return suede;
  if (t <= 2 && t > 1.66) return trim;
  if (j >= 28) return panel;
  return cloth;
});

// The four fingertips hook behind the 32 mm grip. Shorten toward the little finger.
for (const [y, x, r, reach] of [[34,157,11.8,0],[11,157,12,0],[-12,155,11.5,2],[-33,153,10.5,7]]) {
  sweep([
    [x+15,y,32, 11,r*0.8], [x+27,y,22, 14,r], [x+29,y,5, 13,r],
    [x+26,y,-10, 12,r], [x+17,y,-22, 11.6,r], [x+2,y,-27, 11,r],
    [x-12+reach,y,-25-reach*0.4, 10.3,r*0.93], [x-20+reach*0.55,y,-17-reach*0.55, 9.5,r*0.84],
    [x-24+reach*0.4,y,-11-reach*0.75, 6,5], [x-25+reach*0.4,y,-9-reach*0.75, 2,2],
  ], "finger", 16, (t,j) => {
    if ((j >= 4 && j < 12) || t > 5) return suede;
    return t > 2 && t <= 2.67 ? panel : cloth;
  });
}

// Opposed thumb crosses the near face and settles below the upper switch.
sweep([
  [161,-37,43, 16,13], [149,-21,44, 23,18], [137,-4,42, 20,18],
  [124, 10,40, 16,16], [117,23,36, 15,15], [115,32,31, 13,13],
  [115, 38,28, 8,8], [115,40,27, 3,4],
], "thumb", 32, (t,j) => {
  if (j < 15 || t > 5.67) return suede;
  if (j < 20) return panel;
  if (j === 20 && t > 1.5 && t <= 5) return white;
  if (j >= 22 && j <= 25 && (t === 3 || t === 4)) return trim;
  return cloth;
});

// Low padded ribs follow the metacarpals into the folded knuckles.
for (const x of [-11, 0, 11]) {
  const pad = [];
  for (const [t,r] of [[6.1,1],[6.5,4],[7,5],[8,5],[8.6,4],[9,1]]) {
    const [cx,cy,cz,rx,rz] = sample(hand,t);
    const offset = x + (t - 7) * 1.65;
    pad.push([cx+offset,cy,cz+rz*Math.sqrt(1-(offset/rx)**2)-1,r,r*0.78]);
  }
  sweep(pad,"pad",12,() => panel);
}

// Printed racing chevrons, side seam and cuff binding follow the curved back.
function onBack(t, offset) {
  const [x,y,z,rx,rz] = sample(hand,t);
  return vertex([x+offset, y, z + rz * Math.sqrt(1 - (offset/rx)**2) + 0.65]);
}
function stripe(t0, t1, left, right, slant, mat) {
  let prev;
  const steps = Math.ceil((t1 - t0) * 6);
  for (let i = 0; i <= steps; i++) {
    const t = t0 + (t1 - t0) * i / steps;
    const row = [];
    for (let j = 0; j <= 10; j++) {
      const x = left + (right-left)*j/10;
      row.push(onBack(t + slant * x, x));
      if (prev && j) face([prev[j-1],prev[j],row[j],row[j-1]],mat);
    }
    prev = row;
  }
}
stripe(2.35,2.52,-25,25,0,trim);
stripe(3.1,8.4,22,24,0,trim);
stripe(6.7,7.7,18,19,0,white);
for (const [t,mat] of [[4.05,trim],[4.86,white]]) {
  stripe(t,t+0.58,-19,0,0.036,mat);
  stripe(t,t+0.58,0,15,-0.036,mat);
}

const mesh = D.meshes.new(name);
mesh.from_pydata(vertices, [], faces);
mesh.update();
for (const m of materials) mesh.materials.append(m);
mesh.polygons.foreach_set("material_index", new Int32Array(slots));
mesh.shade_smooth();
const glove = D.objects.new(name, mesh);
scene.collection.objects.link(glove);

if (!scene.camera) {
  const camera = D.objects.new("Grip study", D.cameras.new("Grip study"));
  scene.collection.objects.link(camera);
  scene.camera = camera;
  camera.data.type = "ORTHO";
  camera.data.ortho_scale = 0.19;
  camera.location = [0.155,-0.5,-0.015];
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
