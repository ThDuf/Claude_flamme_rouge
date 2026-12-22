// Les décors propres à certains parcours (vue 3D) : la mer autour d'une île, des plages, une forêt, un village,
// des phares, un fort… Chaque lieu est décrit dans le repère de la carte (x vers la droite, y vers le haut de la
// carte, une case = 1), comme les cases envoyées par flamme_rouge/scene.py ; en Three.js, z = −y.
//
// Le terrain (board3d.js, class Terrain) se calcule d'abord comme partout, puis le lieu le retouche :
//   - hors de la côte, il plonge sous la mer ; près d'une plage, il descend en pente douce jusqu'à l'eau ;
//   - une colline peut s'ajouter (un plateau en haut, pour un fort).
// Le décor commun (arbres, spectateurs) évite la mer, les plages, le village et les monuments.

import * as THREE from "three";
import { bunting, carrelet, church, dinghy, flowerArch, hollyhock, house, mergeParts, oysterRock, parasol, placed, rod, square, towel } from "./formes.js";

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
const SHUTTERS = ["#3f7f9f", "#5d8f6b", "#7fa7b8", "#8c3b3b", "#4a6fa5", "#90a4a0"]; // volets et portes
const HOLLYHOCKS = ["#f472b6", "#be185d", "#fbcfe8", "#ef4444", "#fff1f2", "#c084fc"]; // les roses trémières des façades
const PARASOLS = [["#e2574c", "#fff7ea"], ["#2f80c2", "#fff7ea"], ["#f2b134", "#fff7ea"], ["#2a9d8f", "#fff7ea"], ["#e76f9b", "#fff7ea"]];
const FLAGS = ["#ffffff", "#fbcfe8", "#fde68a", "#bfdbfe", "#f9a8d4"]; // les fanions du mariage
const LANE = "#b9a67e"; // la terre claire des ruelles
const STONE = "#cbbd9f", STONE_DARK = "#a99a7c";
const BEAM = "#fff1b8", BEAM_RED = "#ff1a0a"; // le faisceau du phare, et sa couleur derrière le panneau rouge
const BEAM_OPACITY = 0.2; // léger : il passe au-dessus de l'arrivée et du village
const BEAM_LENGTH = 18, BEAM_SPREAD = 0.045, BEAM_SPEED = 0.7; // longueur, ouverture (par case), vitesse (radians/s)

const smooth = (a, b, v) => { const f = Math.min(Math.max((v - a) / (b - a), 0), 1); return f * f * (3 - 2 * f); };
// la texture des vagues : la pente d'une somme de petites houles, qui se répète sans raccord ; la même pour toujours
let ripples = null;
function rippleTexture() {
  if (ripples) return ripples;
  const size = 256, c = document.createElement("canvas"), ctx = c.getContext("2d");
  c.width = c.height = size;
  const img = ctx.createImageData(size, size);
  // des houles de toutes tailles et de directions voisines : la répétition ne se voit pas, même de loin
  const waves = Array.from({ length: 22 }, (_, n) => {
    const k = 3 + 26 * rnd(n * 3.7 + 1) ** 1.5, a = 1.15 + (rnd(n * 5.3 + 2) - 0.5) * 1.9;
    return [Math.round(k * Math.cos(a)), Math.round(k * Math.sin(a)) || 1, 0.75 / (1 + k * 0.06)];
  });
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let dx = 0, dy = 0;
      waves.forEach(([kx, ky, a], n) => {
        const w = Math.cos(2 * Math.PI * ((kx * i + ky * j) / size) + n * 1.7) * a / Math.hypot(kx, ky);
        dx += w * kx;
        dy += w * ky;
      });
      const l = Math.hypot(dx, dy, 2.2);
      img.data.set([128 - (dx / l) * 127, 128 - (dy / l) * 127, 128 + (2.2 / l) * 127, 255], (j * size + i) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  ripples = new THREE.CanvasTexture(c);
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  ripples.anisotropy = 8;
  return ripples;
}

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
    // diagonale, et la petite plage du camping, au pied des phares
    beaches: [{ from: [-3.5, 11.5], to: [-3.5, 29], r: 3 }, { from: [-3.5, 29], to: [-4.4, 34.5], r: 2.5 },
              { from: [2.6, 38.9], to: [5.4, 38.9], r: 1.5 }, { from: [24.6, 43.4], to: [26.8, 43.4], r: 1.3 },
              { from: [11.5, 13.5], to: [24, 24.5], r: 3 }, { from: [-6.4, -2.2], to: [-9, 1.8], r: 2.8 }],
    // des petites falaises de roche qui tombent dans la mer, tout le long de la côte nord (sauf les criques)
    cliffs: [{ from: [-5.1, 35.6], to: [-3.6, 39.4], r: 1.2 }, { from: [-3.6, 39.4], to: [1.2, 40.2], r: 1.2 },
             { from: [7, 39.8], to: [10.6, 42.2], r: 1.3 }, { from: [10.6, 42.2], to: [17, 43.5], r: 1.3 },
             { from: [17, 43.5], to: [23.4, 43.9], r: 1.2 }, { from: [28, 44.1], to: [36.2, 43.8], r: 1.3 }],
    // pas de colline au nord-est : le sol y reste à la hauteur du plateau (`top`), en fondu de `flat` à `r`
    plateaus: [{ at: [35, 38], flat: 7, r: 10, top: 2.85 }],
    // une forêt autour de la boucle du haut, et le bois de la pointe est
    forests: [{ at: [28.6, 33.1], r: 7.5 }, { at: [42.5, 31], r: 6 }],
    // un petit village le long de la route, après le départ (et son clocher)
    // sa place, devant l'église, donne sur la route
    villages: [{ rects: [[8.9, 1.2, 13.6, 11], [1.6, 2.4, 5.6, 10.6]], church: [11.6, 6.6], square: [9.9, 6.6] }],
    // des carrelets (cabanes de pêcheurs sur pilotis) : le point de la côte d'où part la passerelle
    carrelets: [{ at: [16, 4.6], wall: "#d9cdb2" }, { at: [33, 22.2], wall: "#d99a7c" }, { at: [39, 23.6], wall: "#8fb3c4" },
                { at: [45, 25.2], wall: "#a9c29b" }],
    // les affaires de plage : parasols, serviettes et barques ; `gap` : l'écart entre deux parasols
    seaside: [{ from: [-3.6, 13], to: [-3.6, 28], parasols: 6, boats: 1, gap: 1.8 }, { from: [13.4, 15], to: [23, 23.6], parasols: 6, boats: 2, gap: 1 },
              { from: [-6.2, -2.2], to: [-8.8, 1.9], parasols: 12, boats: 1, gap: 0.78, towels: 2 }],
    // des rochers couverts d'huîtres, à moitié dans l'eau, aux deux bouts de la grande plage
    oysters: [{ from: [-4.9, 9.2], to: [-4.1, 11.8], rocks: 13 }, { from: [-5, 31.6], to: [-5.3, 34.8], rocks: 13 }],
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
    // des voiliers autour de l'île : chacun fait le tour d'une ellipse (`r` : ses demi-axes), à `speed` cases/s
    // (négatif : dans l'autre sens)
    sailboats: [{ at: [-18, 10], r: [4, 6], speed: 0.5, hull: "#f8fafc" }, { at: [-20, 31], r: [5, 8], speed: -0.6, hull: "#1d4ed8" },
                { at: [-17, 47], r: [6, 4], speed: 0.55, hull: "#b91c1c" }, { at: [4, 55], r: [7, 4], speed: -0.5, hull: "#f8fafc" },
                { at: [25, 56], r: [8, 4], speed: 0.65, hull: "#0f766e" }, { at: [48, 51], r: [6, 4], speed: 0.5, hull: "#f8fafc" },
                { at: [63, 33], r: [5, 7], speed: -0.6, hull: "#b45309" }, { at: [46, 13], r: [6, 4], speed: 0.55, hull: "#f8fafc" },
                { at: [29, 7], r: [6, 5], speed: -0.45, hull: "#be185d" }, { at: [8, -35], r: [7, 4], speed: 0.6, hull: "#f8fafc" },
                { at: [-14, -24], r: [6, 4], speed: -0.55, hull: "#1d4ed8" }, { at: [-32, -14], r: [5, 5], speed: 0.6, hull: "#f8fafc" },
                { at: [-36, 14], r: [5, 6], speed: -0.5, hull: "#b91c1c" }],
    // le bac : il vient du large jusqu'au bout de la jetée (le point `dock` de sa route), attend, repart et disparaît
    ferry: { route: [[100, -52], [70, -36], [42, -20], [26, -11], [18, -8.8], [12.6, -8.75], [7, -8.9], [0, -11.5], [-3, -17],
                     [4, -22.5], [24, -26], [60, -38], [100, -60]], dock: 5, arrive: 34, wait: 12, leave: 40, away: 24 },
    // le fort Boyard, en pleine mer, au large des phares
    seaForts: [{ at: [-47, -2.5], turn: 0.25 - Math.PI / 2 }],
    // un coucher de soleil sur la mer, à l'ouest : ciel violet → rose → orange, lumière dorée rasante, ombres longues
    ambiance: {
      fog: "#eda27c", sun: "#ffb066", sunIntensity: 3.3, sunDir: [-1.5, 0.55, -0.25],
      // le ciel (skyDome dans board3d.js) : le soleil juste au-dessus de la mer, plus bas que la lumière qui éclaire l'île
      dome: { sun: [-1.5, 0.2, -0.25], warm: "#ffb35c", cool: "#e79a8c", warmMid: "#ee7f68", coolMid: "#a9709b", top: "#3b3a7a", cloud: "#ffc9a0" },
      hemiSky: "#ffd9c2", hemiGround: "#5a4a62", hemi: 1.9, sea: "#3f6fb0", seaShine: "#ffc07a", seaGlow: "#2a3f78",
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
    // appelée des dizaines de milliers de fois (chaque point du terrain) : ni tableau ni racine carrée dans la boucle
    const p = this.coast;
    let best = Infinity, ax = 0, ay = 0, inside = false, [x0, y0] = p[p.length - 1];
    for (let i = 0; i < p.length; i++) {
      const x1 = p[i][0], y1 = p[i][1], dx = x1 - x0, dy = y1 - y0;
      let f = ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1);
      f = f < 0 ? 0 : f > 1 ? 1 : f;
      const qx = x0 + f * dx, qy = y0 + f * dy, e = (x - qx) * (x - qx) + (y - qy) * (y - qy);
      if (e < best) { best = e; ax = qx; ay = qy; }
      if ((y0 > y) !== (y1 > y) && x < (dx * (y - y0)) / dy + x0) inside = !inside;
      x0 = x1; y0 = y1;
    }
    const d = Math.sqrt(best);
    return { d: inside ? d : -d, at: [ax, ay] };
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
    if (this.inVillage(x, y, 0.2)) c.lerp(this.lane || (this.lane = new THREE.Color(LANE)), 0.45); // les ruelles
    const cl = this.cliff(x, y, at); // la paroi de la falaise, jusqu'à son rebord
    if (cl > 0) c.lerp(this.cliffRock || (this.cliffRock = new THREE.Color(CLIFF_ROCK)), cl * (1 - smooth(1.2, 2, d)));
    c.lerp(this.bed || (this.bed = new THREE.Color(SEABED)), smooth(0, -1.5, d));
  }

  // un arbre du décor commun peut-il pousser en (x, z) ? (les forêts ont leurs propres arbres)
  allowsTree(x, z) {
    const y = -z;
    if (this.land(x, y) < 1.6 || this.beach(x, y) > 0.2 || this.inVillage(x, y, 0.6) || this.inForest(x, y)) return false;
    if (this.nearWedding(x, z, 2.2)) return false;
    if ((this.def.forts || []).some((f) => Math.hypot(x - f.at[0], y - f.at[1]) < f.flat + 0.8)) return false;
    if ((this.def.tents || []).some((t) => Math.hypot(x - t.at[0], y - t.at[1]) < 1.1)) return false;
    if ((this.def.ports || []).some((p) => Math.hypot(x - p.quay[0][0], y - p.quay[0][1]) < 1.5)) return false;
    return !(this.def.lighthouses || []).some((l) => Math.hypot(x - l.at[0], y - l.at[1]) < 1.3);
  }

  // un spectateur peut-il se tenir en (x, z) ? (pas dans l'eau, ni sur les mariés)
  dry(x, z) {
    if (this.nearWedding(x, z, 1.15)) return false;
    return this.land(x, -z) > 0.4;
  }

  // à moins de `d` cases des mariés ?
  nearWedding(x, z, d) { return !!this.wedding && Math.hypot(x - this.wedding.x, z - this.wedding.z) < d; }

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
    if (this.def.newlyweds) this.wedding = this.weddingSpot(road); // avant le village, qui leur laisse la place
    if (this.coast) group.add(this.sea(T, step), this.foam());
    if (this.def.seaside || this.def.carrelets || this.def.oysters) group.add(this.seaside(T));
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
    this.sailing = (this.def.sailboats || []).map((def, n) => {
      const boat = this.sailboat(def);
      boat.rotation.order = "YXZ"; // le cap d'abord, puis le tangage et la gîte dans le repère du bateau
      group.add(boat);
      return { boat, def, phase: n * 1.9 };
    });
    if (this.def.ferry) group.add(this.ferryTrip(this.def.ferry));
    for (const f of this.def.seaForts || []) {
      const fort = this.seaFort();
      fort.position.set(f.at[0], SEA_LEVEL, -f.at[1]);
      fort.rotation.y = f.turn;
      group.add(fort);
    }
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
    for (let i = 0, uv = g.attributes.uv; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 23, (uv.getY(i) * d) / 23); // la texture couvre 23 cases
    const m = new THREE.Mesh(g, new THREE.MeshPhongMaterial({
      color: mood ? mood.sea : SEA, specular: mood ? mood.seaShine : "#d8ecff", shininess: 90, transparent: true,
      normalMap: rippleTexture(), normalScale: new THREE.Vector2(0.3, 0.3), emissive: mood ? mood.seaGlow : "#000000", opacity: mood ? 0.9 : 0.84, depthWrite: false }));
    m.receiveShadow = true;
    m.renderOrder = 1; // après le fond, pour la transparence
    // le fond du large, au-delà du terrain (sinon on verrait le ciel à travers l'eau)
    const bed = new THREE.Mesh(g.clone().translate(0, SEA_FLOOR - SEA_LEVEL - 0.05, 0),
                               new THREE.MeshLambertMaterial({ color: SEABED_DEEP }));
    const group = new THREE.Group();
    group.add(bed, m);
    return group;
  }

  // l'écume le long du rivage : un liseré irrégulier qui va et vient, et une vague qui arrive du large et s'éteint
  // sur le bord. Six points par point de côte (trois par ruban), déplacés à chaque image ; l'opacité est dans la couleur
  foam() {
    const p = this.coast, n = p.length, index = [], out = [];
    let along = 0;
    for (let i = 0; i < n; i++) {
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
      const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
      let nx = ty / l, ny = -tx / l; // la normale ; vers le large si on en sort
      if (this.land(p[i][0] + nx * 0.3, p[i][1] + ny * 0.3) > this.land(p[i][0], p[i][1])) { nx = -nx; ny = -ny; }
      along += l / 2;
      out.push([p[i][0], p[i][1], nx, ny, along]);
      const j = (i + 1) % n;
      for (const k of [0, 1, 3, 4]) index.push(i * 6 + k, i * 6 + k + 1, j * 6 + k + 1, i * 6 + k, j * 6 + k + 1, j * 6 + k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 18), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 24).fill(1), 4));
    g.setIndex(index);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: FOAM, vertexColors: true, transparent: true,
                                                              side: THREE.DoubleSide, depthWrite: false }));
    m.frustumCulled = false;
    m.renderOrder = 2;
    this.surf = { geometry: g, out };
    this.washAshore(0);
    return m;
  }

  washAshore(t) {
    const { geometry, out } = this.surf, { position, color } = geometry.attributes;
    const life = (t * 0.13) % 1, swell = Math.sin(Math.PI * life); // la vague : née au large, éteinte au bord
    out.forEach(([x, y, nx, ny, s], i) => {
      const put = (k, f, alpha) => {
        position.setXYZ(i * 6 + k, x + nx * f, SEA_LEVEL + 0.014, -(y + ny * f));
        color.setW(i * 6 + k, alpha);
      };
      const rough = 0.5 + 0.28 * Math.sin(s * 1.7) + 0.22 * Math.sin(s * 3.9 + 1.3);
      const w = 0.1 + 0.2 * rough + 0.07 * Math.sin(t * 1.1 + s * 0.6);
      put(0, -0.07, 0.75);
      put(1, w, 0.5);
      put(2, w + 0.2, 0);
      const c = 1.25 - life * 0.95 + 0.12 * Math.sin(s * 0.9 + 2) + 0.06 * Math.sin(s * 2.7);
      put(3, c - 0.13, 0);
      put(4, c, swell * (0.12 + 0.5 * rough));
      put(5, c + 0.05, 0);
    });
    position.needsUpdate = color.needsUpdate = true;
  }

  // sur les plages : parasols, serviettes et barques, au sec et loin de la route ; au bord : les rochers à huîtres et
  // les carrelets
  seaside(T) {
    const parts = [];
    (this.def.seaside || []).forEach(({ from, to, parasols, boats, gap, towels = 1 }, n) => {
      const spots = [];
      for (let k = 0; k < 1500 && spots.length < parasols + boats; k++) {
        const f = rnd(k * 1.7 + n * 31), px = lerp(from[0], to[0], f) + (rnd(k * 2.9 + n) - 0.5) * 4, py = lerp(from[1], to[1], f) + (rnd(k * 3.7 + n) - 0.5) * 4;
        const d = this.land(px, py), boat = spots.length >= parasols;
        if (d < (boat ? 0.45 : 0.8) || d > (boat ? 0.9 : 2.3) || this.beach(px, py) < 0.85 || T.nearAt(px, -py) < 0.9) continue;
        if (spots.some((s) => Math.hypot(s[0] - px, s[1] - py) < gap)) continue;
        if ((this.def.lighthouses || []).some((l) => Math.hypot(l.at[0] - px, l.at[1] - py) < 1.1) || (this.def.tents || []).some((q) => Math.hypot(q.at[0] - px, q.at[1] - py) < 0.9)) continue;
        spots.push([px, py]);
        const y = T.at(px, -py), turn = rnd(k * 5.1) * Math.PI * 2, pick = (list, q) => list[Math.floor(rnd(k * q) * list.length)];
        if (boat) { parts.push(...placed(dinghy(pick(["#2563a8", "#b91c1c", "#0f766e", "#e8e2d2"], 6.1)), px, y - 0.02, -py, turn, 1, 0.05)); continue; }
        parts.push(...placed(parasol(...pick(PARASOLS, 4.3)), px, y, -py, turn, 1, 0.16));
        for (let q = 0; q < towels + Math.round(rnd(k * 7.3)); q++) { // les serviettes, au pied
          const a = turn + 1.2 + q * 2.1, tx = px + Math.cos(a) * 0.36, tz = -py + Math.sin(a) * 0.36;
          parts.push(...placed(towel(...pick(PARASOLS, 8.9 + q)), tx, T.at(tx, tz) + 0.01, tz, turn));
        }
      }
    });
    (this.def.oysters || []).forEach(({ from, to, rocks }, n) => {
      for (let k = 0; k < rocks; k++) { // le long du bord, de part et d'autre de l'eau
        const seed = n * 57 + k * 3.3, f = (k + rnd(seed)) / rocks, { at } = this.shore(lerp(from[0], to[0], f), lerp(from[1], to[1], f));
        const px = at[0] + (rnd(seed * 1.9) - 0.6) * 1.3, py = at[1] + (rnd(seed * 2.7) - 0.5) * 0.5, size = 0.2 + rnd(seed * 3.9) * 0.24;
        parts.push(...placed(oysterRock(size, seed, rnd), px, Math.max(T.at(px, -py), SEA_LEVEL - 0.1) + size * 0.2, -py, rnd(seed * 4.9) * 6));
      }
    });
    for (const c of this.def.carrelets || []) {
      const { at } = this.shore(...c.at), e = 0.4; // le bord, et la direction du large : là où la terre s'éloigne le plus vite
      let nx = this.land(at[0] - e, at[1]) - this.land(at[0] + e, at[1]), ny = this.land(at[0], at[1] - e) - this.land(at[0], at[1] + e);
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      parts.push(...placed(carrelet(c.wall, 2.1), at[0] + nx * 1.7, SEA_LEVEL, -(at[1] + ny * 1.7), Math.atan2(nx, -ny)));
    }
    return this.painted(parts);
  }

  // des pièces fusionnées en un seul objet
  painted(parts, material = new THREE.MeshLambertMaterial({ vertexColors: true })) {
    const m = new THREE.Mesh(mergeParts(parts), material);
    m.castShadow = m.receiveShadow = !material.isMeshBasicMaterial;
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

  // des maisons blanches aux toits de tuiles et aux volets de couleur, en rangées le long de la route et des ruelles,
  // des roses trémières au pied des façades, une église sur sa place. Tout est fusionné : le village se dessine en deux
  // fois (ce qui est éclairé par le soleil, et les fenêtres allumées)
  village(v, T) {
    const solid = [], lit = [];
    const free = (x, y, margin) => {
      if (this.nearWedding(x, -y, 1.5 + margin)) return false;
      if (v.church && Math.abs(x - v.church[0]) < 1.1 + margin && Math.abs(y - v.church[1]) < 0.75 + margin) return false;
      return !(v.square && Math.hypot(x - v.square[0], y - v.square[1]) < 1.15 + margin);
    };
    let k = 0;
    for (const [x0, y0, x1, y1] of v.rects) {
      const columns = Math.floor((x1 - x0) / 1.4), gap = (x1 - x0) / columns;
      for (let col = 0; col < columns; col++) {
        const side = col === 0 ? -1 : col === columns - 1 ? 1 : col % 2 ? 1 : -1; // les rangées du bord regardent les routes
        for (let y = y0 + 0.6; y < y1 - 0.4; y += 1.3) {
          k++;
          if (rnd(k * 3.3) > 0.9) continue; // un jardin de temps en temps
          const px = x0 + (col + 0.5) * gap + (rnd(k * 1.1) - 0.5) * 0.22, py = y + (rnd(k * 2.2) - 0.5) * 0.16, z = -py;
          const w = 0.82 + rnd(k * 4.4) * 0.34, d = 0.6 + rnd(k * 5.5) * 0.18, tall = rnd(k * 6.6) < 0.3;
          if (T.nearAt(px, z) < 0.4 + d / 2 || this.land(px, py) < 1 || !free(px, py, 0.4)) continue;
          const pick = (list, q) => list[Math.floor(rnd(k * q) * list.length)], turn = (side * Math.PI) / 2 + (rnd(k * 7.7) - 0.5) * 0.14;
          const one = house({ w, d, h: tall ? 0.86 : 0.5 + rnd(k * 9.1) * 0.08, wall: pick(WALLS, 8.8), roof: pick(ROOFS, 9.9), shutter: pick(SHUTTERS, 10.7),
                              chimney: rnd(k * 11.3) < 0.7 ? (rnd(k * 12.1) < 0.5 ? -1 : 1) : 0, lights: (q) => rnd(k * 13.7 + q * 3.1) < 0.45 });
          const y3 = Math.min(T.at(px - 0.3, z), T.at(px + 0.3, z)) - 0.01;
          solid.push(...placed(one.solid, px, y3, z, turn));
          lit.push(...placed(one.lit, px, y3, z, turn));
          for (let q = 0; q < 5; q++) { // les roses trémières, de part et d'autre de la porte
            if (rnd(k * 14.9 + q * 5.3) > 0.6) continue;
            const along = (q - 2 || 0.55) * 0.17, out = d / 2 + 0.06;
            const hx = px + Math.cos(turn) * along + Math.sin(turn) * out, hz = z - Math.sin(turn) * along + Math.cos(turn) * out;
            solid.push(...placed(hollyhock(0.3 + rnd(k * 15.1 + q) * 0.2, HOLLYHOCKS[Math.floor(rnd(k * 16.3 + q * 7.7) * HOLLYHOCKS.length)]), hx, T.at(hx, hz) - 0.01, hz, q));
          }
        }
      }
    }
    if (v.church) {
      const [cx, cy] = v.church, one = church(WALLS[0], ROOFS[1]), y = T.at(cx, -cy) - 0.02;
      const turn = v.square ? Math.atan2(v.square[0] - cx, cy - v.square[1]) : 0; // la façade vers la place
      solid.push(...placed(one.solid, cx, y, -cy, turn));
      lit.push(...placed(one.lit, cx, y, -cy, turn));
    }
    if (v.square) solid.push(...placed(square(), v.square[0], T.at(v.square[0], -v.square[1]), -v.square[1], Math.PI / 2));
    const group = new THREE.Group();
    if (solid.length) group.add(this.painted(solid));
    if (lit.length) group.add(this.painted(lit, new THREE.MeshBasicMaterial({ vertexColors: true })));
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

  // un voilier : la coque d'un bateau du port, avec une grand-voile et un foc, un peu plus grand pour se voir de loin
  sailboat(def) {
    const group = this.boat({ hull: def.hull, sail: true }); // la coque, le mât et le foc
    const main = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.22, -0.02), new THREE.Vector3(0, 1.22, -0.02), new THREE.Vector3(0.16, 0.26, -0.6)]),
      new THREE.MeshLambertMaterial({ color: "#fffdf5", side: THREE.DoubleSide }));
    main.geometry.computeVertexNormals();
    main.castShadow = true;
    group.add(main);
    group.scale.setScalar(1.35);
    return group;
  }

  // le bac : une longue coque, deux ponts vitrés, la passerelle, la cheminée, les radeaux, et son sillage
  ferry() {
    const group = new THREE.Group(), materials = [];
    const mat = (color, extra = {}) => {
      const m = new THREE.MeshLambertMaterial({ color, transparent: true, ...extra }); // transparent : il s'efface au large
      materials.push(m);
      return m;
    };
    const add = (geo, m, x, y, z) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 3; // après la mer, pour s'effacer sur elle
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const box = (w, h, l, m, x, y, z) => add(new THREE.BoxGeometry(w, h, l), m, x, y + h / 2, z);
    const hull = (w, h, m, y) => { // une coque de 5 cases, la proue vers +z
      const o = new THREE.Shape();
      o.moveTo(-w * 0.85, -2.5);
      o.lineTo(w * 0.85, -2.5);
      o.quadraticCurveTo(w, -2.4, w, -2);
      o.lineTo(w, 1.2);
      o.quadraticCurveTo(w * 0.9, 2.1, 0, 2.6);
      o.quadraticCurveTo(-w * 0.9, 2.1, -w, 1.2);
      o.lineTo(-w, -2);
      o.quadraticCurveTo(-w, -2.4, -w * 0.85, -2.5);
      const g = new THREE.ExtrudeGeometry(o, { depth: h, bevelEnabled: false });
      g.rotateX(Math.PI / 2); // l'épaisseur vers le bas
      add(g, m, 0, y + h, 0);
    };
    const navy = mat("#1e3a6e"), white = mat("#f8fafc"), glass = mat("#26384f"), deck = mat("#8a9aa8"), red = mat("#c0392b"),
      orange = mat("#f97316");
    hull(0.8, 0.1, red, -0.06); // la ligne de flottaison
    hull(0.84, 0.42, navy, 0.04);
    hull(0.86, 0.06, white, 0.46); // le liston
    hull(0.78, 0.03, deck, 0.51);
    box(1.36, 0.42, 3.0, white, 0, 0.52, -0.5); // le premier pont…
    box(1.38, 0.16, 2.7, glass, 0, 0.68, -0.5);
    box(1.44, 0.05, 3.2, white, 0, 0.94, -0.5);
    box(1.1, 0.36, 1.7, white, 0, 0.99, -0.2); // … le second…
    box(1.12, 0.15, 1.5, glass, 0, 1.12, -0.2);
    box(1.18, 0.05, 1.85, white, 0, 1.35, -0.2);
    box(0.8, 0.3, 0.5, white, 0, 1.4, 0.3); // … et la passerelle
    box(0.82, 0.14, 0.45, glass, 0, 1.5, 0.34);
    add(new THREE.CylinderGeometry(0.16, 0.19, 0.5, 14), red, 0, 1.64, -0.55); // la cheminée
    add(new THREE.CylinderGeometry(0.165, 0.165, 0.1, 14), navy, 0, 1.86, -0.55);
    add(new THREE.CylinderGeometry(0.015, 0.02, 0.7, 6), white, 0, 2.0, 0.2); // le mât
    for (const x of [-0.66, 0.66]) for (const z of [-1.4, -0.95]) { // les radeaux de sauvetage
      const raft = add(new THREE.CapsuleGeometry(0.08, 0.2, 3, 8), orange, x, 1.06, z);
      raft.rotation.x = Math.PI / 2;
    }
    box(0.7, 0.04, 0.6, deck, 0, 0.56, 1.95); // la rampe de la proue
    // le sillage : deux traînées d'écume en V, qui s'éteignent vers l'arrière
    const points = [], colors = [], bright = [1, 1, 1, 1], gone = [1, 1, 1, 0];
    for (const side of [-1, 1]) {
      const a = [side * 0.55, 0.02, -2.2], b = [side * 0.8, 0.02, -2.2], c = [side * 1.5, 0.02, -6.5], d = [side * 1.15, 0.02, -6.5];
      points.push(...a, ...b, ...c, ...a, ...c, ...d);
      colors.push(...bright, ...bright, ...gone, ...bright, ...gone, ...gone);
    }
    const trail = new THREE.BufferGeometry();
    trail.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    trail.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4)); // la 4e valeur : l'opacité
    const wake = new THREE.Mesh(trail, new THREE.MeshBasicMaterial({
      color: FOAM, transparent: true, vertexColors: true, side: THREE.DoubleSide, depthWrite: false }));
    wake.renderOrder = 2;
    group.add(wake);
    group.scale.setScalar(1.05);
    return { group, materials, wake };
  }

  // la route du bac : une courbe du large au quai puis du quai au large
  ferryTrip(def) {
    const ferry = this.ferry(), n = def.route.length - 1, cuts = n * 40;
    const curve = new THREE.CatmullRomCurve3(def.route.map(([x, y]) => new THREE.Vector3(x, SEA_LEVEL, -y)), false, "centripetal");
    curve.arcLengthDivisions = cuts;
    const lengths = curve.getLengths(cuts);
    ferry.group.rotation.order = "YXZ";
    // la part du chemin déjà faite à quai
    this.ferryRide = { ...ferry, def, curve, dock: lengths[def.dock * 40] / lengths[cuts] };
    return ferry.group;
  }

  // le bac à l'instant t : il arrive en ralentissant, attend à quai, repart, et n'est plus là un moment
  // (sans animation, t = 0 : il est à quai)
  moveFerry(t) {
    const { group, materials, wake, def, curve, dock } = this.ferryRide;
    const total = def.arrive + def.wait + def.leave + def.away;
    let s = t ? t % total : def.arrive, u = dock, move = 0, show = 1;
    if (s < def.arrive) {
      const f = s / def.arrive;
      u = dock * (1 - (1 - f) * (1 - f));
      move = 1 - f;
      show = smooth(0, 5, s);
    } else if ((s -= def.arrive + def.wait) > 0) {
      const f = Math.min(s / def.leave, 1);
      u = dock + (1 - dock) * f * f;
      move = f;
      show = 1 - smooth(def.leave - 8, def.leave, s);
    }
    group.visible = show > 0.01;
    if (!group.visible) return;
    const p = curve.getPointAt(u), d = curve.getTangentAt(u);
    group.position.set(p.x, SEA_LEVEL + 0.015 * Math.sin(t * 0.9), p.z);
    group.rotation.y = Math.atan2(d.x, d.z);
    group.rotation.z = 0.012 * Math.sin(t * 0.8);
    for (const m of materials) m.opacity = show;
    wake.material.opacity = 0.5 * show * Math.min(move * 2.5, 1);
  }

  // le fort Boyard : un ovale de pierre posé sur ses rochers, trois étages d'arcades autour d'une cour, une terrasse
  // et sa vigie
  seaFort() {
    const group = new THREE.Group(), A = 2.45, R = 2.05, H = 2.6; // demi-longueur des façades droites, rayon des bouts, hauteur
    const stone = new THREE.MeshLambertMaterial({ color: STONE }), dark = new THREE.MeshLambertMaterial({ color: STONE_DARK });
    const oval = (r, hole) => {
      const trace = (o) => {
        o.moveTo(-A, -o.r);
        o.lineTo(A, -o.r);
        o.absarc(A, 0, o.r, -Math.PI / 2, Math.PI / 2, false);
        o.lineTo(-A, o.r);
        o.absarc(-A, 0, o.r, Math.PI / 2, Math.PI * 1.5, false);
        return o;
      };
      const shape = trace(Object.assign(new THREE.Shape(), { r }));
      if (hole) shape.holes.push(trace(Object.assign(new THREE.Path(), { r: hole })));
      return shape;
    };
    const ring = (r, hole, y, h, m) => {
      const g = new THREE.ExtrudeGeometry(oval(r, hole), { depth: h, bevelEnabled: false, curveSegments: 24 });
      g.rotateX(-Math.PI / 2); // l'épaisseur vers le haut
      const mesh = new THREE.Mesh(g, m);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const bottom = SEA_FLOOR - SEA_LEVEL;
    ring(R + 0.6, 0, bottom, 0.2 - bottom, dark); // le socle
    ring(R, R - 0.8, 0.2, H, stone); // les murs, autour de la cour
    ring(R - 0.8, 0, 0.2, 0.15, dark); // la cour
    ring(R + 0.07, R - 0.1, 0.2, 0.14, dark); // les bandeaux entre les étages, et la corniche
    ring(R + 0.04, R - 0.1, 1.03, 0.07, dark);
    ring(R + 0.04, R - 0.1, 1.8, 0.07, dark);
    ring(R + 0.1, R - 0.12, H + 0.1, 0.12, dark);
    ring(R, R - 0.14, H + 0.2, 0.18, stone); // le parapet
    // le tour du mur : le point à la distance s, et sa normale
    const straight = 2 * A, round = Math.PI * R, perimeter = 2 * (straight + round);
    const along = (s) => {
      if (s < straight) return [-A + s, -R, 0, -1];
      s -= straight;
      if (s < round) { const a = -Math.PI / 2 + s / R; return [A + R * Math.cos(a), R * Math.sin(a), Math.cos(a), Math.sin(a)]; }
      s -= round;
      if (s < straight) return [A - s, R, 0, 1];
      s -= straight;
      const a = Math.PI / 2 + s / R;
      return [-A + R * Math.cos(a), R * Math.sin(a), Math.cos(a), Math.sin(a)];
    };
    const arch = new THREE.Shape();
    arch.moveTo(-0.12, 0);
    arch.lineTo(0.12, 0);
    arch.lineTo(0.12, 0.26);
    arch.absarc(0, 0.26, 0.12, 0, Math.PI, false);
    arch.lineTo(-0.12, 0);
    const bays = Math.round(perimeter / 0.5), floors = [0.5, 1.22, 2.0], m = new THREE.Object3D();
    const windows = new THREE.InstancedMesh(new THREE.ShapeGeometry(arch, 8), new THREE.MeshLambertMaterial({ color: "#3a3029" }),
                                            bays * floors.length);
    for (let k = 0; k < bays; k++) {
      const [x, y, nx, ny] = along(((k + 0.5) * perimeter) / bays);
      floors.forEach((h, i) => {
        m.position.set(x + nx * 0.02, h, -(y + ny * 0.02));
        m.rotation.y = Math.atan2(nx, -ny); // face au large
        m.updateMatrix();
        windows.setMatrixAt(k * floors.length + i, m.matrix);
      });
    }
    group.add(windows);
    // les rochers du pied, et l'écume autour
    const count = 64;
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0),
                                          new THREE.MeshLambertMaterial({ color: CLIFF_ROCK, flatShading: true }), count);
    for (let k = 0; k < count; k++) {
      const [x, y, nx, ny] = along(((k + rnd(k * 1.7) * 0.8) * perimeter) / count), off = 0.45 + rnd(k * 2.3) * 0.5;
      const size = 0.18 + rnd(k * 3.9) * 0.2;
      m.position.set(x + nx * off, 0.03 + (rnd(k * 5.3) - 0.5) * 0.1, -(y + ny * off));
      m.rotation.set(k, k * 2.1, k * 0.7);
      m.scale.set(size, size * 0.8, size);
      m.updateMatrix();
      rocks.setMatrixAt(k, m.matrix);
    }
    rocks.castShadow = true;
    group.add(rocks);
    const foam = new THREE.Mesh(new THREE.ShapeGeometry(oval(R + 1.25, R + 0.5), 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: FOAM, transparent: true, opacity: 0.45, depthWrite: false }));
    foam.position.y = 0.015;
    foam.renderOrder = 2;
    group.add(foam);
    const add = (geo, mat, x, y, z) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      group.add(mesh);
    };
    // la vigie, sur la terrasse, et son drapeau
    const top = 0.2 + H, vx = A + R - 0.45;
    add(new THREE.CylinderGeometry(0.2, 0.24, 0.8, 12), stone, vx, top + 0.4, 0);
    add(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12), dark, vx, top + 0.82, 0);
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 12), stone, vx, top + 0.95, 0);
    add(new THREE.ConeGeometry(0.22, 0.2, 12), new THREE.MeshLambertMaterial({ color: ROOFS[1] }), vx, top + 1.16, 0);
    add(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), new THREE.MeshLambertMaterial({ color: "#444444" }), -vx, top + 0.55, 0);
    ["#1f4fa8", "#f5f5f5", "#d0312d"].forEach((color, i) => {
      add(new THREE.BoxGeometry(0.16, 0.32, 0.01), new THREE.MeshLambertMaterial({ color }), -vx + 0.1 + i * 0.16, top + 0.92, 0);
    });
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
      const r = (z) => 0.1 + z * BEAM_SPREAD, fade = (z) => Math.max(0, 1 - z / BEAM_LENGTH) ** 3; // il s'éteint en douceur
      const g = new THREE.CylinderGeometry(r(z1), r(z0), z1 - z0, 20, Math.ceil((z1 - z0) * 1.5), true);
      g.rotateX(Math.PI / 2); // l'axe du cylindre le long de +z, le grand bout devant
      g.translate(0, 0, (z0 + z1) / 2);
      const pos = g.attributes.position, colors = [];
      for (let v = 0; v < pos.count; v++) { const f = fade(pos.getZ(v)); colors.push(f, f, f); }
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: BEAM, vertexColors: true, transparent: true, opacity: BEAM_OPACITY, blending: THREE.AdditiveBlending, fog: false,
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

  // la place des mariés : un peu après la ligne d'arrivée et son arche, du côté de la terre, face à la route
  weddingSpot(road) {
    const n = Math.min(road.data.n + 1.9, road.squares.length - 1.5), lanes = road.squares[Math.floor(n)].lanes;
    const lane = [lanes + 0.55, -1.55].find((q) => { const p = road.point(n, q); return this.land(p.x, -p.z) > 0.8; }) ?? lanes + 0.55;
    const p = road.point(n, lane), center = road.point(n, (lanes - 1) / 2);
    return { x: p.x, z: p.z, turn: Math.atan2(center.x - p.x, center.z - p.z) };
  }

  // les mariés sous leur arche fleurie, un tapis clair jusqu'à la route, des guirlandes de fanions autour de
  // l'arrivée et des pétales : au sol, puis en pluie quand un coureur passe la ligne (`party`)
  newlyweds(road, T) {
    const group = new THREE.Group(), { x, z, turn } = this.wedding, y = T.at(x, z);
    const stage = new THREE.Group(); // le repère des mariés : +z vers la route
    stage.position.set(x, y, z);
    stage.rotation.y = turn;
    group.add(stage);
    stage.add(this.painted([...placed(flowerArch(rnd), 0, 0, -0.2), [new THREE.BoxGeometry(0.6, 0.02, 1.0), new THREE.Matrix4().makeTranslation(0, 0.005, 0.16), "#fdf2f8"]]));
    this.couple = [[-0.2, this.groom()], [0.2, this.bride()]].map(([side, person]) => {
      person.position.set(side, 0.01, 0.12);
      person.scale.setScalar(1.15); // un peu plus grands que les invités : on les voit tout de suite
      stage.add(person);
      return person;
    });
    this.bouquet = this.couple[1].children.at(-1); // elle le lance pendant la fête
    // les guirlandes, sur des piquets derrière les invités, des deux côtés
    const n = road.data.n, last = road.squares.length - 1, parts = [];
    for (const lane of [road.squares[Math.min(n, last)].lanes + 1.35, -2.35]) {
      let before = null;
      for (let s = n - 5; s <= Math.min(n + 4, last); s += 1.5) {
        const p = road.point(s, lane);
        if (T.nearAt(p.x, p.z) < 0.4 || this.land(p.x, -p.z) < 0.5) { before = null; continue; }
        const foot = T.at(p.x, p.z), top = [p.x, foot + 1.3, p.z];
        parts.push(rod([p.x, foot - 0.1, p.z], top, 0.022, "#f5f0e4", 6));
        if (before) parts.push(...bunting(before, top, FLAGS));
        before = top;
      }
    }
    if (parts.length) group.add(this.painted(parts));
    const petal = new THREE.PlaneGeometry(0.055, 0.04), count = 150, c = new THREE.Color();
    const petals = new THREE.InstancedMesh(petal, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), count);
    for (let i = 0; i < count; i++) petals.setColorAt(i, c.set(["#ffffff", "#fbcfe8", "#f9a8d4", "#fda4af"][i % 4]));
    petals.frustumCulled = false;
    stage.add(petals);
    this.petals = petals;
    return group;
  }

  // la fête : les mariés sautent de joie, le bouquet vole, les pétales tombent ; sinon, ils se balancent doucement
  celebrate(t) {
    const party = !!this.party;
    this.couple.forEach((person, n) => {
      person.rotation.z = (party ? 0.12 : 0.05) * Math.sin(t * (party ? 6 : 2.2) + n * 1.5);
      person.position.y = 0.01 + (party ? Math.abs(Math.sin(t * 5 + n * 0.8)) * 0.16 : 0);
    });
    const toss = party ? (t % 3) / 3 : 1, f = Math.min(toss * 1.6, 1); // lancé, puis repris
    this.bouquet.position.set(0, 0.38 + 3.6 * f * (1 - f), 0.13 + 0.5 * f * (1 - f));
    this.bouquet.rotation.x = f * Math.PI * 4;
    if (this.scattered && !party) return; // au sol, rien ne bouge
    this.scattered = !party;
    const m = this.petalPose || (this.petalPose = new THREE.Object3D());
    for (let i = 0; i < this.petals.count; i++) {
      const a = rnd(i * 2.7), b = rnd(i * 5.9), life = party ? (t * (0.22 + 0.12 * a) + b) % 1 : 1;
      if (party) {
        m.position.set((a - 0.5) * 3.4 + 0.12 * Math.sin(t * 2 + i), 0.06 + 2.1 * (1 - life), -0.3 + b * 2.4 + 0.1 * Math.cos(t * 1.7 + i));
        m.rotation.set(t * 3 + i, i * 1.3, t * 2 + i * 0.7);
      } else {
        m.position.set((a - 0.5) * 1.1, 0.025 + 0.004 * (i % 3), -0.3 + b * 0.95);
        m.rotation.set(-Math.PI / 2, 0, i);
      }
      m.updateMatrix();
      this.petals.setMatrixAt(i, m.matrix);
    }
    this.petals.instanceMatrix.needsUpdate = true;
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

  // les faisceaux du phare tournent, l'écume va et vient, les bateaux se balancent, les voiliers et le bac naviguent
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
        far.material.opacity = BEAM_OPACITY + 0.3 * k; // le rouge, plus dense
        hit = Math.max(hit, k);
      }
      if (pane) pane.material.emissiveIntensity = 1 + 1.6 * hit; // le verre s'illumine quand le faisceau le traverse
    }
    if (this.surf) this.washAshore(t);
    if (this.coast) rippleTexture().offset.set(t * 0.004, t * 0.01);
    (this.boats || []).forEach((boat) => { // la houle
      const p = boat.userData.phase;
      boat.position.y = SEA_LEVEL - 0.02 + 0.025 * Math.sin(t * 1.3 + p);
      boat.rotation.z = 0.05 * Math.sin(t * 1.1 + p);
      boat.rotation.x = 0.03 * Math.sin(t * 0.9 + p * 0.7);
    });
    (this.sailing || []).forEach(({ boat, def, phase }) => { // les voiliers, sur leur ellipse, penchés par le vent
      const [rx, ry] = def.r, a = phase + (t * def.speed) / ((rx + ry) / 2), way = Math.sign(def.speed);
      boat.position.set(def.at[0] + rx * Math.cos(a), SEA_LEVEL - 0.02 + 0.03 * Math.sin(t * 1.2 + phase), -(def.at[1] + ry * Math.sin(a)));
      boat.rotation.set(0.04 * Math.sin(t * 0.9 + phase), Math.atan2(-rx * Math.sin(a) * way, -ry * Math.cos(a) * way),
                        0.1 + 0.05 * Math.sin(t * 1.1 + phase), "YXZ");
    });
    if (this.ferryRide) this.moveFerry(t);
    if (this.couple) this.celebrate(t);
  }
}

export { SEA_LEVEL };
