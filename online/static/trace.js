"use strict";
// Le tracé d'un parcours en tuiles, calculé et dessiné dans la page (éditeur) : même géométrie que
// flamme_rouge/geometry.py. Une case fait 1 de long, y vers le haut ; la route part de (0, 0) vers l'est.

const LANE = 0.7; // largeur d'une file
const TURN = { soft: 45, sharp: 90 }; // virage d'une tuile, réparti sur ses cases
const TOO_CLOSE = 1.4; // deux cases plus proches que ça se chevauchent (tiles.find_crossing)
const CELL_FILL = { f: "#566375", s: "#566375", x: "#8f8a5f", u: "#d07d22", d: "#3a8bcb", e: "#7b899d", p: "#7a6a50", r: "#4a7479" };
const PROFILE_COLOR = { u: "#f59e0b", d: "#38bdf8" };
const GOLD = "#ffd24a", ALERT = "#ff4d4f";

// Les cases, tuile après tuile, et le bout de route après chaque tuile : ends[i] = [x, y, cap] avant la tuile i.
function layoutTiles(tiles) {
  const cells = [], ends = [[0, 0, 0]];
  let x = 0, y = 0, h = 0;
  tiles.forEach((tile, t) => {
    const n = tile.cells.length;
    const turn = (((TURN[tile.kind] || 0) / n) * (tile.direction === "R" ? -1 : 1) * Math.PI) / 180;
    for (const ch of tile.cells) {
      const chord = turn ? (2 * Math.sin(turn / 2)) / turn : 1;
      const nx = x + chord * Math.cos(h + turn / 2), ny = y + chord * Math.sin(h + turn / 2);
      const half = (LANE * (ch === "p" ? 1 : ch === "r" ? 3 : 2)) / 2;
      cells.push({ tile: t, ch, x, y, h, turn, half, cx: (x + nx) / 2, cy: (y + ny) / 2 });
      x = nx; y = ny; h += turn;
    }
    ends.push([x, y, h]);
  });
  return { cells, ends };
}

// Les numéros des tuiles dont la route se chevauche.
function crossings(cells) {
  const bad = new Set();
  for (let j = 4; j < cells.length; j++) {
    for (let i = 0; i < j - 3; i++) {
      const a = cells[i], b = cells[j];
      if (a.tile !== b.tile && Math.hypot(a.cx - b.cx, a.cy - b.cy) < TOO_CLOSE) { bad.add(a.tile); bad.add(b.tile); }
    }
  }
  return bad;
}

// Le point de la case à la fraction f de sa longueur, à m de la ligne médiane (positif = à gauche).
function cellPoint(c, f, m) {
  const h = c.h + c.turn * f;
  const px = c.turn ? c.x + (Math.sin(h) - Math.sin(c.h)) / c.turn : c.x + f * Math.cos(c.h);
  const py = c.turn ? c.y - (Math.cos(h) - Math.cos(c.h)) / c.turn : c.y + f * Math.sin(c.h);
  return [px - m * Math.sin(h), py + m * Math.cos(h)];
}

function boundsOf(cells) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const c of cells) {
    for (const [f, m] of [[0, c.half], [0, -c.half], [1, c.half], [1, -c.half]]) {
      const [x, y] = cellPoint(c, f, m);
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
    }
  }
  return b;
}

// Le cadrage qui montre tout : { scale, x, y }, (x, y) étant le point au milieu de l'image.
function fitView(cells, w, h, margin, most = 60) {
  if (!cells.length) return { scale: Math.min(most, 30), x: 3, y: 0 };
  const b = boundsOf(cells);
  const scale = Math.min(most, (w - 2 * margin) / Math.max(b.x1 - b.x0, 1), (h - 2 * margin) / Math.max(b.y1 - b.y0, 1));
  return { scale: Math.max(scale, 1), x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
}

// Un canvas net à sa taille affichée ; rend [ctx, largeur, hauteur] en pixels de la page.
function sharpCanvas(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
  const pw = Math.max(1, Math.round(w * ratio)), ph = Math.max(1, Math.round(h * ratio));
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return [ctx, w, h];
}

// Dessine la route. `view` : cadrage ; `look` : { selected, hovered, bad, letters, shadow }.
function drawRoad(ctx, w, h, cells, view, look = {}) {
  const S = view.scale;
  const at = (c, f, m) => {
    const [x, y] = cellPoint(c, f, m);
    return [w / 2 + (x - view.x) * S, h / 2 - (y - view.y) * S];
  };
  const steps = (c) => (c.turn ? Math.max(2, Math.ceil(Math.abs(c.turn) * 9)) : 1);
  const side = (c, m, back) => {
    const n = steps(c), pts = [];
    for (let k = 0; k <= n; k++) pts.push(at(c, (back ? n - k : k) / n, m));
    return pts;
  };
  const trace = (pts, close) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (close) ctx.closePath();
  };
  const shape = (c, grow = 0) => [...side(c, -c.half - grow), ...side(c, c.half + grow, true)];
  const stroke = (pts, color, width) => { trace(pts); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
  ctx.save();
  ctx.lineJoin = "round";

  // l'accotement clair (et l'ombre) sous toute la route, puis les cases
  ctx.save();
  if (look.shadow) { ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = S * 0.35; ctx.shadowOffsetY = S * 0.18; }
  ctx.beginPath();
  for (const c of cells) {
    shape(c, 0.09).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
  ctx.fillStyle = "#e7ecf3";
  ctx.fill("nonzero");
  ctx.restore();
  for (const c of cells) {
    trace(shape(c), true);
    ctx.fillStyle = CELL_FILL[c.ch];
    ctx.fill();
    ctx.strokeStyle = CELL_FILL[c.ch]; // comble le filet clair entre deux cases voisines
    ctx.lineWidth = 0.7;
    ctx.stroke();
    if (look.bad && look.bad.has(c.tile)) { ctx.fillStyle = "rgba(255,45,60,.6)"; ctx.fill(); }
    else if (look.hovered === c.tile) { ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fill(); }
  }

  // traits entre les cases ; la jointure de deux tuiles est plus marquée
  cells.forEach((c, i) => {
    if (!i) return;
    const joint = cells[i - 1].tile !== c.tile;
    stroke([at(c, 0, -c.half), at(c, 0, c.half)], joint ? "rgba(10,16,28,.85)" : "rgba(10,16,28,.35)",
      Math.max(joint ? 1.5 : 0.6, S * (joint ? 0.07 : 0.03)));
  });

  if (S >= 9) { // file, pentes, pavés
    for (const c of cells) {
      const lanes = Math.round((2 * c.half) / LANE);
      ctx.setLineDash([S * 0.18, S * 0.14]);
      for (let k = 1; k < lanes; k++) stroke(side(c, -c.half + k * LANE), "rgba(255,255,255,.28)", Math.max(0.6, S * 0.03));
      ctx.setLineDash([]);
      const slope = (from, to, color) =>
        stroke([at(c, from, -c.half * 0.6), at(c, to, 0), at(c, from, c.half * 0.6)], color, Math.max(1.2, S * 0.075));
      if (c.ch === "u") slope(0.3, 0.72, "rgba(90,38,0,.8)");
      if (c.ch === "d") { slope(0.14, 0.46, "rgba(5,42,78,.75)"); slope(0.5, 0.82, "rgba(5,42,78,.75)"); }
      if (c.ch === "p") {
        ctx.fillStyle = "#a8916a";
        for (const f of [0.2, 0.5, 0.8]) for (const m of [-0.2, 0, 0.2]) {
          const [x, y] = at(c, f, m);
          ctx.beginPath(); ctx.arc(x, y, S * 0.075, 0, 7); ctx.fill();
        }
      }
    }
  }

  // ligne de départ et damier d'arrivée
  const begin = cells.findIndex((c, i) => i && cells[i - 1].ch === "s" && c.ch !== "s");
  if (begin > 0) {
    const c = cells[begin];
    stroke([at(c, 0, -c.half), at(c, 0, c.half)], "#fff", Math.max(2, S * 0.14));
  }
  const end = cells.findIndex((c) => c.ch === "e");
  if (end >= 0) {
    const c = cells[end], rows = 6;
    for (let k = 0; k < rows; k++) for (let j = 0; j < 2; j++) {
      const m = (i) => -c.half + (2 * c.half * i) / rows, f = (i) => i * 0.17;
      trace([at(c, f(j), m(k)), at(c, f(j), m(k + 1)), at(c, f(j + 1), m(k + 1)), at(c, f(j + 1), m(k))], true);
      ctx.fillStyle = (k + j) % 2 ? "#fff" : "#0b0f18";
      ctx.fill();
    }
  }

  if (look.selected != null) {
    const mine = cells.filter((c) => c.tile === look.selected);
    if (mine.length) {
      const right = mine.flatMap((c) => side(c, -c.half - 0.1)), left = mine.flatMap((c) => side(c, c.half + 0.1)).reverse();
      trace([...right, ...left], true);
      ctx.strokeStyle = look.bad && look.bad.has(look.selected) ? ALERT : GOLD;
      ctx.lineWidth = Math.max(2.5, S * 0.13);
      ctx.stroke();
    }
  }

  if (look.letters && S >= 11) { // la lettre de chaque tuile, comme au dos de la boîte
    const tiles = new Map();
    for (const c of cells) (tiles.get(c.tile) || tiles.set(c.tile, []).get(c.tile)).push(c);
    const r = Math.min(13, Math.max(7.5, S * 0.36));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${r * 1.25}px ${FONT}`;
    for (const [t, list] of tiles) {
      const c = list[list.length / 2], [x, y] = at(c, 0, 0);
      const chosen = t === look.selected;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = chosen ? GOLD : "rgba(11,18,32,.88)";
      ctx.fill();
      ctx.fillStyle = chosen ? "#111827" : "#fff";
      ctx.fillText(look.letters[t] || "–", x, y + r * 0.08);
    }
  }
  ctx.restore();
  return at;
}

// Une vignette : une tuile seule, ou tout un parcours, au milieu de son canvas.
function drawThumb(canvas, tiles, margin = 5, most = 11) {
  const [ctx, w, h] = sharpCanvas(canvas);
  const { cells } = layoutTiles(tiles);
  drawRoad(ctx, w, h, cells, fitView(cells, w, h, margin, most));
}

// Le profil : altitude case par case jusqu'à la ligne. `look` : { selected, hovered, climbs }. Rend les bornes de
// chaque tuile en x, pour toucher le profil.
function drawProfile(canvas, cells, look = {}) {
  const [ctx, w, h] = sharpCanvas(canvas);
  const race = cells.filter((c) => c.ch !== "e");
  if (!race.length) return [];
  const heights = [0];
  for (const c of race) heights.push(heights[heights.length - 1] + (c.ch === "u" ? 1 : c.ch === "d" ? -1 : 0));
  const low = Math.min(...heights), high = Math.max(...heights);
  const top = 20, base = h - 6, unit = Math.min(8, (base - top - 8) / Math.max(1, high - low));
  const X = (i) => 8 + ((w - 16) * i) / race.length, Y = (i) => base - 8 - (heights[i] - low) * unit;
  const spans = [];
  race.forEach((c, i) => {
    const span = spans[c.tile] || (spans[c.tile] = [X(i), X(i)]);
    span[1] = X(i + 1);
    ctx.beginPath();
    ctx.moveTo(X(i), base); ctx.lineTo(X(i), Y(i)); ctx.lineTo(X(i + 1) + 0.5, Y(i + 1)); ctx.lineTo(X(i + 1) + 0.5, base);
    ctx.fillStyle = PROFILE_COLOR[c.ch] || "#64748b";
    ctx.globalAlpha = look.selected == null || look.selected === c.tile ? 1 : 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;
  });
  for (const [t, color] of [[look.hovered, "rgba(255,255,255,.16)"], [look.selected, "rgba(255,210,74,.2)"]]) {
    if (t != null && spans[t]) { ctx.fillStyle = color; ctx.fillRect(spans[t][0], 2, spans[t][1] - spans[t][0], base - 2); }
  }
  ctx.beginPath();
  heights.forEach((_, i) => (i ? ctx.lineTo(X(i), Y(i)) : ctx.moveTo(X(i), Y(i))));
  ctx.strokeStyle = "#e8edf7"; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
  ctx.fillStyle = "#fff";
  const begin = race.findIndex((c) => c.ch !== "s");
  if (begin > 0) ctx.fillRect(X(begin) - 1, Y(begin) - 8, 2, base - Y(begin) + 8);
  if (race.length < cells.length) ctx.fillRect(X(race.length) - 2, 8, 2, base - 8);
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `800 10px ${FONT}`;
  for (const [, at, category] of look.climbs || []) { // les cols, au sommet
    const bw = category.length > 1 ? 22 : 16, x = Math.min(Math.max(X(at), bw / 2 + 1), w - bw / 2 - 6);
    const y = Math.max(9, Y(at) - 12);
    ctx.fillStyle = "#dc2626"; ctx.fillRect(x - bw / 2, y - 7, bw, 14);
    ctx.fillStyle = "#fff"; ctx.fillText(category, x, y + 0.5);
  }
  return spans;
}
