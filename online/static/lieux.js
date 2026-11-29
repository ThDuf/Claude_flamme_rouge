// Les décors propres à certains parcours (vue 3D) : la mer autour d'une île, des plages, une forêt, un village,
// des phares, un fort… Chaque lieu est décrit dans le repère de la carte (x vers la droite, y vers le haut de la
// carte, une case = 1), comme les cases envoyées par flamme_rouge/scene.py ; en Three.js, z = −y.
//
// Le terrain (board3d.js, class Terrain) se calcule d'abord comme partout, puis le lieu le retouche :
//   - hors de la côte, il plonge sous la mer ; près d'une plage, il descend en pente douce jusqu'à l'eau ;
//   - une colline peut s'ajouter (un plateau en haut, pour un fort).
// Le décor commun (arbres, spectateurs) évite la mer, les plages, le village et les monuments.

import * as THREE from "three";

const SEA_LEVEL = -0.2; // la mer, un peu sous la plaine
const SEA_FLOOR = -1.4; // le fond, au large
const SEA = "#2f7fa8", FOAM = "#f1f7fb";
const SAND = "#e3cf9a", WET_SAND = "#b9a473", SEABED = "#8f8a66", SEABED_DEEP = "#4f5f52";
const SHORE_ROCK = "#857b6c";
const BEACH_SLOPE = 0.14, SHORE_SLOPE = 0.5; // montée du terrain par case depuis l'eau : plage, côte ordinaire
const WALLS = ["#f4f0e6", "#ece3d0", "#f8f5ef", "#e9dcc3"]; // maisons blanches ou crème…
const ROOFS = ["#c0603a", "#b5532f", "#cf7448", "#a94b2b"]; // … aux toits de tuiles
const STONE = "#cbbd9f", STONE_DARK = "#a99a7c";

const smooth = (a, b, v) => { const f = Math.min(Math.max((v - a) / (b - a), 0), 1); return f * f * (3 - 2 * f); };
const lerp = (a, b, f) => a + (b - a) * f;
const rnd = (seed) => { const x = Math.sin(seed * 91.7 + 47.3) * 43758.5453; return x - Math.floor(x); };

// ------------------------------------------------------------------ les lieux

const PLACES = {
  "Ile d'Aix": {
    // la côte de l'île (le parcours est dessus), adoucie ensuite ; la mer tout autour
    coast: [[-4.2, 28], [-9, 36], [-8, 46], [2, 50], [15, 48], [28, 46], [38, 42], [41, 32], [37, 24], [28, 21.5],
            [23.8, 24.4], [12.2, 13.6], [14.5, 11], [16, 4], [14, -3], [6, -4.5], [-2, -4.5], [-5.5, -2.6],
            [-8.4, -0.6], [-9.2, 2.2], [-6.5, 5], [-5.8, 7.5], [-4.2, 10]],
    // les plages : le long de l'arrivée (à l'ouest) et de la grande diagonale (au sud-est)
    beaches: [{ from: [-3.5, 11.5], to: [-3.5, 29], r: 3 }, { from: [11.5, 13.5], to: [24, 24.5], r: 3 }],
    // une forêt autour de la boucle du haut
    forests: [{ at: [28.6, 33.1], r: 7.5 }],
    // un petit village le long de la route, après le départ (et son clocher)
    villages: [{ rects: [[8.9, 1.2, 13.6, 11], [1.6, 2.4, 5.6, 10.6]], church: [11.4, 6.6] }],
    // deux phares, blancs en bas et rouges en haut, sur la pointe
    lighthouses: [[-4.5, 6.0], [-7.6, 1.5]],
    // un petit fort sur une colline, dans la boucle
    forts: [{ at: [16.9, 31.8], hill: 1.3, r: 4.6, flat: 1.6 }],
  },
};

export function placeFor(name) {
  const def = PLACES[name];
  return def ? new Place(def) : null;
}

// ------------------------------------------------------------------ géométrie (repère de la carte)

// une ligne brisée fermée adoucie (Chaikin) : la côte n'a pas d'angles
function soften(points, rounds = 3) {
  let p = points;
  for (let r = 0; r < rounds; r++) {
    const q = [];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      q.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]);
    });
    p = q;
  }
  return p;
}

function segmentDistance(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.min(Math.max(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

class Place {
  constructor(def) {
    this.def = def;
    this.coast = def.coast ? soften(def.coast) : null;
  }

  // distance à la côte, positive sur terre, négative en mer (Infinity sans côte)
  land(x, y) {
    if (!this.coast) return Infinity;
    let d = Infinity, inside = false;
    const p = this.coast;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[j], b = p[i];
      d = Math.min(d, segmentDistance(x, y, a, b));
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside ? d : -d;
  }

  // de 0 à 1 : sur une plage
  beach(x, y) {
    let w = 0;
    for (const b of this.def.beaches || []) {
      w = Math.max(w, 1 - smooth(b.r - 1, b.r + 1, segmentDistance(x, y, b.from, b.to)));
    }
    return w;
  }

  inVillage(x, y, margin = 0) {
    return (this.def.villages || []).some((v) => v.rects.some(([x0, y0, x1, y1]) =>
      x > x0 - margin && x < x1 + margin && y > y0 - margin && y < y1 + margin));
  }

  inForest(x, y) {
    return (this.def.forests || []).some((f) => Math.hypot(x - f.at[0], y - f.at[1]) < f.r);
  }

  // ---------------------------------------------------------------- le terrain retouché

  // `T` : le terrain de board3d.js (grille T.h de T.nx × T.nz points, tous les `step`, depuis T.x0, T.z0)
  shape(T, step) {
    const tops = (this.def.forts || []).map((f) => T.at(f.at[0], -f.at[1]) + f.hill); // le haut des collines
    for (let j = 0; j < T.nz; j++) {
      for (let i = 0; i < T.nx; i++) {
        const k = j * T.nx + i, x = T.x0 + i * step, y = -(T.z0 + j * step);
        let h = T.h[k];
        (this.def.forts || []).forEach((f, n) => { // une colline au sommet plat
          const d = Math.hypot(x - f.at[0], y - f.at[1]);
          if (d < f.r) h = lerp(h, Math.max(h, tops[n]), 1 - smooth(f.flat, f.r, d));
        });
        if (this.coast) { // la côte : jamais au-dessus d'une pente qui sort de l'eau, et au large, le fond
          const d = this.land(x, y);
          const slope = lerp(SHORE_SLOPE, BEACH_SLOPE, this.beach(x, y));
          h = Math.max(Math.min(h, SEA_LEVEL + 0.03 + slope * d), SEA_FLOOR);
        }
        T.h[k] = h;
      }
    }
  }

  // la couleur du sol au point (x, z) de Three.js : sable des plages, rochers de la côte, fond de la mer
  tint(x, z, c) {
    if (!this.coast) return;
    const y = -z, d = this.land(x, y), b = this.beach(x, y);
    if (b > 0) {
      c.lerp(this.sand || (this.sand = new THREE.Color(SAND)), b * (1 - smooth(2.4, 3.3, d)));
      c.lerp(this.wet || (this.wet = new THREE.Color(WET_SAND)), b * (1 - smooth(0, 0.7, Math.abs(d + 0.1))));
    }
    c.lerp(this.rock || (this.rock = new THREE.Color(SHORE_ROCK)), (1 - b) * (1 - smooth(0.4, 1.3, d)));
    c.lerp(this.bed || (this.bed = new THREE.Color(SEABED)), smooth(0, -1.5, d));
  }

  // un arbre du décor commun peut-il pousser en (x, z) ? (les forêts ont leurs propres arbres)
  allowsTree(x, z) {
    const y = -z;
    if (this.land(x, y) < 1.6 || this.beach(x, y) > 0.2 || this.inVillage(x, y, 0.6) || this.inForest(x, y)) return false;
    if ((this.def.forts || []).some((f) => Math.hypot(x - f.at[0], y - f.at[1]) < f.flat + 0.8)) return false;
    return !(this.def.lighthouses || []).some(([lx, ly]) => Math.hypot(x - lx, y - ly) < 1.3);
  }

  // un spectateur peut-il se tenir en (x, z) ? (pas dans l'eau)
  dry(x, z) {
    return this.land(x, -z) > 0.4;
  }

  // les arbres des forêts : serrés, des feuillus et quelques sapins ; [x, y, z, taille, teinte, feuillu]
  forestSpots(T) {
    const spots = [];
    (this.def.forests || []).forEach((f, n) => {
      let k = n * 1000;
      for (let y = f.at[1] - f.r; y < f.at[1] + f.r; y += 0.85) {
        for (let x = f.at[0] - f.r; x < f.at[0] + f.r; x += 0.85) {
          k++;
          const px = x + (rnd(k * 1.3) - 0.5) * 0.6, py = y + (rnd(k * 2.9) - 0.5) * 0.6, z = -py;
          const edge = Math.hypot(px - f.at[0], py - f.at[1]) / f.r; // plus clairsemée sur ses bords
          if (edge > 1 || rnd(k * 4.1) > 0.9 - 0.5 * edge * edge) continue;
          if (T.nearAt(px, z) < 1.0 || this.land(px, py) < 1.6) continue;
          spots.push([px, T.at(px, z), z, 0.75 + rnd(k * 5.7) * 0.6, rnd(k * 6.1), rnd(k * 7.3) < 0.65]);
        }
      }
    });
    return spots;
  }

  // ---------------------------------------------------------------- la mer et les monuments

  build(road, T, step) {
    const group = new THREE.Group();
    if (this.coast) group.add(this.sea(T, step), this.foam());
    for (const v of this.def.villages || []) group.add(this.village(v, T));
    this.lights = (this.def.lighthouses || []).map(([x, y], n) => {
      const house = this.lighthouse(n);
      house.position.set(x, Math.max(T.at(x, -y), SEA_LEVEL) - 0.05, -y);
      group.add(house);
      return house.userData.lamp;
    });
    for (const f of this.def.forts || []) {
      const fort = this.fort();
      fort.position.set(f.at[0], T.at(f.at[0], -f.at[1]) - 0.03, -f.at[1]);
      fort.rotation.y = 0.35;
      group.add(fort);
    }
    return group;
  }

  sea(T, step) {
    const w = (T.nx - 1) * step + 400, d = (T.nz - 1) * step + 400; // jusqu'à l'horizon
    const g = new THREE.PlaneGeometry(w, d, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(T.x0 + ((T.nx - 1) * step) / 2, SEA_LEVEL, T.z0 + ((T.nz - 1) * step) / 2);
    const m = new THREE.Mesh(g, new THREE.MeshPhongMaterial({
      color: SEA, specular: "#d8ecff", shininess: 90, transparent: true, opacity: 0.84, depthWrite: false }));
    m.receiveShadow = true;
    m.renderOrder = 1; // après le fond, pour la transparence
    // le fond du large, au-delà du terrain (sinon on verrait le ciel à travers l'eau)
    const bed = new THREE.Mesh(g.clone().translate(0, SEA_FLOOR - SEA_LEVEL - 0.05, 0),
                               new THREE.MeshLambertMaterial({ color: SEABED_DEEP }));
    const group = new THREE.Group();
    group.add(bed, m);
    return group;
  }

  // l'écume le long du rivage : un ruban blanc qui respire avec les vagues
  foam() {
    const p = this.coast, pos = [];
    const out = (i, f) => { // un point de la côte, poussé vers le large de f
      const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
      const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
      let nx = ty / l, ny = -tx / l; // la normale ; vers le large si on en sort
      if (this.land(p[i][0] + nx * 0.3, p[i][1] + ny * 0.3) > this.land(p[i][0], p[i][1])) { nx = -nx; ny = -ny; }
      return [p[i][0] + nx * f, SEA_LEVEL + 0.012, -(p[i][1] + ny * f)];
    };
    for (let i = 0; i < p.length; i++) {
      const j = (i + 1) % p.length;
      const a0 = out(i, -0.05), a1 = out(i, 0.32), b0 = out(j, -0.05), b1 = out(j, 0.32);
      pos.push(...a0, ...a1, ...b1, ...a0, ...b1, ...b0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.foamMat = new THREE.MeshBasicMaterial({ color: FOAM, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(g, this.foamMat);
    m.renderOrder = 2;
    return m;
  }

  // des maisons blanches aux toits de tuiles, alignées sur la route, et une église au clocher pointu
  village(v, T) {
    const group = new THREE.Group(), houses = [];
    let k = 0;
    for (const [x0, y0, x1, y1] of v.rects) {
      for (let y = y0 + 0.5; y < y1 - 0.3; y += 1.25) {
        for (let x = x0 + 0.5; x < x1 - 0.3; x += 1.3) {
          k++;
          if (rnd(k * 3.3) > 0.8) continue;
          const px = x + (rnd(k * 1.1) - 0.5) * 0.3, py = y + (rnd(k * 2.2) - 0.5) * 0.3, z = -py;
          const w = 0.6 + rnd(k * 4.4) * 0.35, d = 0.55 + rnd(k * 5.5) * 0.25;
          if (T.nearAt(px, z) < 0.45 + Math.max(w, d) / 2 || this.land(px, py) < 1) continue;
          if (v.church && Math.hypot(px - v.church[0], py - v.church[1]) < 1.1) continue;
          houses.push({ x: px, z, y: T.at(px, z) - 0.08, w, d, h: 0.5 + rnd(k * 6.6) * 0.2, turn: rnd(k * 7.7) < 0.5,
                        wall: WALLS[Math.floor(rnd(k * 8.8) * WALLS.length)], roof: ROOFS[Math.floor(rnd(k * 9.9) * ROOFS.length)] });
        }
      }
    }
    if (houses.length) {
      const wallGeo = new THREE.BoxGeometry(1, 1, 1);
      wallGeo.translate(0, 0.5, 0);
      const roofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      roofGeo.rotateY(Math.PI / 4);
      roofGeo.translate(0, 0.5, 0);
      const walls = new THREE.InstancedMesh(wallGeo, new THREE.MeshLambertMaterial({ color: "#ffffff" }), houses.length);
      const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshLambertMaterial({ color: "#ffffff" }), houses.length);
      const m = new THREE.Object3D(), c = new THREE.Color();
      houses.forEach((h, i) => {
        m.rotation.y = h.turn ? Math.PI / 2 : 0;
        m.position.set(h.x, h.y, h.z);
        m.scale.set(h.w, h.h + 0.08, h.d);
        m.updateMatrix();
        walls.setMatrixAt(i, m.matrix);
        walls.setColorAt(i, c.set(h.wall));
        m.position.y = h.y + h.h + 0.08;
        m.scale.set(h.w * 1.12, 0.38, h.d * 1.12);
        m.updateMatrix();
        roofs.setMatrixAt(i, m.matrix);
        roofs.setColorAt(i, c.set(h.roof));
      });
      for (const mesh of [walls, roofs]) { mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); }
    }
    if (v.church) {
      const [cx, cy] = v.church, y = T.at(cx, -cy) - 0.08;
      const white = new THREE.MeshLambertMaterial({ color: WALLS[0] }), tiles = new THREE.MeshLambertMaterial({ color: ROOFS[1] });
      const nave = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.75, 1.5), white);
      nave.position.set(cx, y + 0.375, -cy + 0.2);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.6, 1.5, 3), tiles); // un toit à deux pans
      roof.rotation.x = Math.PI / 2;
      roof.rotation.y = Math.PI;
      roof.scale.set(1, 1, 0.55);
      roof.position.set(cx, y + 0.95, -cy + 0.2);
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.6, 0.5), white);
      tower.position.set(cx, y + 0.8, -cy - 0.75);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.9, 4), tiles);
      spire.rotation.y = Math.PI / 4;
      spire.position.set(cx, y + 2.05, -cy - 0.75);
      for (const mesh of [nave, roof, tower, spire]) { mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); }
    }
    return group;
  }

  // un phare : la tour blanche en bas, rouge en haut, la galerie, la lanterne qui s'allume et s'éteint
  lighthouse(n) {
    const group = new THREE.Group();
    const add = (geo, color, y, extra = {}) => {
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, ...extra }));
      m.position.y = y;
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const base = add(new THREE.DodecahedronGeometry(0.7, 0), SHORE_ROCK, 0.05); // le rocher
    base.scale.set(1, 0.45, 1);
    base.rotation.y = n;
    add(new THREE.CylinderGeometry(0.27, 0.34, 1.5, 16), "#f7f7f2", 0.95); // blanc en bas…
    add(new THREE.CylinderGeometry(0.22, 0.27, 0.95, 16), "#d0312d", 2.17); // … rouge en haut
    add(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 16), "#2b2f36", 2.67); // la galerie
    const lamp = add(new THREE.CylinderGeometry(0.17, 0.17, 0.32, 12), "#fff3b0", 2.86, { emissive: "#ffd34d", emissiveIntensity: 0.6 });
    add(new THREE.ConeGeometry(0.24, 0.3, 12), "#d0312d", 3.17); // le chapeau
    group.userData.lamp = lamp;
    return group;
  }

  // un petit fort : murs de pierre, quatre bastions en pointe, le donjon et son drapeau
  fort() {
    const group = new THREE.Group();
    const stone = new THREE.MeshLambertMaterial({ color: STONE }), dark = new THREE.MeshLambertMaterial({ color: STONE_DARK });
    const box = (w, h, d, x, y, z, mat = stone, turn = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.rotation.y = turn;
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const s = 1.25, wall = 0.55; // demi-côté, hauteur des murs
    box(2 * s, wall, 0.2, 0, wall / 2, s);
    box(2 * s, wall, 0.2, 0, wall / 2, -s);
    box(0.2, wall, 2 * s, s, wall / 2, 0);
    box(0.2, wall, 2 * s, -s, wall / 2, 0);
    for (const [x, z] of [[s, s], [s, -s], [-s, s], [-s, -s]]) {
      box(0.62, wall + 0.12, 0.62, x, (wall + 0.12) / 2, z, stone, Math.PI / 4); // le bastion, en losange
      box(0.66, 0.06, 0.66, x, wall + 0.15, z, dark, Math.PI / 4);
    }
    box(1.0, 0.85, 1.0, 0, 0.425, 0); // le donjon
    box(1.06, 0.07, 1.06, 0, 0.88, 0, dark);
    box(0.5, 0.32, 0.12, 0, 0.16, s + 0.02, dark); // la porte
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), new THREE.MeshLambertMaterial({ color: "#444" }));
    pole.position.set(0, 1.35, 0);
    group.add(pole);
    ["#1f4fa8", "#f5f5f5", "#d0312d"].forEach((color, i) => { // le drapeau
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.01), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
      band.position.set(0.09 + i * 0.14, 1.65, 0);
      group.add(band);
    });
    return group;
  }

  // les lanternes clignotent, l'écume va et vient
  update(t) {
    (this.lights || []).forEach((lamp, n) => {
      lamp.material.emissiveIntensity = 0.3 + 0.9 * Math.max(0, Math.sin(t * 1.6 + n * 2.1)) ** 4;
    });
    if (this.foamMat) this.foamMat.opacity = 0.4 + 0.25 * Math.sin(t * 1.1);
  }
}

export { SEA_LEVEL };
