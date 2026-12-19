import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry,
  ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Shape, ShapeGeometry,
  SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Static wheel parts share two draws. Work in the same millimetre frame as
// build_glove.js, with the back paddles at negative Z and the driver at +Z.
export function steeringWheel(accent: number) {
  const wheel = new Group();
  wheel.scale.setScalar(0.001);
  const hardware: BufferGeometry[] = [], printed: BufferGeometry[] = [];
  const rubber = 0x161921, graphite = 0x272d35, alloy = 0x9299a2;
  function part(geometry: BufferGeometry, color?: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.getAttribute("position");
    if (color === undefined) {
      // Project the same artwork onto the fascia and the raised key faces.
      const uv = g.getAttribute("uv");
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, 0.5 + pos.getX(i) / 360, 0.5 + pos.getY(i) / 180);
      }
      printed.push(g);
    } else {
      const rgb = new Color(color);
      const colors = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
      for (let i = 0; i < pos.count; i++) colors.setXYZ(i, rgb.r, rgb.g, rgb.b);
      g.setAttribute("color", colors);
      hardware.push(g);
    }
  }
  function disc(x: number, y: number, z: number, r: number, depth: number, color: number, segments = 24) {
    part(new CylinderGeometry(r, r, depth, segments).rotateX(Math.PI / 2).translate(x, y, z), color);
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1440;
  canvas.height = 720;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(4, 4);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Stagger the short satin highlights of a twill weave.
  ctx.fillStyle = "#1c2028";
  ctx.fillRect(-180, -90, 360, 180);
  ctx.fillStyle = "#262b33";
  for (let y = -90; y < 90; y += 1.5) {
    for (let x = -186 + (y + 90) % 6; x < 180; x += 6) ctx.fillRect(x, y, 3, 1.3);
  }

  // Swept shoulders, narrow thumb openings and a chamfered lower edge.
  const body = new Shape();
  body.moveTo(-78, 71);
  body.lineTo(78, 71);
  body.quadraticCurveTo(150, 79, 153, 66);
  body.lineTo(159, 49);
  body.lineTo(120, 47);
  body.quadraticCurveTo(104, 46, 104, 33);
  body.lineTo(104, -47);
  body.lineTo(80, -73);
  body.lineTo(-80, -73);
  body.lineTo(-104, -47);
  body.lineTo(-104, 33);
  body.quadraticCurveTo(-104, 46, -120, 47);
  body.lineTo(-159, 49);
  body.lineTo(-153, 66);
  body.quadraticCurveTo(-150, 79, -78, 71);
  body.closePath();
  const shell = new ExtrudeGeometry(body, {
    depth: 29, bevelSegments: 3, bevelSize: 4, bevelThickness: 4, curveSegments: 8,
  }).translate(0, 0, -15);
  part(shell, rubber);
  part(new ShapeGeometry(body, 8).translate(0, 0, 18.5));
  part(new RoundedBoxGeometry(158, 85, 8, 2, 4).translate(0, 19, 19), graphite);
  part(new RoundedBoxGeometry(151, 78, 4, 1, 2).translate(0, 19, 22), 0x06080c);

  function key(x: number, y: number, label: string, color: string) {
    disc(x, y, 20, 10, 4, 0x080a0f);
    part(new TorusGeometry(8.7, 1.1, 6, 24).translate(x, y, 22), graphite);
    disc(x, y, 22, 7.3, 4, new Color(color).multiplyScalar(0.55).getHex());
    part(new CircleGeometry(7.3, 24).translate(x, y, 24.05));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, -y, 7.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#09101a";
    ctx.font = "900 7px Arial";
    ctx.fillText(label, x, -y + 0.4, 12);
  }
  for (const s of [-1, 1]) {
    const left = s < 0;
    key(s * 137, 61, left ? "N" : "PIT", left ? "#f8fbff" : "#ff9624");
    key(s * 114, 60, left ? "−1" : "+1", "#b698ff");
    key(s * 92, 48, left ? "BB−" : "BB+", "#ffdf36");
    key(s * 92, 24, left ? "RAD" : "OV", left ? "#77caff" : "#ff4955");
    key(s * 92, 0, left ? "ACK" : "PC", "#4ce4af");
    key(s * 92, -24, left ? "DIF" : "MIX", left ? "#ff4955" : "#77caff");
    for (const [x, y] of [[81, 64], [88, -45]]) {
      disc(s * x, y, 19, 3.5, 2, alloy, 12);
      disc(s * x, y, 20, 1.9, 1, rubber, 6);
    }

    // The four grip stations match the fingers. Leave the lower end open.
    const path = [[124, 61], [149, 58], [157, 34], [157, 11], [154, -12], [152, -33], [149, -61], [145, -79]];
    const curve = new CatmullRomCurve3(path.map(([x, y]) => new Vector3(s * x, y, 0)));
    part(new TubeGeometry(curve, 40, 16, 16), rubber);
    const end = curve.getPoint(1);
    part(new CircleGeometry(16, 16).lookAt(curve.getTangent(1)).translate(end.x, end.y, 0), rubber);
    part(new RoundedBoxGeometry(54, 25, 30, 2, 9).translate(s * 127, -6, 1), rubber);
    // Knurled thumb roller and the blade behind the index and middle fingers.
    part(new CylinderGeometry(9, 9, 18, 16).translate(s * 117, -6, 13), accent);
    for (let y = -13; y <= 1; y += 3.5) {
      part(new CylinderGeometry(9.4, 9.4, 1.4, 16).translate(s * 117, y, 13), graphite);
    }
    part(new RoundedBoxGeometry(58, 39, 5, 1, 2).translate(s * 102, 23, -25), graphite);
    part(new RoundedBoxGeometry(15, 29, 10, 1, 3).translate(s * 77, 23, -21), alloy);
  }

  // Indexed selectors with fluted edges and raised pointers.
  const palette = ["#f45453", "#ffe869", "#56ce9e", "#6db1fa", "#dddbea", "#ffa751"];
  for (const [index, x] of [-53, 0, 53].entries()) {
    const y = -46;
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      ctx.strokeStyle = palette[(index + Math.floor(i / 2)) % palette.length];
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(x, -y, 18, a - Math.PI / 2 - 0.25, a - Math.PI / 2 + 0.25);
      ctx.stroke();
      ctx.fillStyle = "#121721";
      ctx.font = "bold 5px Arial";
      ctx.fillText(String(i + 1), x + 18 * Math.sin(a), -y - 18 * Math.cos(a) + 0.4);
    }
    disc(x, y, 21, 14, 6, rubber);
    disc(x, y, 26, 11, 8, graphite);
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      disc(x + Math.sin(a) * 11, y + Math.cos(a) * 11, 26, 1.2, 7, rubber, 6);
    }
    const angle = [1, -2, -1][index] * Math.PI / 6;
    part(new RoundedBoxGeometry(6, 21, 6, 1, 2).rotateZ(angle).translate(x, y, 31),
      [0x10cca1, 0xe9ebed, 0xf53840][index]);
    disc(x - 7 * Math.sin(angle), y + 7 * Math.cos(angle), 34, 1.6, 0.5, rubber, 10);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  wheel.add(new Mesh(mergeGeometries(printed), new MeshStandardMaterial({ map, roughness: 0.53 })));
  wheel.add(new Mesh(mergeGeometries(hardware), new MeshStandardMaterial({ vertexColors: true, roughness: 0.46 })));
  return wheel;
}
