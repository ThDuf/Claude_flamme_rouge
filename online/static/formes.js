// Les petites formes des décors (vue 3D) : des pièces simples peintes d'une couleur, fusionnées en une seule
// géométrie (la carte graphique dessine alors tout un village en une fois). Une pièce : [géométrie, matrice, couleur]
// (couleur null : la géométrie est déjà peinte). Chaque forme est posée sur y = 0, sa façade vers +z.

import * as THREE from "three";

const Y_AXIS = new THREE.Vector3(0, 1, 0);

export function mergeParts(list) {
  const position = [], normal = [], color = [];
  for (const [geometry, matrix, paint] of list) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    const c = paint && new THREE.Color(paint);
    for (const v of g.attributes.position.array) position.push(v);
    for (const v of g.attributes.normal.array) normal.push(v);
    if (!c) for (const v of g.attributes.color.array) color.push(v);
    else for (let i = 0; i < g.attributes.position.count; i++) color.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  return out;
}

// une forme (liste de pièces) posée en (x, y, z), tournée de `turn` autour de la verticale, penchée de `tilt`
export function placed(list, x, y, z, turn = 0, scale = 1, tilt = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  o.rotation.set(tilt, turn, 0, "YXZ");
  o.scale.setScalar(scale);
  o.updateMatrix();
  return list.map(([g, m, c]) => [g, m ? o.matrix.clone().multiply(m) : o.matrix, c]);
}

const move = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const box = (w, h, d, x, y, z, color) => [new THREE.BoxGeometry(w, h, d), move(x, y, z), color];

// un bâton de a à b
export function rod(a, b, radius, color, sides = 5) {
  const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from), length = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir.clone().normalize());
  const m = new THREE.Matrix4().compose(from.addScaledVector(dir, 0.5), q, new THREE.Vector3(1, 1, 1));
  return [new THREE.CylinderGeometry(radius, radius, length, sides), m, color];
}

// un toit à deux pans, le faîte le long de x
export function gable(w, h, d) {
  const x = w / 2, z = d / 2, A = [-x, 0, z], B = [x, 0, z], C = [x, 0, -z], D = [-x, 0, -z], E = [-x, h, 0], F = [x, h, 0];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(
    [A, B, F, A, F, E, C, D, E, C, E, F, B, C, F, D, A, E, A, D, C, A, C, B].flat(), 3));
  g.computeVertexNormals();
  return g;
}

// une maison de village : murs clairs, toit de tuiles, porte et volets de couleur, cheminée ; `lit` : les fenêtres
// éclairées, à part (elles brillent), les autres sombres
export function house({ w, d, h, wall, roof, shutter, chimney, lights }) {
  const solid = [box(w, h + 0.1, d, 0, (h - 0.1) / 2, 0, wall), box(w + 0.015, 0.06, d + 0.015, 0, 0.03, 0, "#b8ab95"),
                 [gable(w + 0.1, d * 0.42, d + 0.14), move(0, h - 0.01, 0), roof]];
  const lit = [];
  if (chimney) {
    solid.push(box(0.1, 0.24, 0.1, chimney * w * 0.3, h + d * 0.3, -d * 0.12, wall),
               box(0.12, 0.03, 0.12, chimney * w * 0.3, h + d * 0.3 + 0.13, -d * 0.12, roof));
  }
  const pane = (x, y, side, on) => {
    const z = side * (d / 2);
    (on ? lit : solid).push(box(0.1, 0.13, 0.012, x, y, z, on ? "#ffd98a" : "#39424f"));
    for (const s of [-1, 1]) solid.push(box(0.05, 0.15, 0.02, x + s * 0.079, y, z, shutter));
  };
  solid.push(box(0.13, 0.27, 0.02, 0, 0.135, d / 2, shutter), box(0.17, 0.03, 0.05, 0, 0.29, d / 2, "#d8ccb4"));
  let k = 0;
  for (const side of [1, -1]) {
    for (const x of [-w * 0.32, w * 0.32]) pane(x, 0.24, side, lights(k++));
    if (h > 0.7) for (const x of [-w * 0.32, 0, w * 0.32]) pane(x, 0.62, side, lights(k++));
  }
  return { solid, lit };
}

// une rose trémière : une tige et ses fleurs, de plus en plus petites vers le haut
export function hollyhock(height, color) {
  const parts = [rod([0, 0, 0], [0, height, 0], 0.007, "#4d7c3a", 4), [new THREE.OctahedronGeometry(0.045), move(0, 0.03, 0), "#4d7c3a"]];
  for (let i = 0; i < 4; i++) {
    parts.push([new THREE.OctahedronGeometry(0.036 - i * 0.005), move(i % 2 ? 0.014 : -0.014, height * (0.4 + i * 0.19), 0.012), color]);
  }
  return parts;
}

// une église : la nef, le clocher carré et sa flèche, la porte, les vitraux (éclairés) ; la façade vers +z
export function church(wall, roof) {
  const solid = [box(0.85, 0.95, 1.5, 0, 0.375, -0.55, wall), [gable(1.6, 0.42, 0.97), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0.84, -0.55), roof],
    box(0.52, 1.75, 0.52, 0, 0.775, 0.4, wall), box(0.58, 0.05, 0.58, 0, 1.63, 0.4, "#d8ccb4"),
    [new THREE.ConeGeometry(0.39, 0.95, 4), new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(0, 2.12, 0.4), roof],
    box(0.2, 0.36, 0.03, 0, 0.18, 0.665, "#6b3f22"), box(0.018, 0.2, 0.018, 0, 2.66, 0.4, "#3b3b3b"), box(0.1, 0.018, 0.018, 0, 2.69, 0.4, "#3b3b3b")];
  for (const [x, z] of [[0, 0.665], [0.265, 0.4], [-0.265, 0.4]]) solid.push(box(x ? 0.02 : 0.16, 0.26, x ? 0.16 : 0.02, x, 1.38, z, "#39424f")); // les abat-son
  const lit = [];
  for (const x of [-0.43, 0.43]) for (const z of [-1.05, -0.65, -0.25]) lit.push(box(0.015, 0.3, 0.11, x, 0.48, z, "#ffc46b"));
  return { solid, lit };
}

// un parasol rayé, un peu penché, planté dans le sable
export function parasol(a, b) {
  const g = new THREE.ConeGeometry(0.36, 0.17, 10, 1, true).toNonIndexed(), under = g.clone();
  const p = under.attributes.position; // le dessous de la toile : les mêmes faces, retournées
  for (let i = 0; i < p.count; i += 3) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1));
    p.setXYZ(i + 1, x, y, z);
  }
  under.computeVertexNormals();
  for (const part of [g, under]) {
    const colors = [], c = new THREE.Color(), n = part.attributes.position;
    for (let i = 0; i < n.count; i += 3) {
      const x = n.getX(i) + n.getX(i + 1) + n.getX(i + 2), z = n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2);
      c.set(Math.floor(((Math.atan2(x, z) / Math.PI + 1) * 5) + 1e-6) % 2 ? a : b);
      for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
    }
    part.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }
  return [rod([0, -0.1, 0], [0, 0.66, 0], 0.012, "#f1ede2"), [g, move(0, 0.6, 0), null], [under, move(0, 0.597, 0), null]];
}

export const towel = (color, stripe) => [box(0.22, 0.016, 0.5, 0, 0.012, 0, color), box(0.222, 0.017, 0.07, 0, 0.0125, 0.15, stripe),
                                         box(0.222, 0.017, 0.07, 0, 0.0125, -0.15, stripe)];

// une barque tirée sur le sable : la coque, le liston, deux bancs
export function dinghy(color) {
  const shape = (k) => {
    const s = new THREE.Shape();
    s.moveTo(-0.17 * k, -0.4 * k);
    s.lineTo(0.17 * k, -0.4 * k);
    s.quadraticCurveTo(0.24 * k, 0.1 * k, 0, 0.5 * k);
    s.quadraticCurveTo(-0.24 * k, 0.1 * k, -0.17 * k, -0.4 * k);
    return s;
  };
  const slab = (k, depth, y) => new THREE.ExtrudeGeometry(shape(k), { depth, bevelEnabled: false, curveSegments: 5 }).rotateX(Math.PI / 2).translate(0, y, 0);
  return [[slab(1, 0.17, 0.17), null, color], [slab(1.05, 0.03, 0.19), null, "#f5f0e4"], [slab(0.86, 0.01, 0.197), null, "#7a5a36"],
          box(0.34, 0.02, 0.07, 0, 0.21, 0.08, "#c9a26b"), box(0.32, 0.02, 0.07, 0, 0.21, -0.2, "#c9a26b")];
}

// un rocher sombre couvert d'huîtres : des coquilles grises et rugueuses, certaines ouvertes sur leur nacre
export function oysterRock(size, seed, rnd) {
  const flat = [1.15, 0.72, 1], parts = [[new THREE.DodecahedronGeometry(size, 0).scale(...flat), null, rnd(seed * 1.3) < 0.5 ? "#57524a" : "#4b4a45"]];
  const o = new THREE.Object3D(), count = Math.round(10 + size * 34);
  for (let i = 0; i < count; i++) {
    const s = seed * 7.1 + i * 2.3, up = 0.15 + rnd(s) * 0.85, a = i * 2.4 + rnd(s * 1.7), side = Math.sqrt(1 - up * up);
    const out = new THREE.Vector3(Math.cos(a) * side, up, Math.sin(a) * side);
    o.position.copy(out).multiply(new THREE.Vector3(...flat)).multiplyScalar(size * 0.9);
    o.quaternion.setFromUnitVectors(Y_AXIS, out);
    o.rotateY(rnd(s * 2.9) * 6);
    o.rotateX((rnd(s * 3.7) - 0.5) * 0.9);
    const k = 0.042 + rnd(s * 4.3) * 0.026;
    o.updateMatrix();
    parts.push([new THREE.IcosahedronGeometry(k, 0).scale(0.8, 0.42, 1.3), o.matrix.clone(), ["#b9b6aa", "#9d9f9c", "#d3cfc2", "#8b9088"][i % 4]]);
    if (i % 3 === 0) parts.push([new THREE.CylinderGeometry(k * 0.62, k * 0.5, 0.008, 7).scale(0.85, 1, 1.4).translate(0, k * 0.4, 0), o.matrix.clone(), "#f7f3ea"]);
  }
  return parts;
}

// un carrelet : une cabane de pêcheur sur pilotis, sa passerelle vers la terre (−z) et son filet carré au bout d'un mât
export function carrelet(wall, bridge) {
  const wood = "#8a7358", dark = "#5c4a38", deck = 0.72, out = 0.85;
  const parts = [box(0.86, 0.05, 0.86, 0, deck, 0, wood), box(0.56, 0.42, 0.52, 0, deck + 0.23, -0.08, wall),
    [gable(0.7, 0.17, 0.66), move(0, deck + 0.43, -0.08), "#7d8790"], box(0.13, 0.27, 0.02, -0.12, deck + 0.16, 0.185, dark), box(0.13, 0.12, 0.02, 0.13, deck + 0.26, 0.185, "#39424f"),
    box(0.2, 0.035, bridge, 0, deck, -0.43 - bridge / 2, wood)];
  for (const x of [-0.36, 0.36]) for (const z of [-0.36, 0.36]) parts.push(rod([x * 1.08, -1.2, z * 1.08], [x, deck, z], 0.022, dark));
  for (let z = -0.9; z > -0.4 - bridge; z -= 0.7) for (const x of [-0.08, 0.08]) parts.push(rod([x, -1.2, z], [x, deck, z], 0.016, dark));
  for (const x of [-0.4, 0.4]) parts.push(rod([x, deck + 0.2, 0.41], [x, deck, 0.41], 0.012, dark), rod([x, deck + 0.2, 0.41], [x, deck + 0.2, -0.41], 0.01, dark));
  parts.push(rod([-0.4, deck + 0.2, 0.41], [0.4, deck + 0.2, 0.41], 0.01, dark));
  const top = [0, deck + 0.95, out], net = deck - 0.12, r = 0.4;
  parts.push(rod([0, deck + 0.1, 0.35], top, 0.018, dark));
  for (const [x, z] of [[-r, -r], [r, -r], [r, r], [-r, r]]) parts.push(rod([x, net, out + z], top, 0.006, "#d8d2c4", 3));
  for (let i = 0; i <= 5; i++) { // les mailles
    const q = -r + (i * 2 * r) / 5, thick = i % 5 ? 0.004 : 0.012;
    parts.push(rod([q, net, out - r], [q, net, out + r], thick, "#e8e2d2", 3), rod([-r, net, out + q], [r, net, out + q], thick, "#e8e2d2", 3));
  }
  return parts;
}

// l'arche fleurie des mariés : un arceau de feuillage piqué de fleurs
export function flowerArch(rnd) {
  const parts = [], R = 0.52, H = 0.62, at = (f) => { // f de 0 à 1 : un pied, l'arrondi, l'autre pied
    const side = H / (2 * H + Math.PI * R);
    if (f < side) return [-R, (f / side) * H];
    if (f > 1 - side) return [R, ((1 - f) / side) * H];
    const a = Math.PI * (1 - (f - side) / (1 - 2 * side));
    return [Math.cos(a) * R, H + Math.sin(a) * R];
  };
  const colors = ["#ffffff", "#fbcfe8", "#f472b6", "#fff1f2", "#fda4af"];
  for (let i = 0; i <= 44; i++) {
    const [x, y] = at(i / 44);
    parts.push([new THREE.OctahedronGeometry(0.062 + rnd(i * 3.1) * 0.02), move(x, y, 0), i % 2 ? "#3f7d3f" : "#5b9a4a"]);
    for (let k = 0; k < 2; k++) {
      const s = i * 5.3 + k * 2.9;
      parts.push([new THREE.IcosahedronGeometry(0.03 + rnd(s) * 0.022, 0),
                  move(x + (rnd(s * 1.7) - 0.5) * 0.11, y + (rnd(s * 2.3) - 0.5) * 0.11, (k ? -1 : 1) * (0.045 + rnd(s * 3.1) * 0.03)), colors[Math.floor(rnd(s * 4.7) * 5)]]);
    }
  }
  return parts;
}

// une guirlande de fanions entre deux points, qui pend un peu au milieu ; les fanions se voient des deux côtés
export function bunting(a, b, colors, sag = 0.16) {
  const parts = [], length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(3, Math.round(length / 0.2));
  const at = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f), a[2] + (b[2] - a[2]) * f];
  for (let i = 0; i < n; i++) {
    const p = at(i / n), q = at((i + 1) / n), l = (f, k) => p[k] + (q[k] - p[k]) * f;
    parts.push(rod(p, q, 0.005, "#f5f5f4", 3));
    const u = [l(0.12, 0), l(0.12, 1), l(0.12, 2)], v = [l(0.88, 0), l(0.88, 1), l(0.88, 2)], w = [l(0.5, 0), l(0.5, 1) - 0.17, l(0.5, 2)];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...u, ...w, ...v, ...u, ...v, ...w], 3));
    g.computeVertexNormals();
    parts.push([g, null, colors[i % colors.length]]);
  }
  return parts;
}

// la place du village : des pavés clairs, une fontaine, un arbre, deux tables sous leurs parasols
export function square() {
  const parts = [[new THREE.CylinderGeometry(1.0, 1.05, 0.1, 28), move(0, 0.03, 0), "#cdbd9d"], [new THREE.CylinderGeometry(0.72, 0.72, 0.1, 28), move(0, 0.034, 0), "#dccfb3"],
    [new THREE.CylinderGeometry(0.24, 0.26, 0.14, 10), move(0, 0.13, 0), "#a99a7c"], [new THREE.CylinderGeometry(0.2, 0.2, 0.02, 10), move(0, 0.2, 0), "#7fb4d6"],
    [new THREE.CylinderGeometry(0.035, 0.05, 0.3, 8), move(0, 0.28, 0), "#a99a7c"], [new THREE.SphereGeometry(0.055, 8, 6), move(0, 0.46, 0), "#a99a7c"],
    rod([0.1, 0, 0.72], [0.1, 0.62, 0.72], 0.045, "#7a6248", 7), [new THREE.IcosahedronGeometry(0.42, 1), move(0.1, 0.92, 0.72), "#6f9f48"]];
  for (const [x, z, color] of [[-0.55, -0.5, "#e2574c"], [0.35, -0.72, "#3b82c4"]]) {
    parts.push(...placed(parasol(color, "#fffaf0"), x, 0.08, z, 0.3, 0.95), [new THREE.CylinderGeometry(0.13, 0.13, 0.02, 12), move(x, 0.28, z), "#f5f0e4"]);
    for (const s of [-1, 1]) parts.push(box(0.09, 0.13, 0.09, x + s * 0.23, 0.14, z, "#5b7f95"));
  }
  return parts;
}
