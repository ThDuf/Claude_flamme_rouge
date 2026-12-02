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
const SHORE_ROCK = "#857b6c", CLIFF_ROCK = "#6c6862";
// montée du terrain par case depuis l'eau : plage, côte ordinaire, falaise
const BEACH_SLOPE = 0.14, SHORE_SLOPE = 0.5, CLIFF_SLOPE = 2.6;
const CLIFF_TOP = 1.3; // le haut d'une falaise, au moins (la mer est à SEA_LEVEL)
const WALLS = ["#f4f0e6", "#ece3d0", "#f8f5ef", "#e9dcc3"]; // maisons blanches ou crème…
const ROOFS = ["#c0603a", "#b5532f", "#cf7448", "#a94b2b"]; // … aux toits de tuiles
const STONE = "#cbbd9f", STONE_DARK = "#a99a7c";
const BEAM = "#fff1b8", BEAM_RED = "#ff1a0a"; // le faisceau du phare, et sa couleur derrière le panneau rouge
const BEAM_LENGTH = 16, BEAM_SPREAD = 0.1, BEAM_SPEED = 0.7; // longueur, ouverture (par case), vitesse (radians/s)

const smooth = (a, b, v) => { const f = Math.min(Math.max((v - a) / (b - a), 0), 1); return f * f * (3 - 2 * f); };
const lerp = (a, b, f) => a + (b - a) * f;
const rnd = (seed) => { const x = Math.sin(seed * 91.7 + 47.3) * 43758.5453; return x - Math.floor(x); };

// ------------------------------------------------------------------ les lieux

const PLACES = {
  "Ile d'Aix": {
    // la côte de l'île (le parcours est dessus), adoucie ensuite ; la mer tout autour. Comme la vraie : la côte
    // ouest presque droite, au nord des falaises coupées de deux criques, puis, après la montée, la pointe boisée
    // qui file vers l'est
    coast: [[-4.2, 28], [-5.4, 34], [-4.6, 38.2], [-2.4, 40.9], [0.9, 40.8], [2.2, 38.8], [4.6, 38.2], [6.6, 39.2],
            [8.6, 41.2], [11, 42.9], [14.5, 43.8], [18.5, 44.3], [22.6, 44.5], [24.2, 43.6], [26.6, 43.4],
            [28.4, 44.5], [32, 44.9], [35, 44.4],
            [39.5, 42.3], [44, 38], [48.5, 33.5], [51, 29.8], [49.5, 26.8], [44, 25], [37, 23.2], [31, 21.7],
            [27.5, 21.4], [23.8, 24.4], [12.2, 13.6], [14.5, 11], [16, 4], [14, -3], [6, -4.5], [-2, -4.5],
            [-5.5, -2.6], [-8.4, -0.6], [-9.2, 2.2], [-6.5, 5], [-5.8, 7.5], [-4.2, 10]],
    // les plages : la grande plage de l'ouest (le long de l'arrivée), deux criques au nord, la baie de la grande
    // diagonale, et le sud de la pointe est (loin de la route, qui est là en haut de la montée)
    beaches: [{ from: [-3.5, 11.5], to: [-3.5, 29], r: 3 }, { from: [-3.5, 29], to: [-4.4, 34.5], r: 2.5 },
              { from: [2.6, 38.9], to: [5.4, 38.9], r: 1.5 }, { from: [24.6, 43.4], to: [26.8, 43.4], r: 1.3 },
              { from: [11.5, 13.5], to: [24, 24.5], r: 3 }, { from: [36, 23.4], to: [47.5, 26.4], r: 2 }],
    // des petites falaises de roche qui tombent dans la mer, tout le long de la côte nord (sauf les criques)
    cliffs: [{ from: [-5.1, 35.6], to: [-3.6, 39.4], r: 1.2 }, { from: [-3.6, 39.4], to: [1.2, 40.2], r: 1.2 },
             { from: [7, 39.8], to: [10.6, 42.2], r: 1.3 }, { from: [10.6, 42.2], to: [17, 43.5], r: 1.3 },
             { from: [17, 43.5], to: [23.4, 43.9], r: 1.2 }, { from: [28, 44.1], to: [36.2, 43.8], r: 1.3 }],
    // pas de colline au nord-est : le sol y reste à la hauteur du plateau (`top`), en fondu de `flat` à `r`
    plateaus: [{ at: [35, 38], flat: 7, r: 10, top: 2.85 }],
    // une forêt autour de la boucle du haut, et le bois de la pointe est
    forests: [{ at: [28.6, 33.1], r: 7.5 }, { at: [42.5, 31], r: 6 }],
    // un petit village le long de la route, après le départ (et son clocher)
    villages: [{ rects: [[8.9, 1.2, 13.6, 11], [1.6, 2.4, 5.6, 10.6]], church: [11.4, 6.6] }],
    // deux phares proches, blancs en bas et rouges en haut, sur la pointe : l'un a sa lanterne, l'autre un réflecteur rouge
    lighthouses: [{ at: [-5.4, 4.4], light: true }, { at: [-6.8, 2.8], light: false }],
    // des tentes de camping au pied des phares, juste avant le départ
    tents: [{ at: [-3.9, 2.4], color: "#f97316", turn: 0.4 }, { at: [-4.4, 0.6], color: "#16a34a", turn: -0.3 },
            { at: [-2.7, 0.2], color: "#2563eb", turn: 1.2 }, { at: [-4.2, -1.3], color: "#eab308", turn: 0.9 },
            { at: [-2.6, -1.7], color: "#dc2626", turn: -0.6 }],
    // un petit port au sud-est du départ : une jetée en L qui abrite quelques bateaux
    ports: [{ quay: [[10.8, -0.6], [10.8, -7.2], [13.8, -7.2]], light: "#16a34a",
              boats: [{ at: [12.1, -4.6], turn: 0.15, hull: "#1d4ed8", sail: true }, { at: [12.9, -6.0], turn: -0.2, hull: "#f8fafc" },
                      { at: [9.5, -5.4], turn: 0.05, hull: "#b91c1c" }] }],
    // un coucher de soleil sur la mer, à l'ouest : ciel violet → rose → orange, lumière dorée rasante, ombres longues
    ambiance: {
      sky: [[0, "#2a1d4f"], [0.35, "#7a3b74"], [0.6, "#d4646a"], [0.8, "#f39a5a"], [1, "#ffd08a"]],
      fog: "#e49166", sun: "#ffa95e", sunIntensity: 3.4, sunDir: [-1.5, 0.55, -0.25], sunDisc: "#ffb347",
      hemiSky: "#ffd0b0", hemiGround: "#4a3a5a", hemi: 1.6, sea: "#3f6fb0", seaShine: "#ffc07a", seaGlow: "#2a3f78",
    },
    // les spectateurs sont invités à un mariage, et les mariés attendent à l'arrivée
    crowd: "mariage",
    newlyweds: true,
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

// le point du segment [a, b] le plus proche de (x, y)
function segmentPoint(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.min(Math.max(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
  return [a[0] + t * dx, a[1] + t * dy];
}

function segmentDistance(x, y, a, b) {
  const [px, py] = segmentPoint(x, y, a, b);
  return Math.hypot(x - px, y - py);
}

class Place {
  constructor(def) {
    this.def = def;
    this.coast = def.coast ? soften(def.coast) : null;
  }

  // distance à la côte, positive sur terre, négative en mer (Infinity sans côte)
  land(x, y) {
    return this.shore(x, y).d;
  }

  // la distance à la côte (comme `land`) et le point de la côte le plus proche
  shore(x, y) {
    if (!this.coast) return { d: Infinity, at: null };
    let d = Infinity, at = null, inside = false;
    const p = this.coast;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[j], b = p[i], q = segmentPoint(x, y, a, b), e = Math.hypot(x - q[0], y - q[1]);
      if (e < d) { d = e; at = q; }
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return { d: inside ? d : -d, at };
  }

  // de 0 à 1 : sur une plage (`beaches`), au pied d'une falaise (`cliffs`)
  near(list, x, y) {
    let w = 0;
    for (const b of list || []) {
      w = Math.max(w, 1 - smooth(b.r - 1, b.r + 1, segmentDistance(x, y, b.from, b.to)));
    }
    return w;
  }

  beach(x, y) { return this.near(this.def.beaches, x, y); }

  // la falaise se lit au point de côte le plus proche (`at`, de `shore`) : derrière elle, tout le terrain garde sa
  // pente raide (sinon il serait plafonné plus bas un peu plus loin du bord : un creux, et un mur sous la route)
  cliff(x, y, at) {
    if (!this.def.cliffs || !at) return 0;
    return this.near(this.def.cliffs, at[0], at[1]) * (1 - this.beach(x, y));
  }

  // la montée du terrain par case depuis l'eau : douce sur une plage, raide sur une falaise
  slope(x, y, at) {
    const b = this.beach(x, y);
    return lerp(lerp(SHORE_SLOPE, CLIFF_SLOPE, this.cliff(x, y, at)), BEACH_SLOPE, b);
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
        for (const p of this.def.plateaus || []) { // un plateau : pas de colline au-dessus de son sommet
          const w = 1 - smooth(p.flat, p.r, Math.hypot(x - p.at[0], y - p.at[1]));
          if (w > 0) h = lerp(h, Math.min(h, p.top), w);
        }
        if (this.coast) { // la côte : jamais au-dessus d'une pente qui sort de l'eau, et au large, le fond
          const { d, at } = this.shore(x, y), cw = this.cliff(x, y, at);
          if (cw > 0 && d > 0) { // derrière une falaise, le sol reste en hauteur jusqu'au rebord
            h = Math.max(h, lerp(h, CLIFF_TOP, cw * smooth(0.3, 1.5, d) * (1 - smooth(3, 5, d))));
          }
          h = Math.max(Math.min(h, SEA_LEVEL + 0.03 + this.slope(x, y, at) * d), SEA_FLOOR);
        }
        T.h[k] = h;
      }
    }
  }

  // la couleur du sol au point (x, z) de Three.js : sable des plages, rochers de la côte, fond de la mer
  tint(x, z, c) {
    if (!this.coast) return;
    const y = -z, { d, at } = this.shore(x, y), b = this.beach(x, y);
    if (b > 0) {
      c.lerp(this.sand || (this.sand = new THREE.Color(SAND)), b * (1 - smooth(2.4, 3.3, d)));
      c.lerp(this.wet || (this.wet = new THREE.Color(WET_SAND)), b * (1 - smooth(0, 0.7, Math.abs(d + 0.1))));
    }
    c.lerp(this.rock || (this.rock = new THREE.Color(SHORE_ROCK)), (1 - b) * (1 - smooth(0.4, 1.3, d)));
    const cl = this.cliff(x, y, at); // la paroi de la falaise, jusqu'à son rebord
    if (cl > 0) c.lerp(this.cliffRock || (this.cliffRock = new THREE.Color(CLIFF_ROCK)), cl * (1 - smooth(1.2, 2, d)));
    c.lerp(this.bed || (this.bed = new THREE.Color(SEABED)), smooth(0, -1.5, d));
  }

  // un arbre du décor commun peut-il pousser en (x, z) ? (les forêts ont leurs propres arbres)
  allowsTree(x, z) {
    const y = -z;
    if (this.land(x, y) < 1.6 || this.beach(x, y) > 0.2 || this.inVillage(x, y, 0.6) || this.inForest(x, y)) return false;
    if ((this.def.forts || []).some((f) => Math.hypot(x - f.at[0], y - f.at[1]) < f.flat + 0.8)) return false;
    if ((this.def.tents || []).some((t) => Math.hypot(x - t.at[0], y - t.at[1]) < 1.1)) return false;
    if ((this.def.ports || []).some((p) => Math.hypot(x - p.quay[0][0], y - p.quay[0][1]) < 1.5)) return false;
    return !(this.def.lighthouses || []).some((l) => Math.hypot(x - l.at[0], y - l.at[1]) < 1.3);
  }

  // un spectateur peut-il se tenir en (x, z) ? (pas dans l'eau, ni sur les mariés)
  dry(x, z) {
    if ((this.couple || []).some((p) => Math.hypot(x - p.position.x, z - p.position.z) < 0.6)) return false;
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
    if (this.coast && this.def.cliffs) group.add(this.boulders());
    for (const v of this.def.villages || []) group.add(this.village(v, T));
    this.lights = [];
    const houses = this.def.lighthouses || [];
    houses.forEach(({ at: [x, y], light }, n) => {
      // le panneau rouge d'un phare sans lumière fait face à l'autre phare
      const other = houses.find((h) => h.light) || houses[(n + 1) % houses.length];
      const house = this.lighthouse(n, light, Math.atan2(other.at[0] - x, y - other.at[1]));
      house.position.set(x, Math.max(T.at(x, -y), SEA_LEVEL) - 0.05, -y);
      group.add(house);
      house.userData.light = light;
      if (light) this.lights.push(house.userData.lamp);
    });
    // le faisceau du phare allumé, qui tourne ; derrière le panneau de verre de l'autre phare, il devient rouge
    const lit = group.children.find((h) => h.userData.light), screen = group.children.find((h) => h.userData.pane);
    if (lit) group.add(this.beams(lit, screen));
    for (const t of this.def.tents || []) {
      const tent = this.tent(t.color);
      tent.position.set(t.at[0], T.at(t.at[0], -t.at[1]) - 0.02, -t.at[1]);
      tent.rotation.y = t.turn;
      group.add(tent);
    }
    this.boats = [];
    for (const port of this.def.ports || []) group.add(this.port(port));
    if (this.def.newlyweds) group.add(this.newlyweds(road, T));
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
    const mood = this.def.ambiance; // au coucher du soleil, la mer est plus sombre et ses reflets dorés
    const m = new THREE.Mesh(g, new THREE.MeshPhongMaterial({
      color: mood ? mood.sea : SEA, specular: mood ? mood.seaShine : "#d8ecff", shininess: 90, transparent: true,
      emissive: mood ? mood.seaGlow : "#000000", opacity: mood ? 0.9 : 0.84, depthWrite: false }));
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

  // des rochers tombés des falaises, au pied de la paroi, à moitié dans l'eau
  boulders() {
    const p = this.coast, spots = [];
    p.forEach(([x, y], i) => {
      if (this.cliff(x, y, [x, y]) < 0.6) return;
      const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
      const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
      let nx = ty / l, ny = -tx / l; // la normale, vers le large
      if (this.land(x + nx * 0.3, y + ny * 0.3) > this.land(x, y)) { nx = -nx; ny = -ny; }
      for (let k = 0; k < 2; k++) {
        const seed = i * 7.1 + k * 3.7;
        if (rnd(seed) > 0.55) continue;
        const off = 0.15 + rnd(seed * 1.9) * 0.8, side = (rnd(seed * 2.3) - 0.5) * 0.8;
        spots.push([x + nx * off - ny * side, y + ny * off + nx * side, 0.22 + rnd(seed * 3.1) * 0.3, rnd(seed * 4.3) * 6]);
      }
    });
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: CLIFF_ROCK, flatShading: true }), spots.length);
    const m = new THREE.Object3D();
    spots.forEach(([x, y, s, turn], n) => {
      m.position.set(x, SEA_LEVEL + s * 0.15, -y);
      m.rotation.set(turn * 0.3, turn, turn * 0.2);
      m.scale.set(s, s * 0.75, s * 1.1);
      m.updateMatrix();
      mesh.setMatrixAt(n, m.matrix);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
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

  // un phare : la tour blanche en bas, rouge en haut, la galerie, puis la lanterne qui s'allume et s'éteint, ou un
  // panneau de verre rouge (`facing` : l'angle autour de la verticale vers lequel il regarde)
  lighthouse(n, light = true, facing = 0) {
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
    if (light) {
      group.userData.lamp = add(new THREE.CylinderGeometry(0.17, 0.17, 0.32, 12), "#fff3b0", 2.86,
                                { emissive: "#ffd34d", emissiveIntensity: 0.6 });
    } else { // pas de lumière : un simple panneau de verre rouge, face à l'autre phare
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.36, 6), "#2b2f36", 2.86); // le mât qui porte le chapeau
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.38, 0.02), new THREE.MeshPhongMaterial({
        color: "#ff2a1a", emissive: "#d0160c", specular: "#ffffff", shininess: 110,
        transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
      pane.position.y = 2.86;
      group.userData.pane = pane;
      pane.rotation.y = facing; // sa face (+z) vers l'autre phare
      pane.renderOrder = 3; // transparent : dessiné après la mer, sinon elle le recouvre
      group.add(pane);
    }
    add(new THREE.ConeGeometry(0.24, 0.3, 12), "#d0312d", 3.17); // le chapeau
    return group;
  }

  // un petit port : une jetée de pierre (bornes d'amarrage, un feu au bout) et des bateaux qui se balancent
  port(def) {
    const group = new THREE.Group(), stone = new THREE.MeshLambertMaterial({ color: STONE });
    const top = SEA_LEVEL + 0.26, bottom = SEA_FLOOR, width = 0.7;
    def.quay.forEach((a, i) => {
      const b = def.quay[i + 1];
      if (!b) return;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + width; // les tronçons se chevauchent aux coudes
      const h = top - bottom;
      const quay = new THREE.Mesh(new THREE.BoxGeometry(width, h, len), stone);
      quay.position.set((a[0] + b[0]) / 2, bottom + h / 2, -(a[1] + b[1]) / 2);
      quay.rotation.y = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
      quay.receiveShadow = true;
      quay.castShadow = true;
      group.add(quay);
      for (let k = 1; k < len / 0.9; k++) { // les bornes d'amarrage, d'un côté
        const f = (k * 0.9) / len, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.1, 8), new THREE.MeshLambertMaterial({ color: "#1f2937" }));
        const nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len; // à droite de la jetée
        bollard.position.set(x + nx * (width / 2 - 0.08), top + 0.05, -(y + ny * (width / 2 - 0.08)));
        group.add(bollard);
      }
    });
    const end = def.quay[def.quay.length - 1]; // le feu du port, au bout de la jetée
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.6, 12), new THREE.MeshLambertMaterial({ color: "#f5f5f5" }));
    post.position.set(end[0], top + 0.3, -end[1]);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 12),
                               new THREE.MeshLambertMaterial({ color: def.light, emissive: def.light, emissiveIntensity: 0.4 }));
    cap.position.set(end[0], top + 0.69, -end[1]);
    for (const m of [post, cap]) { m.castShadow = true; group.add(m); }
    for (const b of def.boats) {
      const boat = this.boat(b);
      boat.position.set(b.at[0], SEA_LEVEL, -b.at[1]);
      boat.rotation.y = b.turn;
      boat.userData.phase = this.boats.length * 1.7;
      group.add(boat);
      this.boats.push(boat);
    }
    return group;
  }

  // un bateau : la coque pointue, une cabine ou un mât avec sa voile
  boat(def) {
    const group = new THREE.Group();
    const outline = new THREE.Shape();
    outline.moveTo(-0.24, -0.6);
    outline.lineTo(0.24, -0.6);
    outline.lineTo(0.26, 0.2);
    outline.lineTo(0, 0.65);
    outline.lineTo(-0.26, 0.2);
    outline.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(outline, { depth: 0.22, bevelEnabled: false });
    hullGeo.rotateX(Math.PI / 2); // la forme à plat, la proue vers +z, l'épaisseur vers le bas
    hullGeo.translate(0, 0.14, 0);
    const hull = new THREE.Mesh(hullGeo, new THREE.MeshLambertMaterial({ color: def.hull }));
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.95), new THREE.MeshLambertMaterial({ color: "#a16207" }));
    deck.position.set(0, 0.145, -0.1);
    group.add(hull, deck);
    if (def.sail) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 1.1, 6), new THREE.MeshLambertMaterial({ color: "#e5e7eb" }));
      mast.position.set(0, 0.7, 0);
      const sail = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.2, 0.02), new THREE.Vector3(0, 1.2, 0.02), new THREE.Vector3(0, 0.22, 0.55)]),
        new THREE.MeshLambertMaterial({ color: "#fafaf9", side: THREE.DoubleSide }));
      sail.geometry.computeVertexNormals();
      group.add(mast, sail);
    } else {
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.32), new THREE.MeshLambertMaterial({ color: "#f5f5f4" }));
      cabin.position.set(0, 0.26, -0.18);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.36), new THREE.MeshLambertMaterial({ color: "#374151" }));
      roof.position.set(0, 0.385, -0.18);
      group.add(cabin, roof);
    }
    group.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    return group;
  }

  // deux faisceaux opposés qui partent de la lanterne ; chacun en deux morceaux : jusqu'au panneau rouge de l'autre
  // phare (`screen`), puis au-delà, la partie qui se teinte de rouge quand le faisceau passe à travers le panneau
  beams(lit, screen) {
    const group = new THREE.Group();
    group.position.set(lit.position.x, lit.position.y + 2.86, lit.position.z);
    const cut = screen ? Math.hypot(screen.position.x - lit.position.x, screen.position.z - lit.position.z) : BEAM_LENGTH / 3;
    // un morceau de faisceau de z0 à z1 (le long de +z), de plus en plus large et de plus en plus pâle
    const piece = (z0, z1) => {
      const r = (z) => 0.1 + z * BEAM_SPREAD, fade = (z) => Math.max(0, 1 - z / BEAM_LENGTH);
      const g = new THREE.CylinderGeometry(r(z1), r(z0), z1 - z0, 20, 1, true);
      g.rotateX(Math.PI / 2); // l'axe du cylindre le long de +z, le grand bout devant
      g.translate(0, 0, (z0 + z1) / 2);
      const pos = g.attributes.position, colors = [];
      for (let v = 0; v < pos.count; v++) { const f = fade(pos.getZ(v)); colors.push(f, f, f); }
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: BEAM, vertexColors: true, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 4;
      return m;
    };
    const beams = [0, Math.PI].map((turn) => {
      const holder = new THREE.Group(), near = piece(0.15, cut), far = piece(cut, BEAM_LENGTH);
      holder.rotation.y = turn;
      holder.add(near, far);
      group.add(holder);
      return { turn, far };
    });
    // le panneau, vu depuis la lanterne : sa direction et sa demi-largeur (en angle)
    const aim = screen ? Math.atan2(screen.position.x - lit.position.x, screen.position.z - lit.position.z) : null;
    const half = Math.atan2(0.25, cut);
    this.beam = { group, beams, aim, half, pane: screen && screen.userData.pane };
    return group;
  }

  // une tente de camping : un toit à deux pans posé au sol, l'entrée plus sombre
  tent(color) {
    const group = new THREE.Group(), r = 0.42, length = 0.95;
    const geo = new THREE.CylinderGeometry(r, r, length, 3);
    geo.rotateX(-Math.PI / 2); // couchée, une arête en haut
    geo.translate(0, r / 2, 0);
    const body = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    body.castShadow = true;
    body.receiveShadow = true;
    const door = new THREE.Mesh(new THREE.CircleGeometry(r * 0.55, 3), new THREE.MeshLambertMaterial({ color: "#1f2937" }));
    door.rotation.z = Math.PI / 2; // une pointe en haut
    door.position.set(0, r * 0.28, length / 2 + 0.005);
    group.add(body, door);
    return group;
  }

  // les mariés, au bord de la route juste après la ligne d'arrivée (du côté de la terre), face à la route
  newlyweds(road, T) {
    const group = new THREE.Group(), n = road.data.n, lanes = road.squares[Math.min(n, road.squares.length - 1)].lanes;
    const sides = [lanes + 0.4, -1.4]; // à gauche de la route, sinon à droite
    const side = sides.find((lane) => { const p = road.point(n + 0.3, lane); return this.land(p.x, -p.z) > 0.8; }) ?? sides[0];
    const center = road.point(n + 0.3, (lanes - 1) / 2);
    this.couple = [[n + 0.05, this.groom()], [n + 0.55, this.bride()]].map(([s, person]) => {
      const p = road.point(s, side);
      person.position.set(p.x, T.at(p.x, p.z), p.z);
      person.rotation.y = Math.atan2(center.x - p.x, center.z - p.z);
      person.scale.setScalar(1.15); // un peu plus grands que les invités : on les voit tout de suite
      group.add(person);
      return person;
    });
    return group;
  }

  // une silhouette faite de pièces simples (le repère de la personne : y vers le haut, z vers l'avant)
  figure(parts) {
    const g = new THREE.Group();
    for (const [geo, color, x, y, z, extra] of parts) {
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, ...(extra || {}) }));
      m.position.set(x, y, z);
      m.castShadow = !(extra && extra.transparent);
      g.add(m);
    }
    return g;
  }

  groom() {
    return this.figure([
      [new THREE.CapsuleGeometry(0.11, 0.32, 3, 10), "#111827", 0, 0.27, 0], // le costume noir
      [new THREE.BoxGeometry(0.08, 0.16, 0.02), "#ffffff", 0, 0.45, 0.1], // la chemise
      [new THREE.BoxGeometry(0.09, 0.035, 0.03), "#111827", 0, 0.52, 0.112], // le nœud papillon
      [new THREE.SphereGeometry(0.025, 8, 6), "#f43f5e", 0.06, 0.5, 0.1], // la boutonnière
      [new THREE.SphereGeometry(0.095, 12, 10), "#f1c27d", 0, 0.66, 0], // la tête
      [new THREE.SphereGeometry(0.097, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), "#3b2a1a", 0, 0.675, -0.005], // les cheveux
    ]);
  }

  bride() {
    return this.figure([
      [new THREE.ConeGeometry(0.24, 0.42, 20), "#fbfbf7", 0, 0.21, 0], // la robe, longue et large
      [new THREE.CapsuleGeometry(0.08, 0.14, 3, 10), "#fbfbf7", 0, 0.45, 0], // le bustier
      [new THREE.SphereGeometry(0.09, 12, 10), "#f1c27d", 0, 0.64, 0], // la tête
      [new THREE.SphereGeometry(0.093, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#7a4a24", 0, 0.655, -0.01], // le chignon
      [new THREE.ConeGeometry(0.15, 0.5, 16, 1, true), "#ffffff", 0, 0.5, -0.06,
        { transparent: true, opacity: 0.6, side: THREE.DoubleSide }], // le voile
      [new THREE.SphereGeometry(0.06, 10, 8), "#f9a8d4", 0, 0.38, 0.13], // le bouquet
    ]);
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

  // les faisceaux du phare tournent, l'écume va et vient, les bateaux se balancent
  update(t) {
    (this.lights || []).forEach((lamp) => { lamp.material.emissiveIntensity = 1.2; });
    if (this.beam) {
      const { group, beams, aim, half, pane } = this.beam, spin = t * BEAM_SPEED;
      group.rotation.y = spin;
      let hit = 0;
      for (const { turn, far } of beams) {
        // à quel point ce faisceau passe à travers le panneau (1 : en plein dedans, 0 : à côté)
        let k = 0;
        if (aim !== null) {
          const off = Math.abs(Math.atan2(Math.sin(spin + turn - aim), Math.cos(spin + turn - aim)));
          k = 1 - Math.min(Math.max((off - half * 0.5) / (half + BEAM_SPREAD), 0), 1);
          k = k * k * (3 - 2 * k);
        }
        far.material.color.set(BEAM).lerp(this.red || (this.red = new THREE.Color(BEAM_RED)), k);
        far.material.opacity = 0.32 + 0.12 * k; // le rouge, un peu plus dense
        hit = Math.max(hit, k);
      }
      if (pane) pane.material.emissiveIntensity = 1 + 1.6 * hit; // le verre s'illumine quand le faisceau le traverse
    }
    if (this.foamMat) this.foamMat.opacity = 0.4 + 0.25 * Math.sin(t * 1.1);
    (this.boats || []).forEach((boat) => { // la houle
      const p = boat.userData.phase;
      boat.position.y = SEA_LEVEL - 0.02 + 0.025 * Math.sin(t * 1.3 + p);
      boat.rotation.z = 0.05 * Math.sin(t * 1.1 + p);
      boat.rotation.x = 0.03 * Math.sin(t * 0.9 + p * 0.7);
    });
    (this.couple || []).forEach((person, n) => { person.rotation.z = 0.05 * Math.sin(t * 2.2 + n * 1.5); }); // ils se balancent
  }
}

export { SEA_LEVEL };
