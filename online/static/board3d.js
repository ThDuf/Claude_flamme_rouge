// La vue 3D du plateau (Three.js), en option à côté de la carte 2D.
//
// Le serveur envoie la route une fois par course (flamme_rouge/scene.py) : pour chaque case, ses bords gauche et
// droit dans le repère de la carte (une case = 1 de long, y vers le haut de la carte) et l'altitude de chaque bord,
// en cases de dénivelé. Ici, le repère Three.js : x = x de la carte, y = la hauteur, z = −y de la carte (le haut de
// la carte est au fond de l'écran, comme sur la carte 2D vue de face).
// Les coureurs se placent comme dans geometry.point_on_road : centre de leur file sur la case, puis ligne droite
// d'une case à la suivante.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { mergeParts } from "./formes.js";
import { placeFor } from "./lieux.js";

const SKY = 0x16233a;
// le plein jour, pour tous les parcours sans ambiance à eux (mêmes champs que `ambiance` dans lieux.js)
const DAY = {
  sky: [[0, "#3f8fd6"], [0.55, "#8cc4ec"], [1, "#d6ecf7"]], fog: "#b9d9ea",
  sun: "#fff4dc", sunIntensity: 2.6, sunDir: [-0.7, 1.5, 0.8], hemiSky: "#dcefff", hemiGround: "#5d7a45", hemi: 1.9,
};
const FLAME_BEFORE = 10; // l'arche de la flamme rouge, à 10 cases de l'arrivée (un décor : aucun effet sur le jeu)
const ARCH_HEIGHT = 1.75, ARCH_BANNER = 0.42; // au-dessus des coureurs et de leur étiquette
const ROAD_EDGE = "#e2e8f0", LANE_LINE = "#64748b", SQUARE_LINE = "#2a3444";
const CURRENT_RING = "#fde047", CRASH_MARK = "#ff4d4f";
const WHEEL = "#1e293b", FRAME = "#cbd5e1";
const WALL_SHADE = 0.55; // les côtés de la route, plus sombres que le dessus
// le terrain (voir class Terrain)
const ROAD_BORDER = 0.22; // la bordure fine sous la chaussée (plus profonde seulement si le terrain est plus bas)
const TERRAIN_DROP = 0.12; // le terrain passe juste sous la chaussée (la bordure le cache)
const TERRAIN_STEP = 0.6; // un point de terrain tous les 0,6 case
const TERRAIN_MARGIN = 28; // le terrain déborde de 28 cases autour du parcours (au-delà : la plaine)
const TERRAIN_EDGE = 8; // sur ses 8 dernières cases, il redescend en douceur au niveau de la plaine
const TERRAIN_HILLS = 3; // hauteur des collines, loin de la route (en cases ; une case de dénivelé vaut 0,32)
const TERRAIN_MOUNTAINS = 2.2; // les montagnes : 2,2 fois l'écart entre le point le plus bas et le plus haut de la course
const TERRAIN_HILLS_FROM = 2, TERRAIN_HILLS_FULL = 12; // le relief naît à 2 cases de la route, plein à 12
const TERRAIN_RISE = 1.9; // il ne monte jamais au-dessus d'une route voisine plus basse (pente maximale vers elle)
const GRASS_TILE = 2; // la texture de pelouse se répète toutes les 2 cases
// le décor : roche et neige en altitude, arbres, spectateurs
const ROCK_FROM = 3.4, SNOW_FROM = 5.4; // altitude (en cases) où commence la roche, puis la neige
const ROCK_STEEP = 1.1; // une pente plus raide que ça est rocheuse, même plus bas
const DECOR_CLEAR = 2; // pas de roche à moins de 2 cases de la route : elle passe sur l'herbe
const ROCK = "#7b7266", SNOW = "#eef3f6";
const TREE_STEP = 1.4; // une place d'arbre toutes les 1,4 case (puis un tirage)
const TREE_CLEAR = 2.2; // pas d'arbre à moins de 2,2 cases d'une route
const TREE_CHANCE = 0.45;
const SPECTATORS_PER_SQUARE = { line: 3, climb: 1.3, other: 0.15 }; // par côté : départ / arrivée, montée, ailleurs
const SHIRTS = ["#ef4444", "#f59e0b", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#ec4899", "#f8fafc", "#111827"];
const SKINS = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524"];
// les invités d'un mariage (un lieu peut le demander, voir lieux.js) : costumes et cravates, robes et chapeaux
const SUITS = ["#111827", "#1f2937", "#374151", "#1e3a5f", "#4b5563", "#d6d3d1"];
const TIES = ["#b91c1c", "#1d4ed8", "#a16207", "#be185d", "#15803d", "#111827"];
const DRESSES = ["#f9a8d4", "#93c5fd", "#fde68a", "#c4b5fd", "#86efac", "#fca5a5", "#5eead4", "#1e3a8a"];
const HATS = ["#f5f5f4", "#fbcfe8", "#1f2937", "#fde68a"];
// herbe (la texture l'assombrit un peu), plus claire en haut du talus : en plein jour, ou sous l'ambiance d'un lieu
const GREENS = { day: { low: "#4c8a3a", high: "#6da24a" }, mood: { low: "#4a8a48", high: "#609d52" } };
const greensOf = (place) => (place && place.def.ambiance ? GREENS.mood : GREENS.day);
const CLIFF = "#6b5a48"; // la paroi de terre sous une route plus haute que le terrain
const SLICES = 6; // tranches d'une case droite : la route s'arrondit aux changements de pente
const LINE_LIFT = 0.006; // les traits flottent juste au-dessus de la route (pas de scintillement)
const START_DEPTH = 0.14; // largeur de la ligne de départ blanche, en fraction de case
const NUMBER_EVERY = 5; // numéro de case tous les 5 (et à l'arrivée)
const FOLLOW_DISTANCE = 7; // distance de la caméra au groupe suivi, en cases
const RACE_VIEW_AHEAD = 5; // vue course : les 5 prochaines cases devant le premier coureur (boardview.RACE_VIEW_AHEAD)
const MOVE_TIME = 0.6; // durée d'un changement de cadrage, en secondes
const FIT_MARGIN = 0.92; // vue d'ensemble : le parcours occupe 92 % du cadre
const RIDER_SCALE = 2.2; // les coureurs plus grands que nature : un vélo fait à peu près la longueur d'une case
const DUST_BITS = 40; // grains du nuage de poussière d'une chute
const SWEAT_DROPS = 6; // gouttes de sueur d'un coureur en montée
const SWEAT = "#bfe3ff";
const TIRED = "#ef4444"; // phase de fatigue : le maillot vire au rouge, un halo rouge pulse autour du coureur

const lerp = (a, b, f) => a + (b - a) * f;
const rnd = (seed) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const lerp2 = (p, q, f) => [lerp(p[0], q[0], f), lerp(p[1], q[1], f)];

function shade(hex, f) {
  return new THREE.Color(hex).multiplyScalar(f);
}

// libère la mémoire de la carte graphique prise par un groupe qu'on retire de la scène (Three.js ne le fait pas
// tout seul) ; les pièces communes à tous les coureurs (`shared`) restent
function dispose(group) {
  group.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    for (const m of [o.material].flat()) {
      if (!m || m.userData.shared) continue;
      if (m.map) m.map.dispose();
      m.dispose();
    }
    if (o.isInstancedMesh) o.dispose();
  });
}

// ------------------------------------------------------------------ le terrain
// Le sol suit l'altitude de la route la plus proche, même loin d'elle (et loin de la route, des collines s'y ajoutent) : chaque point prend la moyenne des altitudes
// de la route alentour, pondérée par 1 / (distance + 1)^4 (la plus proche l'emporte, et le passage d'une route à
// l'autre reste doux). Jamais au-dessus d'une route plus basse toute proche (épingles, lacets : la route reste
// visible). Sous la chaussée, le sol passe juste en dessous, caché par la bordure. Au bord du terrain, retour en
// douceur à la plaine.

class Terrain {
  constructor(road) {
    // des points le long du milieu de la route : position, altitude, demi-largeur
    const pts = [];
    road.squares.forEach((_, s) => {
      const { left, right } = road.paths(s), m = left.length;
      for (let k = 0; k < m; k++) {
        const [x, y] = lerp2(left[k], right[k], 0.5);
        pts.push([x, -y, road.heightAt(s, k, m), Math.hypot(left[k][0] - right[k][0], left[k][1] - right[k][1]) / 2]);
      }
    });
    this.low = -TERRAIN_DROP; // la plaine
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
    this.x0 = Math.min(...xs) - TERRAIN_MARGIN;
    this.z0 = Math.min(...zs) - TERRAIN_MARGIN;
    this.nx = Math.ceil((Math.max(...xs) + TERRAIN_MARGIN - this.x0) / TERRAIN_STEP) + 1;
    this.nz = Math.ceil((Math.max(...zs) + TERRAIN_MARGIN - this.z0) / TERRAIN_STEP) + 1;
    this.h = new Float32Array(this.nx * this.nz);
    this.near = new Float32Array(this.nx * this.nz); // distance à la route la plus proche (décor)
    // les points en tableaux plats (boucles bien plus rapides) ; un point sur deux suffit pour la moyenne
    const n = pts.length, PX = new Float64Array(n), PZ = new Float64Array(n), PY = new Float64Array(n), PH = new Float64Array(n);
    pts.forEach(([x, z, y, half], k) => { PX[k] = x; PZ[k] = z; PY[k] = y - TERRAIN_DROP; PH[k] = half; });
    const top = Math.max(...pts.map((q) => q[2]));
    // des montagnes d'autant plus hautes que la course a de dénivelé (rien pour une course toute plate)
    const mountains = TERRAIN_MOUNTAINS * (top - Math.min(...pts.map((q) => q[2])));
    const reach = (top - this.low) / TERRAIN_RISE + 1; // au-delà, une route ne peut plus limiter la hauteur
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i * TERRAIN_STEP, z = this.z0 + j * TERRAIN_STEP;
        let sum = 0, weight = 0, upper = Infinity, near = Infinity; // + la distance à la route la plus proche
        for (let k = 0; k < n; k++) {
          const dx = x - PX[k], dz = z - PZ[k];
          const d = Math.max(Math.sqrt(dx * dx + dz * dz) - PH[k], 0); // 0 sur la chaussée
          if (d < near) near = d;
          if ((k & 1) === 0) { // la moyenne : 1 / (d + 1)^4
            const q = (d + 1) * (d + 1), w = 1 / (q * q);
            sum += w * PY[k];
            weight += w;
          }
          if (dx < reach && dx > -reach && dz < reach && dz > -reach) { // jamais sur une route plus basse toute proche
            const cap = PY[k] + TERRAIN_RISE * d;
            if (cap < upper) upper = cap;
          }
        }
        // loin de la route, des collines s'ajoutent (rien au bord de la route, pleine hauteur à 9 cases)
        const g = Math.min(Math.max((near - TERRAIN_HILLS_FROM) / (TERRAIN_HILLS_FULL - TERRAIN_HILLS_FROM), 0), 1);
        const hills = (TERRAIN_HILLS * (0.5 + 0.5 * this.waves(x, z)) + mountains * this.peaks(x, z)) * g * g * (3 - 2 * g);
        let y = Math.min(sum / weight + hills, upper);
        const edge = Math.min(i, j, this.nx - 1 - i, this.nz - 1 - j) * TERRAIN_STEP; // au bord : la plaine
        const f = Math.min(edge / TERRAIN_EDGE, 1);
        y = this.low + (y - this.low) * f * f * (3 - 2 * f);
        this.h[j * this.nx + i] = y;
        this.near[j * this.nx + i] = near;
      }
    }
    this.place = road.place;
    if (this.place) this.place.shape(this, TERRAIN_STEP); // un parcours au décor à lui (lieux.js) : la mer, une colline…
  }

  // des ondulations entre −1 et 1, régulières (pas de hasard : le même parcours donne toujours le même paysage)
  waves(x, z) {
    return 0.5 * Math.sin(x * 0.31 + 1.7) * Math.cos(z * 0.27 + 0.4) + 0.3 * Math.sin(x * 0.13 - z * 0.17 + 2.1)
      + 0.2 * Math.cos(x * 0.57 + z * 0.43);
  }

  // des sommets entre 0 et 1, plus larges et plus pointus que les collines (une crête de temps en temps)
  peaks(x, z) {
    const w = 0.6 * Math.sin(x * 0.09 + 0.3) * Math.cos(z * 0.11 + 1.1) + 0.4 * Math.sin(x * 0.06 - z * 0.05 + 2.0);
    const v = Math.max(0, 0.5 + 0.5 * w);
    return v * v * v; // pointu : la plupart du temps bas, de temps en temps une grande montagne
  }

  // la hauteur du terrain en (x, z), entre les points de la grille
  at(x, z) {
    return this.sample(this.h, x, z);
  }

  // la distance à la route la plus proche en (x, z)
  nearAt(x, z) {
    return this.sample(this.near, x, z);
  }

  // la pente en (x, z) : de combien le terrain monte par case, dans la direction la plus raide
  slopeAt(x, z) {
    const e = TERRAIN_STEP;
    return Math.hypot(this.at(x + e, z) - this.at(x - e, z), this.at(x, z + e) - this.at(x, z - e)) / (2 * e);
  }

  sample(grid, x, z) {
    const fi = Math.min(Math.max((x - this.x0) / TERRAIN_STEP, 0), this.nx - 1.001);
    const fj = Math.min(Math.max((z - this.z0) / TERRAIN_STEP, 0), this.nz - 1.001);
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, n = this.nx;
    const a = grid[j * n + i], b = grid[j * n + i + 1], c = grid[(j + 1) * n + i], d = grid[(j + 1) * n + i + 1];
    return (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w;
  }

  mesh() {
    const g = new THREE.PlaneGeometry((this.nx - 1) * TERRAIN_STEP, (this.nz - 1) * TERRAIN_STEP, this.nx - 1, this.nz - 1);
    g.rotateX(-Math.PI / 2); // à plat : x vers la droite, z vers l'avant
    g.translate(this.x0 + ((this.nx - 1) * TERRAIN_STEP) / 2, 0, this.z0 + ((this.nz - 1) * TERRAIN_STEP) / 2);
    const pos = g.attributes.position, top = Math.max(...this.h, 0.5);
    const colors = new Float32Array(pos.count * 3), greens = greensOf(this.place);
    const low = new THREE.Color(greens.low), high = new THREE.Color(greens.high);
    const c = new THREE.Color(), rock = new THREE.Color(ROCK), snow = new THREE.Color(SNOW);
    const ramp = (v, a, b) => { const f = Math.min(Math.max((v - a) / (b - a), 0), 1); return f * f * (3 - 2 * f); };
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), z = pos.getZ(v), y = this.at(x, z);
      pos.setY(v, y);
      c.copy(low).lerp(high, Math.max(0, Math.min(1, (y - this.low) / top)) * 0.8);
      // la roche en altitude et sur les pentes raides (pas au bord de la route), la neige tout en haut
      const away = ramp(this.nearAt(x, z), DECOR_CLEAR, DECOR_CLEAR + 1.5);
      const stone = Math.max(ramp(y, ROCK_FROM - 0.4, ROCK_FROM + 0.4), ramp(this.slopeAt(x, z), ROCK_STEEP - 0.3, ROCK_STEEP + 0.3));
      c.lerp(rock, stone * away);
      c.lerp(snow, ramp(y, SNOW_FROM - 0.3, SNOW_FROM + 0.3) * away);
      if (this.place) this.place.tint(x, z, c); // le sable, les rochers de la côte, le fond de la mer
      colors.set([c.r, c.g, c.b], v * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const map = grassTexture().clone();
    map.repeat.set(((this.nx - 1) * TERRAIN_STEP) / GRASS_TILE, ((this.nz - 1) * TERRAIN_STEP) / GRASS_TILE);
    map.needsUpdate = true;
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, map }));
    m.receiveShadow = true;
    return m;
  }
}

// ------------------------------------------------------------------ le décor
// Des arbres loin de la route (pas sur la roche ni sur les pentes raides), et des spectateurs au bord de la route :
// nombreux au départ et à l'arrivée, assez nombreux dans les montées, rares ailleurs. Tirages fixés par le parcours
// (le même parcours a toujours le même décor). Les spectateurs des montées et de la ligne sautillent.

class Decor {
  constructor(road) {
    this.group = new THREE.Group();
    const T = road.terrain;
    this.place = road.place;
    this.trees(T);
    this.crowd(road, T);
  }

  trees(T) {
    const place = this.place;
    const spots = [];
    const w = (T.nx - 1) * TERRAIN_STEP, d = (T.nz - 1) * TERRAIN_STEP;
    let k = 0;
    for (let z = T.z0 + 3; z < T.z0 + d - 3; z += TREE_STEP) {
      for (let x = T.x0 + 3; x < T.x0 + w - 3; x += TREE_STEP) {
        k++;
        if (rnd(k * 1.91) > TREE_CHANCE) continue;
        const px = x + (rnd(k * 2.37) - 0.5) * TREE_STEP, pz = z + (rnd(k * 3.11) - 0.5) * TREE_STEP;
        if (T.nearAt(px, pz) < TREE_CLEAR) continue; // loin de toute route
        const y = T.at(px, pz);
        if (y > ROCK_FROM - 0.4 || T.slopeAt(px, pz) > ROCK_STEEP - 0.3) continue; // pas sur la roche
        if (place && !place.allowsTree(px, pz)) continue; // ni dans la mer, ni sur la plage, ni dans le village
        spots.push([px, y, pz, 0.8 + rnd(k * 5.3) * 1.0, rnd(k * 7.7)]);
      }
    }
    const forest = place ? place.forestSpots(T) : []; // les forêts d'un lieu : des feuillus parmi les sapins
    spots.push(...forest.filter((f) => !f[5]));
    this.broadleaves(forest.filter((f) => f[5]));
    if (!spots.length) return;
    const trunkGeo = new THREE.CylinderGeometry(0.05, 0.08, 0.4, 6);
    trunkGeo.translate(0, 0.2, 0);
    const crownGeo = new THREE.ConeGeometry(0.36, 0.95, 8);
    crownGeo.translate(0, 0.8, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: "#6b4a2b" }), spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: "#ffffff" }), spots.length);
    const m = new THREE.Object3D(), c = new THREE.Color();
    spots.forEach(([x, y, z, size, tint], i) => {
      m.position.set(x, y - 0.02, z);
      m.scale.set(size, size * (0.9 + tint * 0.4), size);
      m.rotation.y = tint * 6;
      m.updateMatrix();
      trunks.setMatrixAt(i, m.matrix);
      crowns.setMatrixAt(i, m.matrix);
      crowns.setColorAt(i, c.set("#1f5f35").lerp(new THREE.Color("#3f7f3a"), tint)); // des verts variés
    });
    for (const mesh of [trunks, crowns]) { mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh); }
  }

  // des feuillus : un tronc et une couronne ronde (les forêts des lieux, voir lieux.js)
  broadleaves(spots) {
    if (!spots.length) return;
    const trunkGeo = new THREE.CylinderGeometry(0.05, 0.08, 0.55, 6);
    trunkGeo.translate(0, 0.27, 0);
    const crownGeo = new THREE.IcosahedronGeometry(0.42, 1);
    crownGeo.scale(1, 0.85, 1);
    crownGeo.translate(0, 0.78, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: "#5d4127" }), spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: "#ffffff", flatShading: true }), spots.length);
    const m = new THREE.Object3D(), c = new THREE.Color();
    spots.forEach(([x, y, z, size, tint], i) => {
      m.position.set(x, y - 0.02, z);
      m.scale.set(size * (0.9 + tint * 0.3), size, size * (1.1 - tint * 0.3));
      m.rotation.y = tint * 6;
      m.updateMatrix();
      trunks.setMatrixAt(i, m.matrix);
      crowns.setMatrixAt(i, m.matrix);
      crowns.setColorAt(i, c.set("#2f6d2f").lerp(new THREE.Color("#5a9238"), tint));
    });
    for (const mesh of [trunks, crowns]) { mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh); }
  }

  crowd(road, T) {
    const n = road.data.n, start = road.data.start, people = [];
    const wedding = this.place && this.place.def.crowd === "mariage"; // des invités de mariage (lieux.js)
    for (let s = 0; s < Math.min(n + 3, road.squares.length); s++) {
      const line = (s >= start - 1 && s <= start + 2) || s >= n - 2; // la ligne de départ, l'arrivée
      const climb = road.squares[s].kind === "A";
      const per = line ? SPECTATORS_PER_SQUARE.line : climb ? SPECTATORS_PER_SQUARE.climb : SPECTATORS_PER_SQUARE.other;
      const lanes = road.squares[s].lanes;
      const center = road.point(s, (lanes - 1) / 2);
      for (const side of [-1, 1]) {
        const count = Math.floor(per + rnd(s * 13.1 + side));
        for (let q = 0; q < count; q++) {
          const seed = s * 31.7 + side * 7.3 + q * 3.9;
          const off = 0.3 + rnd(seed) * 0.7; // à quelques pas du bord de la route
          const lane = side > 0 ? lanes - 0.5 + off / 0.7 : -0.5 - off / 0.7;
          const at = road.point(s + (rnd(seed * 1.7) - 0.5) * 0.9, lane);
          if (T.nearAt(at.x, at.z) < 0.25) continue; // jamais sur une autre route
          if (this.place && !this.place.dry(at.x, at.z)) continue; // ni dans l'eau, ni sur les mariés
          const pick = (list, k) => list[Math.floor(rnd(seed * k) * list.length)];
          const style = !wedding ? "casual" : rnd(seed * 6.7) < 0.5 ? "suit" : "dress";
          people.push({ x: at.x, y: T.at(at.x, at.z), z: at.z, cheer: line || climb, phase: rnd(seed * 2.3) * 6,
                        turn: Math.atan2(center.x - at.x, center.z - at.z), style, skin: pick(SKINS, 5.9),
                        colors: { casual: pick(SHIRTS, 4.1), suit: pick(SUITS, 4.1), dress: pick(DRESSES, 4.1),
                                  tie: pick(TIES, 8.3), hat: rnd(seed * 9.7) < 0.5 ? pick(HATS, 7.1) : null } });
        }
      }
    }
    if (!people.length) return;
    // chaque silhouette est faite de pièces : [géométrie, couleur, hauteur, avancée vers la route, qui la porte]
    const color = (key) => (p) => p.colors[key];
    const parts = [
      [new THREE.CapsuleGeometry(0.1, 0.28, 3, 8), color("casual"), 0.24, 0, (p) => p.style === "casual"],
      [new THREE.CapsuleGeometry(0.1, 0.28, 3, 8), color("suit"), 0.24, 0, (p) => p.style === "suit"], // le costume
      [new THREE.BoxGeometry(0.07, 0.14, 0.02), () => "#ffffff", 0.42, 0.093, (p) => p.style === "suit"], // la chemise
      [new THREE.BoxGeometry(0.025, 0.12, 0.022), color("tie"), 0.41, 0.1, (p) => p.style === "suit"], // la cravate
      [new THREE.ConeGeometry(0.17, 0.34, 14), color("dress"), 0.17, 0, (p) => p.style === "dress"], // la jupe
      [new THREE.CapsuleGeometry(0.072, 0.12, 3, 8), color("dress"), 0.42, 0, (p) => p.style === "dress"], // le haut
      [new THREE.SphereGeometry(0.09, 10, 8), (p) => p.skin, 0.6, 0, () => true], // la tête
      [new THREE.CylinderGeometry(0.14, 0.14, 0.015, 16), color("hat"), 0.665, 0, (p) => p.style === "dress" && p.colors.hat], // le chapeau
      [new THREE.CylinderGeometry(0.065, 0.075, 0.07, 12), color("hat"), 0.7, 0, (p) => p.style === "dress" && p.colors.hat],
    ];
    const c = new THREE.Color();
    this.parts = parts.map(([geo, paint, y, ahead, wears]) => {
      const who = people.filter(wears);
      if (!who.length) return null;
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: "#ffffff" }), who.length);
      who.forEach((p, i) => mesh.setColorAt(i, c.set(paint(p))));
      mesh.castShadow = true;
      this.group.add(mesh);
      return { mesh, who, y, ahead };
    }).filter(Boolean);
    this.people = people;
    this.update(0);
  }

  // les spectateurs de la ligne et des montées sautillent ; ils regardent la route
  update(t) {
    if (this.place) this.place.update(t); // les phares, l'écume, les mariés
    if (!this.parts) return;
    const m = new THREE.Object3D();
    for (const { mesh, who, y, ahead } of this.parts) {
      who.forEach((p, i) => {
        const hop = p.cheer ? Math.abs(Math.sin(t * 6 + p.phase)) * 0.12 : Math.abs(Math.sin(t * 1.5 + p.phase)) * 0.02;
        m.position.set(p.x + Math.sin(p.turn) * ahead, p.y + y + hop, p.z + Math.cos(p.turn) * ahead);
        m.rotation.y = p.turn;
        m.updateMatrix();
        mesh.setMatrixAt(i, m.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// une pelouse : des brins d'herbe clairs et foncés sur un fond presque blanc (la couleur vient du terrain, que la
// texture module), tirés au hasard une fois pour toutes ; elle se répète sans raccord visible
let grass = null;
function grassTexture() {
  if (grass) return grass;
  const size = 256, c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "rgb(214, 226, 206)";
  ctx.fillRect(0, 0, size, size);
  for (let k = 0; k < 90; k++) { // des touffes plus sombres ou plus claires
    const x = rnd(k * 3.1) * size, y = rnd(k * 5.7) * size, r = 8 + rnd(k * 2.3) * 22, l = 170 + rnd(k * 9.1) * 80;
    ctx.fillStyle = `rgba(${l - 20}, ${l}, ${l - 30}, 0.35)`;
    for (const [dx, dy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) { // raccord sur les bords
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.lineCap = "round";
  for (let k = 0; k < 5000; k++) { // les brins
    const x = rnd(k * 1.37 + 11) * size, y = rnd(k * 2.71 + 7) * size, len = 2 + rnd(k * 0.53) * 4;
    const a = -Math.PI / 2 + (rnd(k * 4.13) - 0.5) * 0.9, l = 150 + rnd(k * 6.67) * 105;
    ctx.strokeStyle = `rgb(${l - 25}, ${l}, ${l - 40})`;
    ctx.lineWidth = 0.8 + rnd(k * 8.9) * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  grass = new THREE.CanvasTexture(c);
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.anisotropy = 8;
  return grass;
}

// un ciel en dégradé vertical (haut de l'écran → horizon) : `stops` = [[position de 0 à 1, couleur], …]
function skyTexture(stops) {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext("2d"), g = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// le ciel d'un coucher de soleil : une grande bulle autour de la caméra, dont les couleurs suivent la vraie direction
// du regard (le fond d'écran de `skyTexture`, lui, ne bouge pas avec la caméra). Chaud du côté du soleil, plus rose à
// l'opposé, le disque posé au-dessus de la mer, quelques nuages, et la couleur de la brume juste à l'horizon
function skyDome({ dome, fog }) {
  const color = (c) => ({ value: new THREE.Color(c) });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(380, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { sun: { value: new THREE.Vector3(...dome.sun).normalize() }, haze: color(fog), warm: color(dome.warm), cool: color(dome.cool),
                warmMid: color(dome.warmMid), coolMid: color(dome.coolMid), top: color(dome.top), cloud: color(dome.cloud) },
    vertexShader: "varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec3 dir;
      uniform vec3 sun, haze, warm, cool, warmMid, coolMid, top, cloud;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec3 n = normalize(dir);
        float h = max(n.y, 0.0), a = dot(normalize(n.xz + 1e-5), normalize(sun.xz)) * 0.5 + 0.5;
        a *= a;
        vec3 c = mix(mix(cool, warm, a), mix(coolMid, warmMid, a), smoothstep(0.0, 0.2, h));
        c = mix(c, top, smoothstep(0.12, 0.75, h));
        c = mix(haze, c, smoothstep(0.0, 0.06, h));
        vec2 q = n.xz / (h + 0.12) * vec2(0.7, 1.9); // des nuages en longues traînées, plus serrées vers l'horizon
        float puff = noise(q) * 0.55 + noise(q * 2.3 + 7.0) * 0.3 + noise(q * 5.1) * 0.15;
        c = mix(c, cloud, smoothstep(0.52, 0.8, puff) * smoothstep(0.03, 0.14, h) * (0.3 + 0.4 * a));
        float g = max(dot(n, sun), 0.0);
        c += vec3(1.0, 0.5, 0.18) * (pow(g, 40.0) * 0.3 + pow(g, 400.0) * 0.35);
        c = mix(c, vec3(1.0, 0.93, 0.74), smoothstep(0.9987, 0.9991, g));
        gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -10; // derrière tout le reste
  mesh.frustumCulled = false;
  return mesh;
}

// ------------------------------------------------------------------ la route

class Road {
  constructor(scene) {
    this.data = scene;
    this.lift = scene.lift;
    this.squares = scene.squares;
    this.z = scene.z;
    // altitude du milieu de chaque case (moyenne de ses bords), comme boardview.road_altitudes
    this.mid = this.squares.map((_, s) => (this.z[s] + this.z[s + 1]) / 2);
    // pentes aux bords des cases pour une route qui s'arrondit (interpolation cubique monotone) : nulle au passage
    // du plat à la montée ou de la montée à la descente, la moyenne des deux pentes au milieu d'une montée ;
    // la route ne dépasse jamais l'altitude des bords (pas de bosse ni de creux inventés)
    const z = this.z;
    this.slopes = z.map((_, i) => {
      if (i === 0 || i === z.length - 1) return 0;
      const before = z[i] - z[i - 1], after = z[i + 1] - z[i];
      return before * after <= 0 ? 0 : (before + after) / 2;
    });
    this.edges = this.squares.map((_, s) => this.easedPaths(s));
  }

  // altitude (en cases de dénivelé) au bord fractionnaire u : u = s au bord arrière de la case s, s + 1 devant
  altitude(u) {
    const last = this.z.length - 1;
    u = Math.min(Math.max(u, 0), last);
    const i = Math.min(Math.floor(u), last - 1), t = u - i;
    if (last === 0) return this.z[0];
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * this.z[i] + (t3 - 2 * t2 + t) * this.slopes[i]
      + (-2 * t3 + 3 * t2) * this.z[i + 1] + (t3 - t2) * this.slopes[i + 1];
  }

  // combien la route est plus large (+) ou plus étroite (−) que la case s, en files, au point u de la route : là où le
  // nombre de files change, la largeur glisse en douceur d'une case avant à une case après. La somme des changements
  // voisins ne dépasse jamais les largeurs des cases alentour, et au milieu d'une case un coureur a toujours sa place.
  widening(s, u) {
    const ease = (x) => { const f = Math.min(Math.max((x + 1) / 2, 0), 1); return f * f * (3 - 2 * f); };
    let extra = 0;
    for (let b = Math.max(s - 1, 1); b <= Math.min(s + 2, this.squares.length - 1); b++) { // b : le bord arrière de la case b
      const change = this.squares[b].lanes - this.squares[b - 1].lanes;
      if (change) extra += change * (ease(u - b) - (s >= b ? 1 : 0));
    }
    return extra;
  }

  // les bords gauche et droit d'une case, découpés finement (une ligne droite n'a que 2 points : ni la pente ni la
  // largeur ne pourraient s'arrondir dessus)
  paths(s) {
    return this.edges[s];
  }

  easedPaths(s) {
    const { left, right, lanes } = this.squares[s], steps = Math.max(left.length - 1, SLICES);
    const cut = (path, k) => { // le point k / steps du bord
      const at = (k / steps) * (path.length - 1), i = Math.min(Math.floor(at), path.length - 2);
      return lerp2(path[i], path[i + 1], at - i);
    };
    const eased = { left: [], right: [] };
    for (let k = 0; k <= steps; k++) {
      const l = cut(left, k), r = cut(right, k), out = this.widening(s, s + k / steps) / lanes / 2;
      eased.left.push(lerp2(l, r, -out));
      eased.right.push(lerp2(r, l, -out));
    }
    return eased;
  }

  laneCenter(s, lane) { // comme SquareGeom.lane_center : 0 = file de droite
    const sq = this.squares[s];
    const left = sq.left, right = sq.right;
    const back = lerp2(right[0], left[0], (lane + 0.5) / sq.lanes);
    const front = lerp2(right[right.length - 1], left[left.length - 1], (lane + 0.5) / sq.lanes);
    return lerp2(back, front, 0.5);
  }

  // point de la route à la case `progress` (fractionnaire) et à la file `lane`, en coordonnées Three.js
  point(progress, lane, out = new THREE.Vector3()) {
    const last = this.squares.length - 1;
    const p = Math.min(Math.max(progress, 0), last);
    const i = Math.min(Math.floor(p), Math.max(last - 1, 0));
    const f = p - i;
    const a = this.laneCenter(i, lane);
    const [x, y] = last === 0 ? a : lerp2(a, this.laneCenter(i + 1, lane), f);
    return out.set(x, this.altitude(p + 0.5) * this.lift, -y); // le milieu de la case p est au bord p + ½
  }

  // hauteur de la route au point `k` (0 à m − 1) d'un bord de la case s
  heightAt(s, k, m) {
    return this.altitude(s + (m > 1 ? k / (m - 1) : 0)) * this.lift;
  }

  build() {
    const group = new THREE.Group();
    const topColors = [], walls = [], wallColors = [], edges = [], lanes = [], cross = [];
    this.place = placeFor(this.data.name); // un parcours au décor à lui (lieux.js), sinon null
    this.terrain = new Terrain(this);
    group.add(this.terrain.mesh());
    if (this.place) group.add(this.place.build(this, this.terrain, TERRAIN_STEP)); // avant le décor : ses mariés
    this.decor = new Decor(this);
    group.add(this.decor.group);
    const cliff = new THREE.Color(CLIFF), grassy = new THREE.Color(greensOf(this.place).low);
    const v = (x, y, h) => [x, h, -y];
    const n = this.data.n;
    // une paroi sous la chaussée, du bord (p0, ha) au bord (p1, hb) : la bordure fine, plus profonde là où le terrain
    // est plus bas (jamais de route en l'air) ; son pied descend sous le point de terrain le plus bas alentour, pour
    // qu'aucun creux du terrain entre deux points ne laisse voir le dessous de la route
    const foot = (p, h) => {
      let low = Infinity;
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        low = Math.min(low, this.terrain.at(p[0] + dx * TERRAIN_STEP, -p[1] + dz * TERRAIN_STEP));
      }
      return Math.min(h - ROAD_BORDER, low - 0.05);
    };
    const wallQuad = (p0, ha, p1, hb, wall) => {
      const fa = foot(p0, ha), fb = foot(p1, hb);
      const a = v(...p0, ha), b = v(...p1, hb), a0 = v(...p0, fa), b0 = v(...p1, fb);
      walls.push(...a, ...a0, ...b0, ...a, ...b0, ...b);
      // la bordure garde la couleur de la route ; une paroi plus haute est un talus
      const ground = (q) => this.terrain.at(q[0], -q[1]);
      const deep = Math.max(ha - ground(p0), hb - ground(p1)) > ROAD_BORDER * 2;
      // en haut la terre, au pied l'herbe (un talus, dans l'ordre des 6 points ci-dessus)
      for (const c of deep ? [cliff, grassy, grassy, cliff, grassy, cliff] : Array(6).fill(wall)) wallColors.push(c.r, c.g, c.b);
    };
    const last = this.squares.length - 1;
    this.squares.forEach((sq, s) => {
      const { left, right } = this.paths(s), m = left.length;
      const fill = new THREE.Color(sq.fill), wall = shade(sq.fill, WALL_SHADE);
      // la route est une boîte fermée : une paroi au départ et au bout de la route
      const hb = this.heightAt(s, 0, m), hf = this.heightAt(s, m - 1, m);
      if (s === 0) wallQuad(left[0], hb, right[0], hb, wall);
      if (s === last) wallQuad(left[m - 1], hf, right[m - 1], hf, wall);
      for (let k = 0; k < m - 1; k++) {
        const h0 = this.heightAt(s, k, m), h1 = this.heightAt(s, k + 1, m);
        for (let t = 0; t < 6; t++) topColors.push(fill.r, fill.g, fill.b);
        wallQuad(left[k], h0, left[k + 1], h1, wall);
        wallQuad(right[k], h0, right[k + 1], h1, wall);
        // bords blancs de la route
        edges.push(...v(...left[k], h0 + LINE_LIFT), ...v(...left[k + 1], h1 + LINE_LIFT));
        edges.push(...v(...right[k], h0 + LINE_LIFT), ...v(...right[k + 1], h1 + LINE_LIFT));
        // traits entre les files
        for (let j = 1; j < sq.lanes; j++) {
          const a = lerp2(right[k], left[k], j / sq.lanes), b = lerp2(right[k + 1], left[k + 1], j / sq.lanes);
          lanes.push(...v(...a, h0 + LINE_LIFT), ...v(...b, h1 + LINE_LIFT));
        }
      }
      // trait entre deux cases (on les compte comme sur la carte)
      const h = this.heightAt(s, 0, m) + LINE_LIFT;
      cross.push(...v(...left[0], h), ...v(...right[0], h));
    });
    const mesh = (g, colors) => {
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      m.receiveShadow = true;
      return m;
    };
    const sides = new THREE.BufferGeometry();
    sides.setAttribute("position", new THREE.Float32BufferAttribute(walls, 3));
    sides.computeVertexNormals();
    group.add(mesh(this.topGeometry(0, this.squares.length, 0), topColors), mesh(sides, wallColors));
    const lines = (positions, color) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }));
    };
    group.add(lines(edges, ROAD_EDGE), lines(lanes, LANE_LINE), lines(cross, SQUARE_LINE));
    group.add(this.line(n, checkerTexture(), 0.22));
    group.add(this.line(this.data.start, null, START_DEPTH)); // ligne de départ (case 0 sans grille de départ)
    // la flamme rouge avant l'arrivée, et l'arche de l'arrivée
    const flame = this.arch(n - FLAME_BEFORE, "FLAMME ROUGE", "#d81e2c", "#ffffff", true);
    this.finish = this.arch(n, "ARRIVÉE", "#f8fafc", "#111827");
    for (const arch of [flame, this.finish]) if (arch) group.add(arch);
    return group;
  }

  // une arche au-dessus de la route, au bord arrière de la case s : deux montants et une banderole lisible des deux
  // côtés ; `flag` : un fanion rouge pend au milieu. null si un montant tomberait sur une autre route.
  arch(s, text, color, ink, flag = false) {
    const sq = this.squares[s];
    if (!sq) return null;
    const { left: [l], right: [r] } = this.paths(s), road = this.heightAt(s, 0, 2);
    const w = Math.hypot(l[0] - r[0], l[1] - r[1]), out = 0.3 / w; // les montants, à 0,3 case du bord
    const feet = [lerp2(l, r, -out), lerp2(r, l, -out)];
    if (feet.some(([x, y]) => this.terrain.nearAt(x, -y) < 0.12)) return null;
    const group = new THREE.Group(), span = w + 0.6;
    group.position.set((l[0] + r[0]) / 2, road, -(l[1] + r[1]) / 2);
    group.rotation.y = Math.atan2(l[1] - r[1], l[0] - r[0]); // +x : du bord droit au bord gauche
    const paint = new THREE.MeshLambertMaterial({ color });
    feet.forEach(([x, y], i) => {
      const drop = Math.max(road - this.terrain.at(x, -y), 0) + 0.1, h = ARCH_HEIGHT + drop;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, h, 12), paint);
      post.position.set((i ? -1 : 1) * (span / 2), h / 2 - drop, 0);
      group.add(post);
    });
    const face = new THREE.MeshLambertMaterial({ map: bannerTexture(text, color, ink, (span + 0.14) / ARCH_BANNER) });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span + 0.14, ARCH_BANNER, 0.12), [paint, paint, paint, paint, face, face]);
    banner.position.y = ARCH_HEIGHT + ARCH_BANNER / 2 - 0.05;
    group.add(banner);
    if (flag) {
      const shape = new THREE.Shape([[-0.17, 0], [0.17, 0], [0, -0.36]].map(([x, y]) => new THREE.Vector2(x, y)));
      const pennant = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
      pennant.position.y = ARCH_HEIGHT - 0.05;
      group.add(pennant);
    }
    group.traverse((o) => { o.castShadow = true; });
    return group;
  }

  // une bande posée en travers de la route sur le bord arrière de la case s : arrivée (damier) ou départ (blanc)
  line(s, texture, depth) {
    const { left, right } = this.paths(Math.min(s, this.squares.length - 1)), f = depth * (left.length - 1);
    const h = this.heightAt(s, 0, 2) + LINE_LIFT * 2;
    const [l, r] = [left[0], right[0]];
    const [lf, rf] = [lerp2(l, left[1], f), lerp2(r, right[1], f)];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([
      r[0], h, -r[1], l[0], h, -l[1], lf[0], h, -lf[1], r[0], h, -r[1], lf[0], h, -lf[1], rf[0], h, -rf[1]], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...(texture ? { map: texture } : { color: "#ffffff" }), side: THREE.DoubleSide }));
  }

  // la perpendiculaire à la chaussée au point `k` d'un bord de la case s, d'après la pente de la route : la même des
  // deux côtés d'un trait, donc une lumière continue (calculée triangle par triangle, elle strie les virages en pente)
  normalAt(s, k, m, left, right) {
    const u = s + (m > 1 ? k / (m - 1) : 0), e = 0.05;
    const slope = ((this.altitude(u + e) - this.altitude(u - e)) * this.lift) / (2 * e);
    const ax = right[0] - left[0], ay = right[1] - left[1], w = Math.hypot(ax, ay) || 1;
    const n = Math.hypot(slope, 1); // vers l'avant : (−ay, ax) dans le repère de la carte
    return [(slope * ay) / w / n, 1 / n, (slope * ax) / w / n];
  }

  // le dessus de la route des cases start à end − 1, soulevé de `lift` (la chaussée, la route mouillée)
  topGeometry(start, end, lift) {
    const top = [], normals = [];
    for (let s = start; s < end; s++) {
      const { left, right } = this.paths(s), m = left.length;
      for (let k = 0; k < m - 1; k++) {
        const h0 = this.heightAt(s, k, m) + lift, h1 = this.heightAt(s, k + 1, m) + lift;
        const r0 = [right[k][0], h0, -right[k][1]], l0 = [left[k][0], h0, -left[k][1]];
        const r1 = [right[k + 1][0], h1, -right[k + 1][1]], l1 = [left[k + 1][0], h1, -left[k + 1][1]];
        top.push(...r0, ...l1, ...l0, ...r0, ...r1, ...l1); // tournés vers le ciel
        const n0 = this.normalAt(s, k, m, left[k], right[k]), n1 = this.normalAt(s, k + 1, m, left[k + 1], right[k + 1]);
        normals.push(...n0, ...n1, ...n0, ...n0, ...n1, ...n1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(top, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    return g;
  }

  bounds() {
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    this.squares.slice(0, this.data.n + 2).forEach((sq, s) => {
      for (const q of [...sq.left, ...sq.right]) box.expandByPoint(p.set(q[0], this.mid[s] * this.lift, -q[1]));
    });
    return box;
  }
}

// la banderole d'une arche : le texte, aussi grand que la place le permet (`ratio` : largeur / hauteur)
function bannerTexture(text, color, ink, ratio) {
  const c = document.createElement("canvas");
  c.height = 128;
  c.width = Math.round(128 * ratio);
  const ctx = c.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '800 84px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(text, c.width / 2, c.height / 2 + 4, c.width * 0.92);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function checkerTexture() {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 16;
  const ctx = c.getContext("2d");
  for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? "#111111" : "#ffffff";
    ctx.fillRect(i * 8, j * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Grand Tour : les cases où se gagnent les points de Sprint (vert) et de Montagne (à pois). Une bande à l'entrée de la
// case (l'arrivée a déjà son damier), la case teintée, et un petit drapeau au bord de la route : les points, barrés une fois pris.
const SPOT_COLORS = { vert: "#22c55e", pois: "#e11d2e" }, SPOT_DONE = "#64748b";
const FLAG_TOP = 2.3, FLAG_W = 1.7, FLAG_H = 0.8; // le mât, plus haut que les coureurs, et la toile (en cases)
const SPOT_BAND = 0.3; // largeur de la bande, en fraction de case

function polkaTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 40;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = SPOT_COLORS.pois;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(16 + i * 32, i % 2 ? 28 : 12, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function spotsView(road, spots) {
  const group = new THREE.Group(), flags = [];
  for (const spot of spots) {
    const s = Math.min(spot.square, road.squares.length - 1), done = spot.taken >= spot.values.length;
    const color = done ? SPOT_DONE : SPOT_COLORS[spot.jersey];
    group.add(new THREE.Mesh(road.topGeometry(s, s + 1, LINE_LIFT / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false })));
    if (!spot.finish) {
      const band = road.line(s, !done && spot.jersey === "pois" ? polkaTexture() : null, SPOT_BAND);
      if (!band.material.map) band.material.color.set(color);
      group.add(band);
    }
    const flag = spotFlag(road, s, spot, done);
    group.add(flag.group);
    flags.push(flag);
  }
  // les drapeaux tournent sur leur mât pour rester lisibles, et flottent vers l'extérieur de la route
  group.userData.update = (camera) => {
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    for (const { group: g, cloth, road: middle } of flags) {
      g.rotation.y = Math.atan2(camera.position.x - g.position.x, camera.position.z - g.position.z);
      const left = p.copy(g.position).project(camera).x < q.copy(middle).project(camera).x;
      cloth.position.x = (left ? -1 : 1) * (FLAG_W / 2 + 0.05);
    }
  };
  return group;
}

// un vrai drapeau planté au bord de la route : un mât, sa boule, et une toile avec les points (barrés une fois pris)
function spotFlag(road, s, spot, done) {
  const { left: [l], right: [r] } = road.paths(s), w = Math.hypot(l[0] - r[0], l[1] - r[1]);
  // à gauche ou à droite de la route, là où il ne tombe pas sur une autre route ; à l'arrivée, à côté de l'arche
  const spotsAround = (spot.finish ? [0.8, 0.6] : [0.35]).flatMap((out) => [lerp2(l, r, -out / w), lerp2(r, l, -out / w)]);
  const [x, y] = spotsAround.find(([a, b]) => road.terrain.nearAt(a, -b) >= 0.12) || spotsAround[0];
  const group = new THREE.Group(), base = road.heightAt(s, 0, 2);
  group.position.set(x, base, -y);
  const drop = Math.max(base - road.terrain.at(x, -y), 0) + 0.1, h = FLAG_TOP + drop;
  const metal = new THREE.MeshLambertMaterial({ color: "#f8fafc" });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, h, 10), metal);
  pole.position.y = h / 2 - drop;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), metal);
  ball.position.y = FLAG_TOP + 0.05;
  const shape = new THREE.PlaneGeometry(FLAG_W, FLAG_H, 16, 1), at = shape.attributes.position;
  for (let i = 0; i < at.count; i++) at.setZ(i, 0.05 * Math.sin((at.getX(i) / FLAG_W) * Math.PI * 2)); // le vent
  shape.computeVertexNormals();
  const cloth = new THREE.Mesh(shape, new THREE.MeshLambertMaterial({ map: flagTexture(spot, done), side: THREE.DoubleSide }));
  cloth.position.y = FLAG_TOP - FLAG_H / 2 - 0.04;
  group.add(pole, ball, cloth);
  group.traverse((o) => { o.castShadow = true; });
  return { group, cloth, road: road.point(s, (road.squares[s].lanes - 1) / 2) };
}

function flagTexture(spot, done) {
  const c = document.createElement("canvas");
  c.width = 384; c.height = Math.round((384 * FLAG_H) / FLAG_W);
  const ctx = c.getContext("2d"), mountain = spot.jersey === "pois";
  const [fill, ink, edge] = done ? ["#64748b", "#ffffff", "#475569"]
    : mountain ? ["#ffffff", "#b91c1c", SPOT_COLORS.pois] : ["#15803d", "#ffffff", "#ffffff"];
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, c.width - 14, c.height - 14);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '800 156px "Segoe UI", system-ui, sans-serif';
  const step = (c.width - 50) / 3, first = c.width / 2 - (step * (spot.values.length - 1)) / 2, mid = c.height / 2;
  spot.values.forEach((v, i) => {
    const x = first + i * step, taken = i < spot.taken;
    ctx.fillStyle = ink;
    ctx.globalAlpha = taken ? 0.5 : 1;
    ctx.fillText(v, x, mid + 9);
    ctx.globalAlpha = 1;
    if (taken) ctx.fillRect(x - step * 0.42, mid - 6, step * 0.84, 12);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ les coureurs
// Un coureur articulé, vu de profil dans son repère : +x = vers l'arrivée, y = la hauteur, z = sur le côté.
// Les jambes suivent les pédales (cinématique inverse à deux segments : cuisse et tibia), les roues et le pédalier
// tournent avec la distance parcourue. Posture : assis (rouleur droit, sprinteur bas et trapu), en danseuse dans
// les montées, recroquevillé dans les descentes (roue libre, il ne pédale pas). À terre après une chute : le vélo
// couché d'un côté, le coureur de l'autre, un nuage de poussière. La danseuse reste à l'arrêt dans une montée.

const BB = [0, 0.1]; // le pédalier
const CRANK = 0.045; // longueur d'une manivelle
const THIGH = 0.107, SHIN = 0.105, ARM = 0.063; // cuisse, tibia ; bras et avant-bras de même longueur
const ANKLE = [-0.016, 0.026]; // la cheville, par rapport à la pédale (le pied est posé dessus)
const HIP_Z = 0.026, FOOT_Z = 0.042, SHOULDER_Z = 0.043, HAND_Z = 0.045; // écartement des membres
const WHEEL_R = 0.085;
const CADENCE = 2.2 * Math.PI * 2; // tours de pédalier par case parcourue (× 2π)
const HOODS = [0.142, 0.252], DROPS = [0.136, 0.206]; // les mains sur les cocottes, ou en bas du guidon
const POSES = { // hanche, épaules, tête (par rapport aux épaules) et mains, dans le repère du vélo
  rouleur: { hip: [-0.035, 0.262], shoulder: [0.07, 0.345], head: [0.03, 0.052], hands: HOODS },
  sprinteur: { hip: [-0.032, 0.257], shoulder: [0.082, 0.308], head: [0.034, 0.046], hands: DROPS },
  danseuse: { hip: [0.012, 0.288], shoulder: [0.102, 0.358], head: [0.03, 0.05], hands: HOODS },
  // recherche de vitesse : les fesses en arrière, le buste à plat, la poitrine sur le guidon, la tête basse
  descente: { hip: [-0.06, 0.264], shoulder: [0.09, 0.268], head: [0.042, 0.03], hands: DROPS },
};
const SHORTS = "#111827", GLOVE = "#1f2937", LENS = "#0b1220", RUBBER = "#1b2230", STEEL = "#aab6c5";
const DUST = "#eadcb8";
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const TIRED_COLOR = new THREE.Color(TIRED);

const parts = {
  tube: new THREE.CylinderGeometry(0.0085, 0.0085, 1, 8),
  saddle: (() => { // une selle : large à l'arrière, fine au bec
    const shape = new THREE.Shape();
    shape.moveTo(-0.035, -0.022);
    shape.quadraticCurveTo(-0.045, 0, -0.035, 0.022);
    shape.lineTo(0.02, 0.009);
    shape.quadraticCurveTo(0.04, 0, 0.02, -0.009);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelSize: 0.004,
                                                  bevelThickness: 0.004, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2); // à plat, le bec vers +x
    return g;
  })(),
  drop: (() => { const g = new THREE.SphereGeometry(0.01, 8, 6); g.scale(1, 1.6, 1); return g; })(), // goutte allongée
  shadow: new THREE.CircleGeometry(0.24, 20), // ombre et anneaux au sol, à la taille des coureurs
  ring: new THREE.RingGeometry(0.3, 0.37, 28),
  halo: new THREE.SphereGeometry(0.26, 20, 14),
  wake: (() => { const g = new THREE.ConeGeometry(0.17, 0.9, 18, 1, true); g.rotateZ(Math.PI / 2); g.translate(-0.55, 0.22, 0); return g; })(),
};

// place un cylindre de a à b ; `width` épaissit sans allonger
function stretch(mesh, a, b, width = 1) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const length = dir.length();
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.scale.set(width, Math.max(length, 1e-4), width);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, dir.normalize());
}

// pose un membre en a, tourné vers b, sans jamais vriller : son côté z reste sur le côté du coureur. Son x regarde
// alors le ventre pour un membre qui monte (le buste), et l'arrière pour un membre qui descend (le mollet)
const AIM = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4() };
function aim(mesh, a, b) {
  const { x, y, z, m } = AIM;
  y.subVectors(b, a).normalize();
  z.set(0, 0, 1).addScaledVector(y, -y.z).normalize();
  x.crossVectors(y, z);
  mesh.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
  mesh.position.copy(a);
}

// un volume arrondi autour de l'axe y : des anneaux [y, rayon en x, rayon en z, décalage en x], fermé aux deux
// bouts, peint case par case par `paint(anneau, angle)` (angle 0 : vers +x ; ±π/2 : les côtés)
function loft(rings, paint, sides = 12) {
  const position = [], index = [], color = [], n = rings.length;
  for (const [y, rx, rz, x = 0] of rings) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      position.push(x + Math.cos(a) * rx, y, Math.sin(a) * rz);
    }
  }
  for (const k of [0, n - 1]) position.push(rings[k][3] || 0, rings[k][0], 0); // le milieu des deux bouts
  const c = new THREE.Color();
  const face = (ids, ring, i) => {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    c.set(paint(ring, a > Math.PI ? a - Math.PI * 2 : a));
    index.push(...ids);
    ids.forEach(() => color.push(c.r, c.g, c.b));
  };
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides, top = (n - 1) * sides;
    face([n * sides, i, j], 0, i);
    for (let k = 0; k < n - 1; k++) {
      const a = k * sides + i, b = k * sides + j;
      face([a, a + sides, b + sides, a, b + sides, b], k, i);
    }
    face([n * sides + 1, top + j, top + i], n - 2, i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals(); // lisse, avant de séparer les faces pour les peindre
  const out = g.toNonIndexed();
  out.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  return out;
}

// Les pièces qui ne bougent pas l'une par rapport à l'autre sont fusionnées, une fois pour tous les coureurs :
// les roues et le pédalier (les mêmes pour tous), le vélo et la tenue (un jeu par équipe, type et couleur de peau).
const PAINTED = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 50, specular: "#3a4250" });
PAINTED.userData.shared = true;
const share = (set) => { for (const g of Object.values(set)) g.userData.shared = true; return set; };
const at = (x, y, z, turn = 0) => new THREE.Matrix4().makeRotationZ(turn).setPosition(x, y, z);
const vec = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const rod = (a, b, paint, width = 1) => { // un tube du cadre
  const o = new THREE.Object3D();
  stretch(o, a, b, width);
  o.updateMatrix();
  return [parts.tube, o.matrix, paint];
};
const disc = (radius, depth, sides = 18) => new THREE.CylinderGeometry(radius, radius, depth, sides).rotateX(Math.PI / 2);

const bikeParts = share({
  // roues du rouleur : jante fine et rayons ; du sprinteur : jante haute, profilée, à cinq bâtons
  wheelR: mergeParts([
    [new THREE.TorusGeometry(WHEEL_R, 0.0085, 8, 32), null, RUBBER],
    [new THREE.TorusGeometry(WHEEL_R - 0.011, 0.005, 6, 32), null, STEEL],
    ...Array.from({ length: 6 }, (_, i) => [new THREE.BoxGeometry(WHEEL_R * 1.75, 0.0028, 0.0028), at(0, 0, 0, (i * Math.PI) / 6), FRAME]),
    [disc(0.01, 0.03, 10), null, WHEEL]]),
  wheelS: mergeParts([
    [new THREE.TorusGeometry(WHEEL_R, 0.0085, 8, 32), null, RUBBER],
    [new THREE.TorusGeometry(WHEEL_R - 0.02, 0.013, 4, 32).scale(1, 1, 0.45), null, "#64748b"],
    [new THREE.TorusGeometry(WHEEL_R - 0.01, 0.0045, 6, 32), null, "#e2e8f0"],
    ...Array.from({ length: 5 }, (_, i) => [new THREE.BoxGeometry(0.056, 0.011, 0.005).translate(0.03, 0, 0), at(0, 0, 0, (i * Math.PI * 2) / 5), "#64748b"]),
    [disc(0.012, 0.03, 10), null, WHEEL]]),
  cranks: mergeParts([
    [disc(0.026, 0.004, 20), at(0, 0, 0.018), STEEL], [disc(0.017, 0.006), at(0, 0, 0.018), WHEEL], // le plateau
    ...[1, -1].flatMap((side) => [ // les deux manivelles, à l'opposé l'une de l'autre
      [new THREE.BoxGeometry(CRANK, 0.009, 0.007), at((side * CRANK) / 2, 0, side * 0.027), STEEL],
      [new THREE.BoxGeometry(0.028, 0.007, 0.026), at(side * CRANK, 0, side * FOOT_Z), WHEEL]])]),
});

// le cadre aux couleurs de l'équipe : fourche, selle, bidon, chaîne et guidon de course
function frameOf(team, accent) {
  const rear = vec(-0.12, 0.097), bb = vec(0, 0.1), seat = vec(-0.034, 0.215), head = vec(0.092, 0.218), low = vec(0.1, 0.19);
  const side = (v, z) => vec(v.x, v.y, z);
  const list = [
    rod(bb, seat, team, 1.05), rod(seat, head, team), rod(bb, low, team, 1.35), rod(vec(0.101, 0.186), vec(0.089, 0.228), accent, 1.25),
    rod(seat, vec(-0.04, 0.244), WHEEL, 0.8), [parts.saddle, at(-0.036, 0.243, 0), WHEEL], // la tige et la selle
    rod(vec(0.089, 0.23), vec(0.118, 0.238), WHEEL, 0.9), // la potence
    rod(vec(0.025, 0.134), vec(0.052, 0.159), accent, 1.7), rod(vec(0.052, 0.159), vec(0.059, 0.1655), WHEEL, 1), // le bidon
    [disc(0.015, 0.008, 14), at(rear.x, rear.y, 0.018), STEEL], // les pignons, la chaîne et le dérailleur
    rod(vec(-0.12, 0.111, 0.018), vec(0, 0.125, 0.018), WHEEL, 0.28), rod(vec(-0.117, 0.07, 0.018), vec(0, 0.075, 0.018), WHEEL, 0.28),
    rod(vec(-0.12, 0.094, 0.02), vec(-0.115, 0.068, 0.02), WHEEL, 0.6),
  ];
  for (const z of [-1, 1]) {
    list.push(rod(side(bb, z * 0.008), side(rear, z * 0.014), team, 0.6), rod(side(seat, z * 0.006), side(rear, z * 0.014), accent, 0.55),
              rod(vec(0.1, 0.19, z * 0.01), vec(0.12, 0.097, z * 0.013), accent, 0.75), // la fourche
              rod(vec(0.118, 0.238), vec(0.118, 0.238, z * HAND_Z), WHEEL, 0.75));
    const curve = new THREE.CatmullRomCurve3([[0.118, 0.238], [0.139, 0.237], [0.151, 0.219], [0.142, 0.201], [0.116, 0.198]]
      .map(([x, y]) => vec(x, y, z * HAND_Z)));
    list.push([new THREE.TubeGeometry(curve, 12, 0.0068, 6), null, WHEEL],
              rod(vec(0.135, 0.238, z * HAND_Z), vec(0.15, 0.254, z * HAND_Z), WHEEL, 0.85)); // la cocotte
  }
  return mergeParts(list);
}

// le coureur. Rouleur : bande claire sur la poitrine, casque ajouré ; sprinteur : trapu, épaules et manches claires,
// casque profilé. `accent` : la deuxième couleur du maillot, lisible sur celle de l'équipe
function kitOf(team, accent, skin, sprinter) {
  const w = sprinter ? 1.16 : 1; // largeur d'épaules
  const torso = loft([[-0.03, 0.018, 0.022], [-0.021, 0.034, 0.038], [0.002, 0.04, 0.043], [0.022, 0.038, 0.041, -0.002],
    [0.026, 0.038, 0.041, -0.002], [0.055, 0.038, 0.041 * w, -0.007], [0.082, 0.04, 0.046 * w, -0.008], [0.1, 0.039, 0.05 * w, -0.006],
    [0.118, 0.035, 0.051 * w, -0.003], [0.134, 0.027, 0.043 * w], [0.146, 0.016, 0.022 * w, 0.002]], (ring, a) => {
    if (ring < 3) return SHORTS;
    if (ring === 3) return accent; // l'élastique du maillot
    if (sprinter) return ring >= 7 ? accent : Math.abs(Math.abs(a) - Math.PI / 2) < 0.5 ? SHORTS : team;
    return ring === 6 || ring === 7 ? accent : team;
  }, 16);
  const bib = [new THREE.BoxGeometry(0.004, 0.034, 0.042), at(-0.0455, 0.055, 0, 0.03), "#f8fafc"]; // le dossard, dans le dos
  const digits = [-1, 1].map((z) => [new THREE.BoxGeometry(0.004, 0.02, 0.007), at(-0.0465, 0.055, z * 0.008, 0.03), "#111827"]);
  const helmet = sprinter
    ? [[new THREE.SphereGeometry(0.045, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.54).scale(1.32, 0.95, 0.98), at(-0.012, 0.006, 0, 0.1), team],
       [new THREE.SphereGeometry(0.0455, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1.33, 0.96, 0.26), at(-0.012, 0.006, 0, 0.1), accent]]
    : [[new THREE.SphereGeometry(0.045, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.54).scale(1.14, 0.98, 0.98), at(-0.005, 0.006, 0, 0.1), team],
       ...[-0.5, 0, 0.5].map((tilt) => [new THREE.SphereGeometry(0.0462, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.4).scale(1.1, 0.99, 0.11)
         .rotateX(tilt), at(-0.005, 0.006, 0, 0.1), SHORTS])]; // les aérations
  const head = mergeParts([
    [new THREE.SphereGeometry(0.037, 16, 12).scale(1, 1.12, 0.9), null, skin],
    [new THREE.SphereGeometry(0.008, 8, 6), at(0.038, -0.009, 0), skin], // le nez
    [new THREE.SphereGeometry(0.0395, 14, 4, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.4, Math.PI * 0.15).scale(1.03, 1, 0.95), null, LENS],
    rod(vec(-0.006, -0.02), vec(-0.03, -0.056), skin, 2), // le cou
    ...helmet]);
  const sleeve = sprinter ? accent : team;
  return share({
    torso: mergeParts([[torso, null, null], bib, ...digits]),
    head,
    upperArm: loft([[-0.014, 0.01, 0.01], [-0.006, 0.019, 0.019], [0.012, 0.0205, 0.0205], [0.036, 0.018, 0.018], [0.04, 0.0185, 0.0185],
      [0.044, 0.0145, 0.0145], [ARM, 0.0135, 0.0135], [ARM + 0.008, 0.008, 0.008]], (ring) => (ring < 3 ? sleeve : ring === 3 ? team : skin), 10),
    foreArm: loft([[-0.01, 0.007, 0.007], [0, 0.0135, 0.0135], [0.02, 0.0145, 0.0145], [0.045, 0.0105, 0.0105], [0.049, 0.013, 0.013],
      [0.062, 0.016, 0.0145], [0.074, 0.013, 0.012], [0.08, 0.006, 0.006]], (ring) => (ring < 3 ? skin : GLOVE), 10),
    thigh: loft([[-0.02, 0.014, 0.014], [-0.01, 0.027, 0.024], [0.015, 0.031, 0.027], [0.05, 0.028, 0.025], [0.066, 0.025, 0.0235], [0.071, 0.0255, 0.024],
      [0.075, 0.022, 0.021], [THIGH - 0.008, 0.019, 0.0185], [THIGH + 0.006, 0.0165, 0.016], [THIGH + 0.014, 0.008, 0.008]],
    (ring) => (ring < 4 ? SHORTS : ring === 4 ? team : skin), 12),
    shin: loft([[-0.012, 0.009, 0.009], [-0.002, 0.0165, 0.016], [0.018, 0.0175, 0.017, 0.003], [0.038, 0.019, 0.017, 0.006], [0.058, 0.0145, 0.014, 0.003],
      [0.07, 0.012, 0.0115], [0.074, 0.0135, 0.013], [SHIN - 0.004, 0.012, 0.0115], [SHIN + 0.006, 0.008, 0.008]],
    (ring) => (ring < 5 ? skin : "#f8fafc"), 12), // le mollet à l'arrière, la chaussette blanche
    shoe: mergeParts([[new THREE.SphereGeometry(0.02, 12, 8).scale(1.75, 0.72, 0.78), at(0.004, 0.018, 0), accent],
                      [new THREE.BoxGeometry(0.058, 0.006, 0.024), at(0.004, 0.007, 0), SHORTS]]),
    frame: frameOf(team, accent),
  });
}

const kits = new Map(); // gardées pour toutes les courses : quelques équipes, jamais plus
function kitFor(team, sprinter, skin) {
  const key = `${team} ${sprinter} ${skin}`;
  if (!kits.has(key)) {
    const c = new THREE.Color(team), light = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b;
    kits.set(key, kitOf(team, light > 0.55 ? "#1e293b" : "#f8fafc", skin, sprinter));
  }
  return kits.get(key);
}
share(parts);

// le genou : à distance THIGH de la hanche et SHIN du pied, toujours vers l'avant
function knee(hip, foot) {
  const dx = foot[0] - hip[0], dy = foot[1] - hip[1];
  const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(THIGH - SHIN) + 1e-3), THIGH + SHIN - 1e-3);
  const a = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d), h = Math.sqrt(Math.max(THIGH * THIGH - a * a, 0));
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  return [hip[0] + a * ux - h * uy, hip[1] + a * uy + h * ux];
}

// le coude : à distance ARM de l'épaule et de la main, plié vers l'arrière, le bas et l'extérieur
function elbowOf(top, hand, side) {
  const along = hand.clone().sub(top), d = Math.min(along.length(), ARM * 2 - 1e-3);
  along.normalize();
  const out = vec(-0.5, -0.6, side * 0.55);
  out.addScaledVector(along, -out.dot(along)).normalize();
  return top.clone().addScaledVector(along, d / 2).addScaledVector(out, Math.sqrt(ARM * ARM - (d * d) / 4));
}

class RiderView {
  constructor(r, colors) {
    this.sprinter = r.name.endsWith("S");
    this.base = this.sprinter ? POSES.sprinteur : POSES.rouleur;
    this.pose = Object.fromEntries(Object.entries(this.base).map(([key, p]) => [key, [...p]]));
    const kit = kitFor(colors.fill[r.team], this.sprinter, SKINS[(r.team + (this.sprinter ? 2 : 0)) % SKINS.length]);
    this.skin = new THREE.MeshLambertMaterial({ vertexColors: true }); // la tenue et la peau : à lui, il peut rougir

    this.group = new THREE.Group(); // à la place du coureur sur la route, tourné vers l'arrivée
    this.slope = new THREE.Group(); // penché comme la route : vélo, coureur, ombre et anneaux suivent la pente
    this.group.add(this.slope);
    this.model = new THREE.Group(); // à l'échelle des coureurs
    this.model.scale.setScalar(RIDER_SCALE);
    this.slope.add(this.model);
    this.bike = new THREE.Group();
    this.body = new THREE.Group();
    this.model.add(this.bike, this.body);

    // le vélo : deux roues, le cadre (selle et guidon compris), le pédalier
    this.wheels = [-0.12, 0.12].map((x) => {
      const w = new THREE.Mesh(this.sprinter ? bikeParts.wheelS : bikeParts.wheelR, PAINTED);
      w.position.set(x, WHEEL_R + 0.012, 0);
      return w;
    });
    this.crankSet = new THREE.Mesh(bikeParts.cranks, PAINTED);
    this.crankSet.position.set(BB[0], BB[1], 0);
    this.bike.add(...this.wheels, new THREE.Mesh(kit.frame, PAINTED), this.crankSet);

    // le coureur : buste, tête (cou, casque et lunettes compris), bras et jambes articulés
    const piece = (geometry) => { const m = new THREE.Mesh(geometry, this.skin); this.body.add(m); return m; };
    this.torso = piece(kit.torso);
    this.head = piece(kit.head);
    this.arms = [-1, 1].map((side) => ({ side, upper: piece(kit.upperArm), fore: piece(kit.foreArm) }));
    this.legs = [-1, 1].map((side) => ({ side, thigh: piece(kit.thigh), shin: piece(kit.shin), shoe: piece(kit.shoe) }));
    this.model.traverse((o) => { o.castShadow = true; });

    // l'ombre, l'anneau (celui qui choisit ; rouge à terre), l'étiquette
    const shadow = new THREE.Mesh(parts.shadow, new THREE.MeshBasicMaterial({ color: "#000000", transparent: true,
                                                                                opacity: 0.25, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = LINE_LIFT * 2;
    this.slope.add(shadow);
    this.ring = new THREE.Mesh(parts.ring, new THREE.MeshBasicMaterial({ color: CURRENT_RING, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = LINE_LIFT * 3;
    this.slope.add(this.ring);
    const tag = document.createElement("div");
    tag.className = "rider3d";
    tag.textContent = r.name;
    tag.style.background = colors.fill[r.team];
    tag.style.color = colors.label[r.team];
    this.tag = tag;
    this.label = new CSS2DObject(tag);
    this.label.position.set(0, 0.42 * RIDER_SCALE + 0.12, 0);
    this.group.add(this.label);

    // aspiration : la poche d'air derrière celui qui protège, les traits de vitesse de celui qui est aspiré
    this.wake = new THREE.Mesh(parts.wake, new THREE.MeshBasicMaterial({ color: "#e0f2fe", transparent: true,
      opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.model.add(this.wake);
    const speed = new THREE.BufferGeometry();
    speed.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6 * 6), 3));
    this.speed = new THREE.LineSegments(speed, new THREE.LineBasicMaterial({ color: "#f0f9ff", transparent: true, opacity: 0.8 }));
    this.speed.frustumCulled = false;
    this.model.add(this.speed);
    // chute : un petit nuage de poussière
    const dust = new THREE.BufferGeometry();
    dust.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DUST_BITS * 3), 3));
    this.dust = new THREE.Points(dust, new THREE.PointsMaterial({ color: DUST, size: 0.075, transparent: true,
                                                                  opacity: 0.7, depthWrite: false }));
    this.dust.frustumCulled = false;
    this.model.add(this.dust);
    // fatigue : un halo rouge autour du coureur et un anneau rouge qui s'élargit au sol
    this.halo = new THREE.Mesh(parts.halo, new THREE.MeshBasicMaterial({ color: TIRED, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.position.y = 0.2;
    this.model.add(this.halo);
    this.pulse = new THREE.Mesh(parts.ring, new THREE.MeshBasicMaterial({ color: TIRED, transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide }));
    this.pulse.rotation.x = -Math.PI / 2;
    this.pulse.position.y = LINE_LIFT * 4;
    this.slope.add(this.pulse);

    // montée : des gouttes de sueur perlent du visage et tombent
    this.sweat = Array.from({ length: SWEAT_DROPS }, (_, i) => {
      const drop = new THREE.Mesh(parts.drop, new THREE.MeshBasicMaterial({ color: SWEAT, transparent: true,
                                                                            opacity: 0.9, depthWrite: false }));
      // une goutte sur deux part d'une tempe (côté gauche ou droit), les autres de la nuque ; jamais du visage
      drop.userData = { phase: rnd(i * 13 + r.team), side: i % 2 ? 1 : -1, nape: i % 3 === 2,
                        speed: 0.9 + rnd(i * 3 + r.name.length) * 0.5, jitter: rnd(i * 7) };
      this.model.add(drop);
      return drop;
    });

    this.crank = rnd(r.name.length + r.team) * Math.PI * 2;
    this.wheel = 0;
    this.last = null;
  }

  // une image : place, posture, pédalage ; `draft` : aspiré en ce moment ; `wake` : il protège quelqu'un
  place(road, p, lane, { current, crashed, draft, wake, tired, t, dt }) {
    road.point(p, lane, this.group.position);
    const a = road.point(p - 0.25, lane), b = road.point(p + 0.25, lane);
    this.group.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
    // la pente de la route : le vélo monte le nez en l'air, descend le nez en bas (roues posées sur la route)
    this.slope.rotation.z = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
    const moved = this.last ? this.last.distanceTo(this.group.position) : 0;
    this.last = (this.last || new THREE.Vector3()).copy(this.group.position);
    const moving = moved > 1e-4 && !crashed;
    const square = road.squares[Math.min(Math.max(Math.round(p), 0), road.squares.length - 1)];
    // en danseuse dans les montées, écrasé sur le guidon dans les descentes, même à l'arrêt (on voit le relief)
    const target = square.kind === "A" ? POSES.danseuse : square.kind === "D" ? POSES.descente : this.base;
    const k = Math.min(1, dt * 6); // la posture change en douceur
    for (const key of ["hip", "shoulder", "head", "hands"]) {
      this.pose[key][0] = lerp(this.pose[key][0], target[key][0], k);
      this.pose[key][1] = lerp(this.pose[key][1], target[key][1], k);
    }
    const travel = moved / RIDER_SCALE;
    if (moving && square.kind !== "D") this.crank -= travel * CADENCE; // en descente : roue libre
    else if (square.kind === "D") { // pédales à plat pour la descente
      const level = Math.round(this.crank / Math.PI) * Math.PI;
      this.crank = lerp(this.crank, level, k);
    }
    if (moving) this.wheel -= travel / WHEEL_R;
    this.wheels.forEach((w) => { w.rotation.z = this.wheel; });
    this.crankSet.rotation.z = this.crank;
    // en danseuse, le vélo se balance d'un côté à l'autre au rythme des pédales
    const rock = moving && square.kind === "A" ? Math.sin(this.crank) * 0.12 : 0;
    this.pose3d(rock);

    this.fall(crashed, t);
    this.perspire(square.kind === "A" && !crashed, t);
    this.ring.visible = current || crashed;
    this.ring.material.color.set(crashed ? CRASH_MARK : CURRENT_RING);
    this.tag.classList.toggle("crashed", crashed);
    this.wake.visible = !!wake;
    this.wake.material.opacity = 0.16 + 0.08 * Math.sin(t * 8);
    this.speed.visible = !!draft;
    if (draft) this.speedLines(t);
    this.tire(!!tired, t);
  }

  // il va prendre une carte Fatigue : le coureur vire au rouge, halo et anneau rouges qui pulsent
  tire(tired, t) {
    const beat = 0.5 + 0.5 * Math.sin(t * 5);
    this.skin.color.set("#ffffff");
    this.skin.emissive.set("#000000");
    if (tired) {
      this.skin.color.lerp(TIRED_COLOR, 0.35 + 0.25 * beat);
      this.skin.emissive.copy(TIRED_COLOR).multiplyScalar(0.3 + 0.25 * beat);
    }
    this.halo.visible = this.pulse.visible = tired;
    this.tag.classList.toggle("tired", tired);
    if (!tired) return;
    this.halo.material.opacity = 0.12 + 0.14 * beat;
    this.halo.scale.setScalar(0.95 + 0.12 * beat);
    const wave = (t * 0.8) % 1; // l'anneau part du coureur et s'efface en s'élargissant
    this.pulse.scale.setScalar(1 + wave * 1.6);
    this.pulse.material.opacity = 0.7 * (1 - wave);
  }

  // le corps dans la posture du moment
  pose3d(rock) {
    const { hip, shoulder, head, hands } = this.pose;
    this.bike.rotation.x = rock;
    this.body.rotation.x = rock;
    const from = vec(...hip), to = vec(...shoulder);
    aim(this.torso, from, to);
    this.torso.scale.y = from.distanceTo(to) / 0.134; // la longueur du buste dessiné, des hanches aux épaules
    // la tête au bout du buste, un peu au-dessus, le regard vers la route devant
    this.head.position.set(shoulder[0] + head[0], shoulder[1] + head[1], 0);
    this.head.rotation.z = -0.12;
    for (const { side, upper, fore } of this.arms) {
      const top = vec(shoulder[0] - 0.006, shoulder[1] - 0.012, side * SHOULDER_Z * (this.sprinter ? 1.14 : 1));
      const hand = vec(hands[0], hands[1], side * HAND_Z), elbow = elbowOf(top, hand, side);
      aim(upper, top, elbow);
      aim(fore, elbow, hand);
    }
    for (const { side, thigh, shin, shoe } of this.legs) {
      const angle = this.crank + (side > 0 ? 0 : Math.PI);
      const pedal = [BB[0] + Math.cos(angle) * CRANK, BB[1] + Math.sin(angle) * CRANK];
      const ankle = [pedal[0] + ANKLE[0], pedal[1] + ANKLE[1]], kn = knee(hip, ankle);
      const mid = vec(kn[0], kn[1], side * (HIP_Z + 0.007));
      aim(thigh, vec(hip[0], hip[1], side * HIP_Z), mid);
      aim(shin, mid, vec(ankle[0], ankle[1], side * FOOT_Z));
      shoe.position.set(pedal[0], pedal[1], side * FOOT_Z);
    }
  }

  // en montée : chaque goutte part du visage (front, tempes), glisse un peu puis tombe vers la route, et recommence
  perspire(on, t) {
    for (const drop of this.sweat) {
      drop.visible = on;
      if (!on) continue;
      const { phase, side, speed, nape, jitter } = drop.userData;
      const life = (t * speed + phase) % 1;
      const head = this.head.position;
      // sous le bord du casque : sur la tempe (le côté de la tête) ou dans la nuque (derrière), puis le long du cou
      const start = nape ? [head.x - 0.04, head.y - 0.005, side * 0.012 * jitter]
        : [head.x - 0.005 - 0.01 * jitter, head.y + 0.002, side * 0.043];
      const slide = nape ? [-0.008, -0.04, 0] : [-0.006, -0.042, side * -0.004]; // glisse vers le bas du cou
      if (life < 0.3) { // elle perle et glisse sur la peau
        const f = life / 0.3;
        drop.position.set(start[0] + slide[0] * f, start[1] + slide[1] * f, start[2] + slide[2] * f);
      } else { // elle se détache et tombe (accélérée), en reculant un peu avec la vitesse
        const f = (life - 0.3) / 0.7, y0 = start[1] + slide[1];
        drop.position.set(start[0] + slide[0] - 0.05 * f, y0 - (y0 - 0.05) * f * f, (start[2] + slide[2]) * (1 + 0.6 * f));
      }
      drop.material.opacity = life > 0.9 ? (1 - life) * 9 : 0.9;
    }
  }

  // à terre : le vélo couché sur un côté de la route, le coureur sur l'autre, la poussière qui retombe
  fall(crashed, t) {
    this.bike.position.set(crashed ? 0.08 : 0, crashed ? 0.012 : 0, crashed ? 0.21 : 0);
    if (crashed) this.bike.rotation.set(-Math.PI / 2, 0, 0.35);
    else this.bike.rotation.set(this.bike.rotation.x, 0, 0);
    this.body.position.set(crashed ? -0.05 : 0, crashed ? 0.04 : 0, crashed ? -0.2 : 0);
    if (crashed) this.body.rotation.set(Math.PI / 2, 0, -0.9); // allongé sur le flanc, à côté de son vélo
    else this.body.rotation.set(this.body.rotation.x, 0, 0);
    this.dust.visible = crashed;
    if (!crashed) return;
    const pos = this.dust.geometry.attributes.position;
    for (let i = 0; i < DUST_BITS; i++) {
      const life = (t * 0.4 + rnd(i * 7)) % 1, a = rnd(i * 3) * Math.PI * 2, r = 0.08 + life * (0.22 + rnd(i) * 0.14);
      pos.setXYZ(i, Math.cos(a) * r, 0.03 + Math.sin(Math.PI * life) * (0.12 + rnd(i * 5) * 0.12), Math.sin(a) * r);
    }
    pos.needsUpdate = true;
    this.dust.material.opacity = 0.55 + 0.2 * Math.sin(t * 2);
  }

  // l'aspiré : des traits de vitesse qui filent derrière lui
  speedLines(t) {
    const pos = this.speed.geometry.attributes.position;
    for (let i = 0; i < 6; i++) {
      const f = (t * 2.2 + i / 6) % 1, y = 0.08 + (i % 3) * 0.09, z = (i < 3 ? -1 : 1) * (0.07 + (i % 2) * 0.03);
      pos.setXYZ(2 * i, -0.15 - f * 0.35, y, z);
      pos.setXYZ(2 * i + 1, -0.32 - f * 0.35, y, z);
    }
    pos.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ la météo
// Pluie : un nuage sombre au-dessus de la zone, des gouttes en traits qui tombent en biais, des éclaboussures
// qui s'élargissent sur la route et une route mouillée qui brille. Vent : des rafales en rubans ondulants qui
// filent dans le sens du vent, et une manche à air au bord de la
// route, tourné dans le sens du vent (dans le dos, de face ou de travers).

const RAIN_PER_SQUARE = 70; // gouttes par case : plus nombreuses mais plus fines
const RAIN_TOP = 5; // hauteur des nuages, d'où tombent les gouttes, en cases
const RAIN_STREAK = 0.14; // longueur d'une goutte
const RAIN_SLANT = 0.08; // biais des gouttes (un peu de vent)
const RAIN_OPACITY = 0.45; // des gouttes légères, à peine visibles une à une
const SPLASH_PER_SQUARE = 10;
const WET_COLOR = "#1d3b5c";
const CLOUD_COLOR = "#5d6b80";
const GUST_PER_SQUARE = 5; // rubans de vent par case
const GUST_POINTS = 12; // points le long d'un ruban
const SOCK_POLE = 1.5, SOCK_LENGTH = 0.85, SOCK_MOUTH = 0.13, SOCK_TIP = 0.06; // la manche à air, en cases
const SOCK_STRIPES = 5; // bandes rouges et blanches


class WeatherView {
  constructor(road, zones, colors) {
    this.road = road;
    this.colors = colors;
    this.group = new THREE.Group();
    this.items = [];
    const fx = colors.effects;
    zones.forEach((zone, k) => {
      const start = zone.start, end = Math.min(zone.end, road.squares.length);
      if (start >= end) return;
      if (zone.effect === fx.rain) this.rain(start, end, k);
      else if (zone.effect === fx.tailwind || zone.effect === fx.headwind) {
        this.wind(start, end, k, zone.effect === fx.tailwind ? 1 : -1, colors.wind[zone.effect]);
      } else if (zone.effect === fx.crosswind) this.crosswind(start, end, k, colors.wind[zone.effect]);
      else if (zone.effect === fx.sunny) this.sun(start, end);
    });
  }

  // ---------------------------------------------------------------- pluie

  rain(start, end, k) {
    const road = this.road, length = end - start;
    const rain = new THREE.Color(this.colors.rain), sky = new THREE.Color(SKY);
    // route mouillée : un voile sombre et brillant posé sur les cases de la zone
    const wet = road.topGeometry(start, end, LINE_LIFT * 1.5);
    this.group.add(new THREE.Mesh(wet, new THREE.MeshPhongMaterial({
      color: WET_COLOR, transparent: true, opacity: 0.42, shininess: 90, specular: 0x9fb4cc, depthWrite: false,
      side: THREE.DoubleSide })));
    // le nuage : des boules grises aplaties le long de la zone, qui ondulent doucement
    const cloud = new THREE.Group();
    const puff = new THREE.SphereGeometry(0.55, 14, 10);
    const grey = new THREE.MeshLambertMaterial({ color: CLOUD_COLOR, transparent: true, opacity: 0.88 });
    const puffs = Math.max(3, Math.round(length * 1.4));
    for (let i = 0; i < puffs; i++) {
      const p = start + ((i + 0.5) / puffs) * length;
      const at = road.point(p, 0.5 + (rnd(i + k) - 0.5) * 1.6);
      const m = new THREE.Mesh(puff, grey);
      m.position.set(at.x, at.y + RAIN_TOP + 0.3 + rnd(i * 3 + k) * 0.4, at.z);
      m.scale.set(1.2 + rnd(i * 7) * 0.7, 0.5 + rnd(i * 5) * 0.2, 1.1 + rnd(i * 11) * 0.6);
      m.userData.base = m.position.y;
      m.userData.phase = rnd(i * 13) * 6;
      cloud.add(m);
    }
    this.group.add(cloud);
    // les gouttes : un trait chacune, pâle en haut (il se fond dans le ciel), net en bas
    const count = Math.round(RAIN_PER_SQUARE * length);
    const drops = Array.from({ length: count }, (_, d) => {
      const base = road.point(start + rnd(d + k * 1000) * length, -0.5 + rnd(d * 2 + 7) * 3);
      return { base, phase: rnd(d * 3 + 1), speed: 0.9 + rnd(d * 5) * 0.5 };
    });
    const positions = new Float32Array(count * 6), tint = new Float32Array(count * 6);
    const top = sky.clone().lerp(rain, 0.25);
    for (let i = 0; i < count; i++) {
      tint.set([top.r, top.g, top.b, rain.r, rain.g, rain.b], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true,
                                                                          opacity: RAIN_OPACITY, depthWrite: false }));
    lines.frustumCulled = false;
    this.group.add(lines);
    // les éclaboussures : des anneaux qui s'élargissent et s'effacent dans la couleur de la route
    const splashes = Math.round(SPLASH_PER_SQUARE * length);
    const ring = new THREE.RingGeometry(0.025, 0.033, 16); // des éclaboussures fines
    ring.rotateX(-Math.PI / 2);
    const rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85,
                                                                              depthWrite: false }), splashes);
    rings.frustumCulled = false;
    const spots = Array.from({ length: splashes }, (_, d) => ({
      at: road.point(start + rnd(d * 17 + k) * length, -0.1 + rnd(d * 19) * 2.2), phase: rnd(d * 23) }));
    this.group.add(rings);
    const roadColor = new THREE.Color(WET_COLOR), color = new THREE.Color(), dummy = new THREE.Object3D();
    this.items.push((t) => {
      const pos = g.attributes.position;
      drops.forEach((d, i) => {
        const f = (t * d.speed * 1.4 + d.phase) % 1; // 0 = en haut, 1 = sur la route
        const h = RAIN_TOP * (1 - f), drift = h * RAIN_SLANT;
        pos.setXYZ(2 * i, d.base.x - drift - RAIN_STREAK * RAIN_SLANT, d.base.y + h + RAIN_STREAK, d.base.z + drift * 0.4);
        pos.setXYZ(2 * i + 1, d.base.x - drift, d.base.y + h, d.base.z + drift * 0.4);
      });
      pos.needsUpdate = true;
      spots.forEach((s, i) => {
        const age = (t * 1.7 + s.phase) % 1;
        dummy.position.set(s.at.x, s.at.y + LINE_LIFT * 3, s.at.z);
        dummy.scale.setScalar(0.4 + age * 2.6);
        dummy.updateMatrix();
        rings.setMatrixAt(i, dummy.matrix);
        rings.setColorAt(i, color.copy(rain).lerp(roadColor, age));
      });
      rings.instanceMatrix.needsUpdate = true;
      if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
      cloud.children.forEach((m) => { m.position.y = m.userData.base + Math.sin(t * 0.6 + m.userData.phase) * 0.05; });
    });
  }

  // ---------------------------------------------------------------- vent

  // des rubans : chaque ruban va de `tail` à `head` (fonction de son âge 0..1) et ondule ; il naît et s'efface
  gusts(count, color, place) {
    const g = new THREE.BufferGeometry();
    const n = count * (GUST_POINTS - 1) * 2;
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 4), 4)); // la 4e valeur : l'opacité
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true,
                                                                          opacity: 0.9, depthWrite: false }));
    lines.frustumCulled = false;
    this.group.add(lines);
    const c = new THREE.Color(color), a = new THREE.Vector3(), b = new THREE.Vector3();
    const streaks = Array.from({ length: count }, (_, d) => ({
      phase: rnd(d * 31), speed: 0.28 + rnd(d * 37) * 0.22, h: 0.12 + rnd(d * 41) * 0.75,
      lane: rnd(d * 43), wob: rnd(d * 47) * 6, len: 0.8 + rnd(d * 53) * 0.9 }));
    return (t) => {
      const pos = g.attributes.position, col = g.attributes.color;
      let v = 0;
      for (const s of streaks) {
        const life = (t * s.speed + s.phase) % 1, glow = Math.sin(Math.PI * life);
        for (let k = 0; k < GUST_POINTS - 1; k++) {
          for (const [u, out] of [[k / (GUST_POINTS - 1), a], [(k + 1) / (GUST_POINTS - 1), b]]) {
            place(s, life, u, t, out);
            out.y += s.h + Math.sin(u * 5 + t * 3 + s.wob) * 0.06;
          }
          pos.setXYZ(v, a.x, a.y, a.z);
          pos.setXYZ(v + 1, b.x, b.y, b.z);
          col.setXYZW(v, c.r, c.g, c.b, glow * (k / (GUST_POINTS - 1)));
          col.setXYZW(v + 1, c.r, c.g, c.b, glow * ((k + 1) / (GUST_POINTS - 1)));
          v += 2;
        }
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    };
  }

  // une manche à air au bord de la route : un mât, un anneau, et la manche rayée rouge et blanc, gonflée,
  // tournée dans le sens du vent (`dir` : vecteur au sol) ; elle ondule et se balance un peu
  windsock(p, lane, dir) {
    const foot = this.road.point(p, lane);
    foot.y = this.road.terrain ? this.road.terrain.at(foot.x, foot.z) : foot.y; // le mât est planté dans l'herbe
    const metal = new THREE.MeshLambertMaterial({ color: "#e5e7eb" });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, SOCK_POLE, 8), metal);
    pole.position.set(foot.x, foot.y + SOCK_POLE / 2, foot.z);
    pole.castShadow = true;
    this.group.add(pole);
    const sock = new THREE.Group(); // +x = le sens du vent, l'origine en haut du mât
    sock.position.set(foot.x, foot.y + SOCK_POLE, foot.z);
    sock.rotation.y = Math.atan2(-dir.z, dir.x);
    this.group.add(sock);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(SOCK_MOUTH, 0.012, 6, 20), metal); // l'anneau de l'entrée
    ring.rotation.y = Math.PI / 2;
    ring.position.x = 0.02;
    sock.add(ring);
    // la manche : un cône ouvert couché le long de +x, large à l'entrée, étroit au bout
    const cone = new THREE.CylinderGeometry(SOCK_TIP, SOCK_MOUTH, SOCK_LENGTH, 18, 10, true);
    cone.rotateZ(-Math.PI / 2); // le haut du cylindre (le bout étroit) part vers +x
    cone.translate(SOCK_LENGTH / 2 + 0.02, 0, 0);
    const rest = cone.attributes.position.array.slice();
    const tint = new Float32Array(cone.attributes.position.count * 3), c = new THREE.Color();
    for (let i = 0; i < cone.attributes.position.count; i++) {
      const f = (rest[3 * i] - 0.02) / SOCK_LENGTH; // 0 à l'entrée, 1 au bout
      c.set(Math.min(Math.floor(f * SOCK_STRIPES), SOCK_STRIPES - 1) % 2 ? "#f8fafc" : "#ef4444");
      tint.set([c.r, c.g, c.b], i * 3);
    }
    cone.setAttribute("color", new THREE.BufferAttribute(tint, 3));
    const mesh = new THREE.Mesh(cone, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.castShadow = true;
    sock.add(mesh);
    return (t) => {
      const pos = cone.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = rest[3 * i], y = rest[3 * i + 1], z = rest[3 * i + 2];
        const f = Math.max(0, (x - 0.02) / SOCK_LENGTH); // le bout bouge plus que l'entrée
        const sway = Math.sin(t * 2.3) * 0.05 * f * f + Math.sin(t * 7 + f * 6) * 0.015 * f;
        const droop = -0.06 * f * f + Math.sin(t * 3.1 + f * 4) * 0.02 * f;
        const breathe = 1 + Math.sin(t * 9 - f * 8) * 0.06 * f; // la toile se gonfle par vagues
        pos.setXYZ(i, x, y * breathe + droop, z * breathe + sway);
      }
      pos.needsUpdate = true;
      cone.computeVertexNormals();
      sock.rotation.z = Math.sin(t * 1.7) * 0.04; // tout l'ensemble se balance un peu au bout du mât
    };
  }

  wind(start, end, k, dir, color) {
    const road = this.road, length = end - start, lanes = road.squares[start].lanes;
    // le long de la route : de l'arrière vers l'avant (vent dans le dos) ou l'inverse (vent de face)
    const along = (s, life, u, t, out) => {
      const span = length + s.len;
      const head = dir > 0 ? start + life * span : end - life * span;
      const p = head - dir * s.len * (1 - u);
      const lane = -1 + s.lane * (lanes + 2) + Math.sin(u * 3 + t * 1.5 + s.wob) * 0.12;
      return road.point(Math.min(Math.max(p, start), end), lane, out);
    };
    const gusts = this.gusts(Math.round(GUST_PER_SQUARE * length), color, along);
    const a = road.point(start + 0.5, 0), b = road.point(start + 1.5, 0);
    const tangent = b.sub(a).setY(0).normalize().multiplyScalar(dir);
    const sock = this.windsock(start + 0.5, -1.4, tangent);
    this.items.push((t) => { gusts(t); sock(t); });
  }

  crosswind(start, end, k, color) {
    const road = this.road, length = end - start, lanes = road.squares[start].lanes;
    const far = lanes + 2.5, near = -2.5; // de la gauche de la route vers la droite
    const across = (s, life, u, t, out) => {
      const p = start + s.lane * length + Math.sin(u * 3 + t * 1.2 + s.wob) * 0.12;
      const head = far - life * (far - near + s.len);
      const lane = Math.min(Math.max(head + s.len * (1 - u), near), far);
      return road.point(Math.min(Math.max(p, start), end), lane, out);
    };
    const gusts = this.gusts(Math.round(GUST_PER_SQUARE * length), color, across);
    const mid = start + Math.min(0.5, length / 2);
    const left = road.point(mid, lanes), right = road.point(mid, 0);
    const sock = this.windsock(mid, lanes + 0.6, right.sub(left).setY(0).normalize());
    this.items.push((t) => { gusts(t); sock(t); });
  }

  // ---------------------------------------------------------------- soleil

  sun(start, end) {
    const at = this.road.point((start + end) / 2, 3.2);
    const sun = new THREE.Group();
    sun.position.set(at.x, at.y + 1.1, at.z);
    const material = new THREE.MeshBasicMaterial({ color: this.colors.sun });
    sun.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), material));
    const rays = new THREE.Group();
    for (let r = 0; r < 8; r++) {
      const ray = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.035), material);
      const a = (r * Math.PI) / 4;
      ray.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0);
      ray.rotation.z = a;
      rays.add(ray);
    }
    sun.add(rays);
    this.group.add(sun);
    this.items.push((t, camera) => {
      sun.quaternion.copy(camera.quaternion); // toujours face à la caméra
      rays.rotation.z = t * 0.8;
    });
  }

  update(t, camera) {
    for (const item of this.items) item(t, camera);
  }
}

// ------------------------------------------------------------------ la vue

// `wholePlace` : la vue d'ensemble montre tout le lieu (toute l'île), pas seulement le parcours (l'aperçu du salon)
export function createBoard3D(container, colors, { wholePlace = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.append(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.className = "board3d-labels";
  container.append(labels.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  const camera = new THREE.PerspectiveCamera(40, 2, 0.05, 400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47; // jamais sous le sol
  controls.minDistance = 1.5;
  controls.maxDistance = 120;
  controls.screenSpacePanning = false; // on se déplace sur le sol, pas vers le ciel
  // clic gauche = déplacer la caméra, clic molette (ou droit) = changer d'angle, molette = zoom ;
  // au doigt : un doigt déplace, deux doigts zooment et tournent
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  // le clic molette ne lance pas le défilement automatique du navigateur, et le clic droit pas son menu
  renderer.domElement.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });
  renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());

  const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x2a4a35, 1.6);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffffff, 1.8);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  scene.add(sunLight, sunLight.target);

  let road = null, roadGroup = null, ground = null, weather = null, weatherKey = "", sceneId = null, dome = null;
  let spotsGroup = null, spotsKey = "[]"; // Grand Tour : les cases à points
  const riders = new Map();
  let move = null; // changement de cadrage en cours : {from, to, start}
  let follow = ""; // "" (tout le parcours), "peloton" ou "tete"
  let lastFollowKey = "";
  let handled = false; // le joueur a bougé la caméra lui-même (souris, ＋/－, ⟲ ⟳)
  let lastDraw = 0;

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    labels.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!road || handled) return;
    if (follow) lastFollowKey = ""; // un groupe suivi : recadré à la prochaine image, avec les bonnes proportions
    else frameView("", [], true); // la vue d'ensemble suit la taille du cadre
  }
  new ResizeObserver(resize).observe(container);

  // retire un groupe de la scène, sa mémoire graphique, et de la page ses étiquettes (CSS2DRenderer ne les enlève pas tout seul)
  function drop(group) {
    scene.remove(group);
    group.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); });
    dispose(group);
  }

  function setScene(data, id) {
    if (id === sceneId) return;
    sceneId = id;
    if (roadGroup) drop(roadGroup);
    if (ground) drop(ground);
    for (const r of riders.values()) drop(r.group);
    riders.clear();
    if (weather) drop(weather.group);
    weather = null; weatherKey = "";
    if (spotsGroup) drop(spotsGroup);
    spotsGroup = null; spotsKey = "[]";
    road = new Road(data);
    roadGroup = road.build();
    scene.add(roadGroup);
    // numéros de case (tous les 5) et l'arrivée
    for (let s = 0; s < data.n; s += NUMBER_EVERY) addTag(String(s), s, -1.1, "num3d");
    addTag("ARRIVÉE", data.n, 1, "finish3d", road.finish ? ARCH_HEIGHT + 0.75 : 0.7);
    addTag("DÉPART", data.start, 1, "finish3d", 0.7);
    const box = road.bounds(), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const plain = grassTexture().clone(); // la plaine, au-delà du talus : la même pelouse
    plain.repeat.set((size.x + 120) / GRASS_TILE, (size.z + 120) / GRASS_TILE);
    plain.needsUpdate = true;
    ground = new THREE.Mesh(new THREE.PlaneGeometry(size.x + 120, size.z + 120),
                            new THREE.MeshLambertMaterial({ color: greensOf(road.place).low, map: plain }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(center.x, road.terrain.low - 0.01, center.z);
    ground.receiveShadow = true;
    ground.visible = !(road.place && road.place.coast); // une île : la mer à la place de la plaine
    scene.add(ground);
    const reach = Math.max(size.x, size.z) / 2 + 4;
    light((road.place && road.place.def.ambiance) || DAY, center, reach);
    lastFollowKey = "";
    handled = false;
    frameView(follow, [], true);
  }

  // la lumière du plein jour, ou l'ambiance d'un lieu (lieux.js : un coucher de soleil…) : ciel, soleil, brume
  function light(mood, center, reach) {
    const dir = mood.sunDir; // d'où vient le soleil (en portées du parcours)
    sunLight.position.set(center.x + dir[0] * reach, dir[1] * reach, center.z + dir[2] * reach);
    sunLight.target.position.copy(center);
    sunLight.color.set(mood.sun);
    sunLight.intensity = mood.sunIntensity;
    const far = Math.hypot(...dir) * reach * 2.5;
    Object.assign(sunLight.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far });
    sunLight.shadow.camera.updateProjectionMatrix();
    hemi.color.set(mood.hemiSky);
    hemi.groundColor.set(mood.hemiGround);
    hemi.intensity = mood.hemi;
    if (scene.background && scene.background.isTexture) scene.background.dispose();
    scene.background = mood.dome ? new THREE.Color(mood.fog) : skyTexture(mood.sky);
    scene.fog = new THREE.Fog(mood.fog, reach * (mood.dome ? 2.6 : 4), reach * 9);
    if (dome) { scene.remove(dome); dispose(dome); dome = null; }
    if (mood.dome) scene.add(dome = skyDome(mood));
  }

  function addTag(text, s, lane, cls, height = 0.05) {
    const div = document.createElement("div");
    div.className = cls;
    div.textContent = text;
    const tag = new CSS2DObject(div);
    road.point(s, lane, tag.position);
    tag.position.y += height;
    roadGroup.add(tag);
  }

  // le cadrage : tout le parcours, ou un groupe suivi ; la caméra garde l'angle choisi par le joueur
  // la boîte qui contient tous les coureurs (un peu de marge autour, et leur hauteur)
  // vue course : tous les coureurs, et la route sur les 5 prochaines cases devant le premier
  function ridersBox(list) {
    const box = new THREE.Box3(), at = new THREE.Vector3();
    const add = (p, lane) => {
      road.point(p, lane, at);
      box.expandByPoint(at);
      box.expandByPoint(at.clone().setY(at.y + 0.8));
    };
    for (const r of list) add(r.p, r.lane);
    const front = Math.max(...list.map((r) => r.p)), last = road.squares.length - 1;
    for (let p = Math.ceil(front); p <= Math.min(front + RACE_VIEW_AHEAD, last); p++) {
      add(p, 0);
      add(p, road.squares[Math.min(p, last)].lanes - 1);
    }
    return box.expandByScalar(0.9);
  }

  function target(which, list) {
    if (!which || !list.length) return null;
    if (which === "course") return ridersBox(list).getCenter(new THREE.Vector3());
    const sorted = list.slice().sort((a, b) => b.p - a.p);
    const groups = [];
    for (const r of sorted) {
      const g = groups[groups.length - 1];
      if (g && Math.round(g[g.length - 1].p) - Math.round(r.p) <= 1) g.push(r); else groups.push([r]);
    }
    const group = which === "tete" ? groups[0] : groups.reduce((best, g) => (g.length > best.length ? g : best));
    const mid = (group[0].p + group[group.length - 1].p) / 2;
    return road.point(mid, 0.5);
  }

  function frameView(which, list, instant = false) {
    if (!road) return;
    follow = which || "";
    const box = road.bounds();
    if (wholePlace && road.place && road.place.def.coast) { // toute l'île dans le cadre, à la hauteur de la route
      const y = box.min.y, p = new THREE.Vector3();
      for (const [x, z] of road.place.def.coast) box.expandByPoint(p.set(x, y, -z));
    }
    const offset = camera.position.clone().sub(controls.target);
    let center, distance;
    const followed = target(follow, list);
    if (followed) {
      center = followed;
      distance = FOLLOW_DISTANCE;
    } else {
      center = box.getCenter(new THREE.Vector3());
    }
    if (instant || offset.lengthSq() < 1e-6) offset.set(0, 1.1, 1); // de face, vu d'en haut à 48°
    if (!followed) distance = fitDistance(box, center, offset);
    // vue course : tous dans le cadre avec la route devant, au plus près (jamais plus près qu'un zoom de suivi)
    else if (follow === "course") distance = Math.max(fitDistance(ridersBox(list), center, offset), FOLLOW_DISTANCE * 0.8);
    offset.setLength(distance);
    const to = { target: center, position: center.clone().add(offset) };
    if (instant) {
      controls.target.copy(to.target);
      camera.position.copy(to.position);
      move = null;
    } else {
      move = { from: { target: controls.target.clone(), position: camera.position.clone() }, to,
               start: performance.now() };
    }
  }

  // tout le parcours dans le cadre : on place une caméra d'essai et on ajuste sa distance jusqu'à ce que les
  // coins du parcours touchent presque les bords de l'image
  function fitDistance(box, center, direction) {
    const probe = camera.clone(), corner = new THREE.Vector3(), dir = direction.clone().normalize();
    let distance = box.getSize(new THREE.Vector3()).length();
    for (let i = 0; i < 5; i++) {
      probe.position.copy(center).addScaledVector(dir, distance);
      probe.lookAt(center);
      probe.updateMatrixWorld();
      let extent = 0;
      for (let k = 0; k < 8; k++) {
        corner.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
        corner.project(probe);
        extent = Math.max(extent, Math.abs(corner.x), Math.abs(corner.y));
      }
      distance *= extent / FIT_MARGIN;
    }
    return Math.max(distance, 4);
  }

  // une image : coureurs à leur place (ou en route pendant une animation), météo, cadrage
  // `list` : les coureurs à dessiner (en route pendant une animation) ; `rest` : leurs places au repos, que suit
  // la caméra d'un zoom peloton ou tête de course ; `follow` : la caméra choisie ("", "peloton" ou "tete")
  function draw({ list, rest, follow: which = follow, current, zones, spots = [], t, animate }) {
    if (!road) return;
    if (which !== follow) { // autre caméra choisie (même pendant le podium) : on recadre
      lastFollowKey = "";
      if (!which) frameView("", rest); else follow = which;
    }
    const now = performance.now(), dt = lastDraw ? Math.min((now - lastDraw) / 1000, 0.1) : 0;
    lastDraw = now;
    // aspiration : celui qui protège un coureur aspiré est le plus proche devant lui
    const protectors = new Set();
    for (const d of list.filter((r) => r.draft)) {
      const ahead = list.filter((r) => !r.draft && r.p > d.p).sort((x, y) => x.p - y.p)[0];
      if (ahead) protectors.add(ahead.name);
    }
    const seen = new Set();
    for (const r of list) {
      let view = riders.get(r.name);
      if (!view) {
        view = new RiderView(r, colors);
        riders.set(r.name, view);
        scene.add(view.group);
      }
      view.place(road, r.p, r.lane, { current: r.name === current, crashed: r.crashed, draft: r.draft, tired: r.tired,
                                      wake: protectors.has(r.name), t, dt });
      seen.add(r.name);
    }
    for (const [name, view] of riders) {
      if (!seen.has(name)) { drop(view.group); riders.delete(name); }
    }
    const key = JSON.stringify(zones);
    if (key !== weatherKey) {
      if (weather) drop(weather.group);
      weather = zones.length ? new WeatherView(road, zones, colors) : null;
      if (weather) scene.add(weather.group);
      weatherKey = key;
    }
    if (weather) weather.update(animate ? t : 0, camera);
    const newSpots = JSON.stringify(spots);
    if (newSpots !== spotsKey) {
      if (spotsGroup) drop(spotsGroup);
      spotsGroup = spots.length ? spotsView(road, spots) : null;
      if (spotsGroup) scene.add(spotsGroup);
      spotsKey = newSpots;
    }
    // suivi d'un groupe : quand il avance (nouveau tour), la caméra le suit
    const followKey = follow + "|" + rest.map((r) => r.p).join(",");
    if (follow && followKey !== lastFollowKey) {
      frameView(follow, rest);
      lastFollowKey = followKey;
    }
    if (move) {
      const f = Math.min((performance.now() - move.start) / 1000 / MOVE_TIME, 1);
      const e = f * f * (3 - 2 * f);
      controls.target.lerpVectors(move.from.target, move.to.target, e);
      camera.position.lerpVectors(move.from.position, move.to.position, e);
      if (f >= 1) move = null;
    }
    if (dome) dome.position.copy(camera.position); // le ciel reste toujours aussi loin
    if (road.place) road.place.party = list.some((r) => r.p >= road.data.n); // un coureur a passé la ligne : la fête
    if (road.decor) road.decor.update(animate ? t : 0); // les spectateurs sautillent
    controls.update();
    camera.updateMatrixWorld();
    if (spotsGroup) spotsGroup.userData.update(camera);
    renderer.render(scene, camera);
    labels.render(scene, camera);
  }

  controls.addEventListener("start", () => { move = null; handled = true; });

  return {
    get sceneId() { return sceneId; },
    setScene, draw, resize,
    frame: (which, list) => { lastFollowKey = ""; handled = false; frameView(which, list); },
  };
}
