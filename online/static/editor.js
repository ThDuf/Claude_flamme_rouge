"use strict";
// Éditeur de parcours. On construit sur la carte : les tuiles de la boîte, en bas, se posent au ⊕ ; celles du
// parcours se choisissent, se glissent, se retournent. La page tient le parcours et le dessine (trace.js) ; le
// serveur (online/editor_api.py) dit s'il est jouable, compose les parcours au hasard et ouvre la partie.

const UNDO_LIMIT = 200;
const DRAFT_KEY = "flamme-rouge-editeur"; // brouillon gardé par le navigateur : fermer la page ne perd rien
const DRAG_FROM = 6; // pixels avant qu'un appui devienne un glisser
const TEAM_COLORS_3D = { fill: ["#ff4d4f", "#3b82f6", "#22c55e", "#facc15", "#f472b6", "#f1f5f9"], label: ["#fff", "#fff", "#000", "#000", "#000", "#000"] };

const ed = {
  faces: {}, // les faces des tuiles officielles, par lettre : { kind, direction, cells, letter, label }
  tiles: [], selected: null, name: "",
  undo: [], redo: [],
  replacing: false, // la prochaine tuile prise dans la boîte remplace la tuile choisie
  unlimited: false, // plusieurs fois la même tuile
  local: false, // serveur sur ce PC : on peut enregistrer dans « Mes parcours »
  check: null, checked: "", // dernière réponse du serveur, et les tuiles auxquelles elle répond
  hovered: null, // tuile survolée (carte ou profil)
  ghost: null, // parcours essayé (survol de la boîte, glisser) : { tiles, selected }
  view: { scale: 20, x: 0, y: 0 }, target: null, // cadrage de la carte, et celui vers lequel elle glisse
  free: false, // la carte a été bougée à la main : elle ne se recadre plus toute seule
  spans: [], // bornes de chaque tuile sur le profil
  flash: null, // message passager : { text, bad }
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isEnd = (tile) => tile.kind === "start" || tile.kind === "finish";

async function ask(path, body) {
  const res = await fetch("/api/editor/" + path, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: "Réponse illisible du serveur." }));
  if (!res.ok) throw new Error(data.error || "Erreur.");
  return data;
}

let flashTimer = null;
function flash(text, bad = false) {
  ed.flash = { text, bad };
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { ed.flash = null; renderNotes(); }, bad ? 7000 : 4000);
  renderNotes();
}
// Lance une action qui peut échouer : le message du serveur s'affiche sur la carte.
const attempt = (run) => async (...args) => {
  try { await run(...args); } catch (e) { flash(e instanceof TypeError ? "Le serveur ne répond pas." : e.message, true); }
};

// ------------------------------------------------------------------ le parcours (fonctions sans effet de bord)

const faceTile = (letter) => {
  const { label, ...tile } = ed.faces[letter];
  return tile;
};
const lowerOf = (tile) => (tile.letter ? tile.letter.toLowerCase() : null);
const otherFace = (tile) => {
  if (!tile || !tile.letter) return null;
  const other = tile.letter === tile.letter.toLowerCase() ? tile.letter.toUpperCase() : tile.letter.toLowerCase();
  return other !== tile.letter && ed.faces[other] ? other : null;
};

// Les tuiles sans lettre d'un fichier prennent celle d'une tuile identique encore libre dans la boîte, s'il y en a.
function named(tiles) {
  const used = new Set(tiles.map(lowerOf).filter(Boolean));
  return tiles.map((tile) => {
    if (tile.letter) return tile;
    const face = Object.values(ed.faces).find((f) => /[a-z]/i.test(f.letter) && !used.has(f.letter.toLowerCase()) &&
      f.kind === tile.kind && f.cells === tile.cells && (f.direction || null) === (tile.direction || null));
    if (!face) return tile;
    used.add(face.letter.toLowerCase());
    return faceTile(face.letter);
  });
}

// Là où se pose la prochaine tuile : après la tuile choisie, sinon au bout, avant l'arrivée.
function insertAt(tiles, wanted) {
  const last = tiles.length - 1;
  if (last >= 0 && tiles[last].kind === "finish") wanted = Math.min(wanted, last);
  if (last >= 0 && tiles[0].kind === "start") wanted = Math.max(wanted, 1);
  return wanted;
}
const cursor = (plan) => insertAt(plan.tiles, plan.selected == null ? plan.tiles.length : plan.selected + 1);

// Pose une tuile. Le départ va en tête et l'arrivée au bout, à la place de l'ancienne.
function put(tiles, tile, at) {
  tiles = tiles.slice();
  if (tile.kind === "start") {
    tiles.splice(0, tiles.length && tiles[0].kind === "start" ? 1 : 0, tile);
    return { tiles, selected: 0 };
  }
  if (tile.kind === "finish") {
    if (tiles.length && tiles[tiles.length - 1].kind === "finish") tiles.pop();
    tiles.push(tile);
    return { tiles, selected: null };
  }
  at = insertAt(tiles, at);
  tiles.splice(at, 0, tile);
  return { tiles, selected: at };
}

// Ce que donne un clic sur une face de la boîte.
function picked(letter) {
  const tile = faceTile(letter), { tiles, selected } = ed;
  const at = ed.unlimited ? -1 : tiles.findIndex((t) => lowerOf(t) === letter.toLowerCase());
  if (ed.replacing && selected != null && !isEnd(tile) && !isEnd(tiles[selected])) {
    const next = tiles.slice();
    if (at >= 0) next[at] = tiles[selected]; // déjà posée ailleurs : les deux échangent leur place
    next[selected] = tile;
    return { tiles: next, selected };
  }
  if (at >= 0) { // déjà posée : on la retrouve, ou on la retourne sur place
    const next = tiles.slice();
    next[at] = tile;
    return { tiles: next, selected: at };
  }
  return put(tiles, tile, cursor(ed));
}

// ------------------------------------------------------------------ modifications

const snapshot = () => ({ tiles: ed.tiles, selected: ed.selected, name: ed.name });

function apply({ tiles, selected, name }) {
  ed.tiles = tiles;
  ed.selected = selected;
  if (name != null && name !== ed.name) { ed.name = name; $("name").value = name; }
  ed.ghost = null;
  ed.hovered = null;
  ed.replacing = false;
  refresh();
}

function change(next) {
  if (!same(next.tiles, ed.tiles) || (next.name != null && next.name !== ed.name)) {
    ed.undo.push(snapshot());
    if (ed.undo.length > UNDO_LIMIT) ed.undo.shift();
    ed.redo = [];
  }
  apply(next);
}

function openPlan(tiles, name) {
  ed.free = false;
  change({ tiles: named(tiles), selected: null, name: name || "" });
}

function timeTravel(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  apply(from.pop());
}

const actions = {
  undo: () => timeTravel(ed.undo, ed.redo),
  redo: () => timeTravel(ed.redo, ed.undo),
  remove() {
    if (ed.selected == null) return;
    const tiles = ed.tiles.filter((_, i) => i !== ed.selected);
    // la tuile d'avant devient la tuile choisie : on peut en poser une autre au même endroit
    change({ tiles, selected: tiles.length ? Math.max(0, ed.selected - 1) : null });
  },
  move(delta) {
    const from = ed.selected, to = from == null ? -1 : from + delta;
    if (!canSwap(from, to)) return;
    const tiles = ed.tiles.slice();
    [tiles[from], tiles[to]] = [tiles[to], tiles[from]];
    change({ tiles, selected: to });
  },
  flip() {
    const letter = otherFace(ed.tiles[ed.selected]);
    if (letter) change({ tiles: ed.tiles.map((t, i) => (i === ed.selected ? faceTile(letter) : t)), selected: ed.selected });
  },
  replace() { ed.replacing = !ed.replacing && ed.selected != null; render(); },
  clear() { openPlan([], ""); },
};

// Le départ et l'arrivée restent aux deux bouts (sauf pour réparer un fichier où ils sont mal placés).
function canSwap(from, to) {
  const tiles = ed.tiles;
  if (from == null || to < 0 || to >= tiles.length) return false;
  const good = (list) => list.every((t, i) => (t.kind !== "start" || i === 0) && (t.kind !== "finish" || i === list.length - 1));
  const next = tiles.slice();
  [next[from], next[to]] = [next[to], next[from]];
  return good(next) || !good(tiles);
}

function select(i) {
  ed.selected = i;
  ed.replacing = false;
  render();
}

// ------------------------------------------------------------------ affichage

const planKey = () => JSON.stringify(ed.tiles);
const answer = () => (ed.check && ed.checked === planKey() ? ed.check : null); // la réponse vaut-elle pour ce parcours ?
const shownPlan = () => ed.ghost || ed;

let checkSeq = 0;
async function refresh() {
  render();
  saveDraft();
  const seq = ++checkSeq, sent = planKey();
  try {
    const result = await ask("check", { tiles: ed.tiles });
    if (seq !== checkSeq) return; // une modification plus récente est partie
    ed.check = result;
    ed.checked = sent;
    render();
    update3d();
  } catch (e) { if (seq === checkSeq) flash("Le serveur ne répond pas : le parcours n'est pas vérifié.", true); }
}

function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ tiles: ed.tiles, name: ed.name })); } catch (e) { /* stockage refusé */ }
}

function render() {
  renderBox();
  renderContext();
  renderNotes();
  $("undo").disabled = !ed.undo.length;
  $("redo").disabled = !ed.redo.length;
  $("clear").disabled = $("download").disabled = $("share").disabled = !ed.tiles.length;
  const ok = !!(answer() && answer().playable);
  $("play").disabled = $("save").disabled = !ok;
  $("play").title = ok ? "Créer une partie sur ce parcours" : "Le parcours doit aller du départ à l'arrivée sans se recouper";
  $("unlimited").setAttribute("aria-checked", ed.unlimited);
  requestDraw();
}

function buildBox(groups) {
  for (const group of groups) {
    const tiles = el("div", { class: "tiles" });
    for (const letters of group.tiles) {
      const piece = el("div", { class: "piece" });
      for (const letter of letters) {
        const face = el("button", { class: "face", "data-letter": letter, title: ed.faces[letter].label,
                                    "aria-label": `Tuile ${ed.faces[letter].label}` },
        el("canvas"), el("span", { class: "letter" }, letter));
        wireFace(face, letter);
        piece.append(face);
      }
      tiles.append(piece);
    }
    const peloton = group.kind === "peloton";
    const title = el("h3", {}, group.label);
    const box = el("div", { class: "box-group" + (peloton ? " box-peloton closed" : ""), "data-kind": group.kind,
                             style: `flex-grow:${peloton ? 0 : group.tiles.length}` }, title, tiles);
    if (peloton) {
      title.textContent = "";
      title.append(el("button", { id: "peloton", "aria-expanded": "false",
        onclick: () => openPeloton(box.classList.contains("closed")) }, "＋ Peloton"));
    }
    $("box").append(box);
  }
  drawFaces();
}

function openPeloton(open) {
  document.querySelector(".box-peloton").classList.toggle("closed", !open);
  $("peloton").setAttribute("aria-expanded", open);
  $("peloton").textContent = open ? "－ Peloton" : "＋ Peloton";
  drawFaces();
}

function drawFaces() {
  for (const face of $("box").querySelectorAll(".face")) {
    const canvas = face.querySelector("canvas");
    if (canvas.clientWidth) drawThumb(canvas, [ed.faces[face.dataset.letter]], 7, 9);
  }
}

function renderBox() {
  const placed = new Set(ed.tiles.map((t) => t.letter).filter(Boolean));
  const peloton = document.querySelector(".box-peloton");
  if (peloton && peloton.classList.contains("closed") && [...placed].some((l) => /\d/.test(l))) openPeloton(true);
  for (const piece of $("box").querySelectorAll(".piece")) {
    let any = false;
    for (const face of piece.children) {
      const on = placed.has(face.dataset.letter);
      face.classList.toggle("shown", on);
      any = any || on;
    }
    piece.classList.toggle("placed", any);
  }
}

function renderContext() {
  const tile = ed.tiles[ed.selected];
  $("context").classList.toggle("hidden", !tile || show3d());
  if (!tile) return;
  const label = tile.letter && ed.faces[tile.letter] ? ed.faces[tile.letter].label :
    (answer() && answer().labels[ed.selected]) || "Tuile hors de la boîte";
  $("context-name").textContent = ed.replacing ? "Choisis sa remplaçante dans la boîte" : `${ed.selected + 1}. ${label}`;
  $("up").disabled = !canSwap(ed.selected, ed.selected - 1);
  $("down").disabled = !canSwap(ed.selected, ed.selected + 1);
  $("flip").disabled = !otherFace(tile);
  $("replace").disabled = isEnd(tile);
  $("replace").classList.toggle("on", ed.replacing);
  $("replace").setAttribute("aria-pressed", ed.replacing);
}

function renderNotes() {
  const notes = $("notes");
  notes.innerHTML = "";
  if (ed.flash) notes.append(el("p", { class: "flash" + (ed.flash.bad ? " bad" : "") }, ed.flash.text));
  const c = answer();
  if (!ed.tiles.length) {
    notes.append(el("p", { class: "todo" }, "Pose une tuile de départ (a ou A), ou pars d'un parcours au hasard."));
    return;
  }
  if (!c) return;
  for (const i of c.issues) {
    // ce qui manque encore n'est pas une faute : le parcours est en chantier
    const kind = /^Il manque/.test(i.text) ? "todo" : i.level;
    notes.append(i.tile == null ? el("p", { class: kind }, i.text) :
      el("button", { class: kind, title: "Voir la tuile", onclick: () => select(i.tile) }, i.text));
  }
  const loose = ed.tiles.filter((t) => !t.letter).length;
  if (loose) notes.append(el("p", { class: "warning" }, `${loose} tuile${loose > 1 ? "s" : ""} « – » hors de la boîte.`));
  if (!c.issues.length && !loose) notes.append(el("p", { class: "ok" }, "Prêt à jouer."));
}

function renderStats(cells) {
  const race = cells.filter((c) => c.ch !== "s" && c.ch !== "e");
  const count = (ch) => race.filter((c) => c.ch === ch).length;
  const tiles = shownPlan().tiles.length;
  $("stats").innerHTML = "";
  $("stats").append(el("b", {}, `${race.length} cases`), el("br"), `▲ ${count("u")}  ▼ ${count("d")}`, el("br"),
    `${tiles} tuile${tiles > 1 ? "s" : ""}`);
}

// ------------------------------------------------------------------ la carte

let drawAsked = false;
function requestDraw() {
  if (drawAsked) return;
  drawAsked = true;
  requestAnimationFrame(() => { drawAsked = false; draw(); });
}

// Le cadrage laisse libre la place de la barre de la tuile choisie : en haut, ou en bas sur un téléphone (editor.css).
const NARROW = window.matchMedia("(max-width: 760px)");
const CONTEXT_SPACE = 52;
const fitted = (cells) => {
  const { clientWidth: w, clientHeight: h } = $("map");
  const view = fitView(cells, w, h - CONTEXT_SPACE, Math.min(44, Math.min(w, h) * 0.12), 46);
  return { ...view, y: view.y + ((NARROW.matches ? -1 : 1) * CONTEXT_SPACE) / 2 / view.scale };
};

function draw() {
  const plan = shownPlan();
  const { cells, ends } = layoutTiles(plan.tiles);
  const [ctx, w, h] = sharpCanvas($("map"));
  if (!w || !h) return;
  if (!ed.free && !ed.ghost && !press) ed.target = fitted(cells); // pas pendant un essai : la carte ne doit pas sauter
  if (ed.target) {
    const v = ed.view, t = ed.target, calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const near = Math.abs(v.scale - t.scale) / t.scale < 0.005 && Math.hypot(v.x - t.x, v.y - t.y) * t.scale < 0.5;
    if (near || calm) { ed.view = t; ed.target = null; }
    else {
      const k = 0.22;
      ed.view = { scale: v.scale + (t.scale - v.scale) * k, x: v.x + (t.x - v.x) * k, y: v.y + (t.y - v.y) * k };
      requestDraw();
    }
  }
  drawGrass(ctx, w, h);
  const look = { selected: plan.selected, hovered: ed.ghost ? null : ed.hovered, bad: crossings(cells), shadow: true,
                 letters: plan.tiles.map((t) => t.letter) };
  const at = cells.length ? drawRoad(ctx, w, h, cells, ed.view, look) : null;
  if (at) {
    labelLine(ctx, w, h, at, cells, cells.findIndex((c, i) => i && cells[i - 1].ch === "s" && c.ch !== "s"), "DÉPART");
    labelLine(ctx, w, h, at, cells, cells.findIndex((c) => c.ch === "e"), "ARRIVÉE");
  }
  if (!ed.ghost && !ed.replacing) drawCursor(ctx, w, h, ends[cursor(ed)]);
  const climbs = !ed.ghost && answer() ? answer().climbs : [];
  ed.spans = drawProfile($("profile"), cells, { selected: plan.selected, hovered: look.hovered, climbs });
  renderStats(cells);
}

// L'herbe : une trame légère accrochée au terrain, pour sentir la carte bouger.
function drawGrass(ctx, w, h) {
  const { scale, x, y } = ed.view;
  let step = 2;
  while (step * scale < 34) step *= 2;
  const gap = step * scale;
  const ox = (((w / 2 - x * scale) % gap) + gap) % gap, oy = (((h / 2 + y * scale) % gap) + gap) % gap;
  ctx.fillStyle = "rgba(255,255,255,.09)";
  for (let gx = ox; gx < w; gx += gap) for (let gy = oy; gy < h; gy += gap) ctx.fillRect(gx - 1, gy - 1, 2, 2);
}

function labelLine(ctx, w, h, at, cells, i, text) {
  if (i < 0) return;
  // du côté de la route où il y a le plus de place
  const c = cells[i];
  const room = (m) => {
    const [x, y] = cellPoint(c, 0, m);
    return Math.min(...cells.filter((o, j) => Math.abs(j - i) > 3).map((o) => Math.hypot(o.cx - x, o.cy - y)), 99);
  };
  ctx.font = `800 12px ${FONT}`;
  // assez loin du bord pour que le texte ne touche ni la route ni le ⊕, qu'elle passe à plat ou debout
  const reach = 14 + Math.abs(Math.sin(c.h)) * ctx.measureText(text).width / 2 + Math.abs(Math.cos(c.h)) * 7;
  const gap = c.half + reach / ed.view.scale, m = room(gap) >= room(-gap) ? gap : -gap;
  const [x, y] = at(c, 0, m);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(15,50,32,.9)";
  const cx = Math.min(Math.max(x, 34), w - 34), cy = Math.min(Math.max(y, 12), h - 12);
  if (Math.hypot(cx - x, cy - y) > 60) return; // hors de vue
  ctx.strokeText(text, cx, cy);
  ctx.fillStyle = "#fff";
  ctx.fillText(text, cx, cy);
}

function drawCursor(ctx, w, h, [ex, ey]) {
  const { scale, x, y } = ed.view;
  const px = w / 2 + (ex - x) * scale, py = h / 2 - (ey - y) * scale, r = 11;
  ctx.beginPath(); ctx.arc(px, py, r, 0, 7);
  ctx.fillStyle = GOLD; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "#1a1505"; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px - 5, py); ctx.lineTo(px + 5, py); ctx.moveTo(px, py - 5); ctx.lineTo(px, py + 5);
  ctx.lineWidth = 2.5; ctx.stroke();
}

// ------------------------------------------------------------------ souris et doigts sur la carte

function worldAt(ev) {
  const box = $("map").getBoundingClientRect(), v = ed.view;
  return [v.x + (ev.clientX - box.left - box.width / 2) / v.scale, v.y - (ev.clientY - box.top - box.height / 2) / v.scale];
}

function tileAt(ev) {
  const [x, y] = worldAt(ev);
  let best = null, nearest = Math.max(0.95, 16 / ed.view.scale); // une marge pour les doigts quand la route est fine
  for (const c of layoutTiles(ed.tiles).cells) {
    const d = Math.hypot(c.cx - x, c.cy - y);
    if (d < nearest) { nearest = d; best = c.tile; }
  }
  return best;
}

function zoomAt(ev, factor) {
  const [x, y] = worldAt(ev), v = ed.view;
  const scale = Math.min(110, Math.max(4, v.scale * factor)), k = v.scale / scale;
  ed.view = { scale, x: x + (v.x - x) * k, y: y + (v.y - y) * k }; // le point sous la souris ne bouge pas
  ed.free = true;
  ed.target = null;
  requestDraw();
}

const inside = (node, ev) => {
  const b = node.getBoundingClientRect();
  return ev.clientX >= b.left && ev.clientX <= b.right && ev.clientY >= b.top && ev.clientY <= b.bottom;
};

let press = null; // l'appui en cours : { x, y, tile, mode: "" | "pan" | "carry" | "pinch", … }
const fingers = new Map();

function wireMap() {
  const map = $("map");
  map.addEventListener("pointerdown", (ev) => {
    if (ev.button > 1) return;
    map.setPointerCapture(ev.pointerId);
    fingers.set(ev.pointerId, ev);
    if (fingers.size === 2) { endCarry(null); press = { mode: "pinch" }; return; }
    if (fingers.size > 2) return;
    press = { x: ev.clientX, y: ev.clientY, tile: tileAt(ev), mode: "", view: ed.view };
    ed.target = null;
  });
  map.addEventListener("pointermove", (ev) => {
    if (!press) {
      const over = tileAt(ev);
      map.classList.toggle("over", over != null);
      if (over !== ed.hovered) { ed.hovered = over; requestDraw(); }
      return;
    }
    if (press.mode === "pinch") {
      const before = [...fingers.values()];
      if (!fingers.has(ev.pointerId)) return;
      fingers.set(ev.pointerId, ev);
      const after = [...fingers.values()];
      if (before.length !== 2) return;
      const gap = ([a, b]) => Math.max(10, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
      const mid = ([a, b]) => ({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
      const m0 = mid(before), m1 = mid(after), v = ed.view;
      ed.view = { ...v, x: v.x - (m1.clientX - m0.clientX) / v.scale, y: v.y + (m1.clientY - m0.clientY) / v.scale };
      zoomAt(m1, gap(after) / gap(before));
      return;
    }
    const dx = ev.clientX - press.x, dy = ev.clientY - press.y;
    if (!press.mode && Math.hypot(dx, dy) > DRAG_FROM) {
      const tile = ed.tiles[press.tile];
      // au doigt, seule la tuile déjà choisie se glisse : sinon le geste bouge la carte
      const carry = tile && !isEnd(tile) && (ev.pointerType === "mouse" || press.tile === ed.selected);
      press.mode = carry ? "carry" : "pan";
      if (carry) startCarry(tile, press.tile);
      map.classList.add("moving");
    }
    if (press.mode === "carry") carryTo(ev);
    if (press.mode === "pan") {
      const v = press.view;
      ed.view = { scale: v.scale, x: v.x - dx / v.scale, y: v.y + dy / v.scale };
      ed.free = true;
      requestDraw();
    }
  });
  const up = (ev, cancelled) => {
    fingers.delete(ev.pointerId);
    if (!press) return;
    const { mode, tile } = press;
    if (mode === "pinch") { if (!fingers.size) press = null; return; }
    press = null;
    map.classList.remove("moving");
    if (mode === "carry") endCarry(cancelled ? null : ev);
    else if (!mode && !cancelled) select(tile === ed.selected ? null : tile);
    requestDraw();
  };
  map.addEventListener("pointerup", (ev) => up(ev, false));
  map.addEventListener("pointercancel", (ev) => up(ev, true));
  map.addEventListener("pointerleave", () => { if (!press && ed.hovered != null) { ed.hovered = null; requestDraw(); } });
  map.addEventListener("wheel", (ev) => { ev.preventDefault(); zoomAt(ev, Math.exp(-ev.deltaY * (ev.deltaMode ? 0.05 : 0.0015))); },
    { passive: false });
}

// --- glisser une tuile, de la boîte ou de la carte : la route se referme et se rouvre là où on la tient

let carried = null; // { tile, base: les autres tuiles, from: sa place d'origine ou null, ends }

function startCarry(tile, from) {
  const base = from == null ? ed.tiles : ed.tiles.filter((_, i) => i !== from);
  carried = { tile, base, from, ends: layoutTiles(base).ends };
  ed.hovered = null;
  $("carried").classList.remove("hidden");
  drawThumb($("carried"), [tile], 6, 16);
}

function carryTo(ev) {
  if (!carried) return;
  $("carried").style.left = ev.clientX + "px";
  $("carried").style.top = ev.clientY + "px";
  const { tile, base, ends } = carried;
  if (inside($("stage"), ev)) {
    const [x, y] = worldAt(ev);
    let at = 0;
    ends.forEach(([ex, ey], i) => { if (insertAt(base, i) === i && (insertAt(base, at) !== at ||
      Math.hypot(ex - x, ey - y) < Math.hypot(ends[at][0] - x, ends[at][1] - y))) at = i; });
    ed.ghost = put(base, tile, at);
  } else ed.ghost = { tiles: base, selected: null };
  requestDraw();
}

// Lâchée sur la carte : posée. Sur la boîte : rangée. Ailleurs, ou geste interrompu : rien ne change.
function endCarry(ev) {
  if (!carried) return;
  const { from } = carried, ghost = ed.ghost;
  carried = null;
  ed.ghost = null;
  $("carried").classList.add("hidden");
  if (ev && ghost && inside($("stage"), ev)) change(ghost);
  else if (ev && from != null && inside($("box"), ev)) change({ tiles: ed.tiles.filter((_, i) => i !== from), selected: null });
  else render();
}

function wireFace(face, letter) {
  let down = null, dragged = false;
  face.addEventListener("click", () => {
    if (dragged) { dragged = false; return; } // la fin d'un glisser n'est pas un clic
    close3d();
    change(picked(letter));
  });
  face.addEventListener("pointerenter", (ev) => {
    if (ev.pointerType !== "mouse" || carried || press) return;
    ed.ghost = picked(letter);
    requestDraw();
  });
  face.addEventListener("pointerleave", () => { if (!carried && ed.ghost) { ed.ghost = null; requestDraw(); } });
  face.addEventListener("pointerdown", (ev) => { dragged = false; down = ev.button ? null : { x: ev.clientX, y: ev.clientY }; });
  face.addEventListener("pointermove", (ev) => {
    if (!down) return;
    if (!dragged && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > DRAG_FROM) {
      dragged = true;
      face.setPointerCapture(ev.pointerId);
      const from = ed.unlimited ? -1 : ed.tiles.findIndex((t) => lowerOf(t) === letter.toLowerCase());
      close3d();
      startCarry(faceTile(letter), from >= 0 ? from : null);
    }
    if (dragged) carryTo(ev);
  });
  const up = (ev, cancelled) => {
    down = null;
    if (!dragged) return;
    endCarry(!cancelled && inside($("stage"), ev) ? ev : null); // relâchée dans la boîte : on renonce
    setTimeout(() => { dragged = false; }, 0); // le clic qui suit, s'il vient, est ignoré
  };
  face.addEventListener("pointerup", (ev) => up(ev, false));
  face.addEventListener("pointercancel", (ev) => up(ev, true));
}

function wireProfile() {
  const at = (ev) => {
    const x = ev.clientX - $("profile").getBoundingClientRect().left;
    const i = ed.spans.findIndex((s) => s && x >= s[0] && x < s[1]);
    return i < 0 ? null : i;
  };
  $("profile").addEventListener("pointermove", (ev) => {
    if (ev.pointerType === "mouse" && at(ev) !== ed.hovered) { ed.hovered = at(ev); requestDraw(); }
  });
  $("profile").addEventListener("pointerleave", () => { ed.hovered = null; requestDraw(); });
  $("profile").addEventListener("click", (ev) => select(at(ev)));
}

// ------------------------------------------------------------------ clavier

function onKey(ev) {
  if (ev.altKey || document.querySelector("dialog[open]") || ev.target.closest("input")) return;
  const key = ev.key.toLowerCase(), last = ed.tiles.length - 1;
  let run = null;
  if (ev.ctrlKey || ev.metaKey) {
    if (key === "z") run = ev.shiftKey ? actions.redo : actions.undo;
    else if (key === "y") run = actions.redo;
  } else if (key === "arrowleft" || key === "arrowright") {
    const delta = key === "arrowleft" ? -1 : 1;
    if (ev.shiftKey) run = () => actions.move(delta);
    else if (last >= 0) run = () => select(ed.selected == null ? (delta > 0 ? 0 : last) : Math.min(last, Math.max(0, ed.selected + delta)));
  } else if (key === "delete" || key === "backspace") run = actions.remove;
  else if (key === "r") run = actions.flip;
  else if (key === "0") run = fitAll;
  else if (key === "escape") run = () => { closeMenus(); select(null); };
  if (run) { ev.preventDefault(); run(); }
}

function fitAll() {
  if (show3d()) { board.frame("", []); return; }
  ed.free = false;
  requestDraw();
}

// ------------------------------------------------------------------ vue 3D (board3d.js, la même que dans le jeu)

let board = null, wanted3d = false, sceneSeq = 0;
const show3d = () => wanted3d;

const toggle3d = attempt(async () => {
  if (wanted3d) { close3d(); return; }
  if (!answer() || !answer().playable) throw new Error("La vue 3D attend un parcours complet, du départ à l'arrivée.");
  wanted3d = true;
  paint3d();
  try {
    if (!board) {
      const { createBoard3D } = await import("./board3d.js");
      board = createBoard3D($("view3d"), TEAM_COLORS_3D, { wholePlace: true });
    }
  } catch (e) {
    close3d();
    throw new Error("La vue 3D n'a pas pu se charger (navigateur sans WebGL ?).");
  }
  await update3d();
  requestAnimationFrame(frame3d);
});

async function update3d() {
  if (!wanted3d || !board) return;
  if (!answer() || !answer().playable) { close3d(); return; } // plus de route complète à montrer
  const seq = ++sceneSeq, id = planKey() + ed.name;
  if (board.sceneId === id) return;
  const scene = await ask("scene", { tiles: ed.tiles, name: ed.name });
  if (seq === sceneSeq) board.setScene(scene, id);
}

function frame3d(now) {
  if (!wanted3d) return;
  board.draw({ list: [], rest: [], follow: "", zones: [], t: now / 1000, animate: true });
  requestAnimationFrame(frame3d);
}

function close3d() {
  if (!wanted3d) return;
  wanted3d = false;
  paint3d();
}

function paint3d() {
  $("view3d").classList.toggle("hidden", !wanted3d);
  $("toggle3d").classList.toggle("on", wanted3d);
  $("toggle3d").setAttribute("aria-pressed", wanted3d);
  renderContext();
}

// ------------------------------------------------------------------ ouvrir, partager, enregistrer, jouer

async function showGallery() {
  const { parcours } = await ask("open");
  const list = $("gallery-list");
  list.innerHTML = "";
  $("gallery").showModal();
  const groups = new Map();
  for (const p of parcours) (groups.get(p.group) || groups.set(p.group, []).get(p.group)).push(p);
  // tes parcours d'abord
  for (const [group, items] of [...groups].sort((a, b) => (b[0] === "Mes parcours") - (a[0] === "Mes parcours"))) {
    const grid = el("div", { class: "gallery-grid" });
    list.append(el("h3", {}, group), grid);
    for (const p of items) {
      const canvas = el("canvas");
      const count = (chars) => p.tiles.reduce((n, t) => n + [...t.cells].filter((c) => chars.includes(c)).length, 0);
      grid.append(el("button", { onclick: () => { $("gallery").close(); openPlan(p.tiles, p.group === "Exemple" ? "" : p.label); } },
        canvas, p.label, el("small", {}, `${count("fudprx")} cases · ▲ ${count("u")} · ▼ ${count("d")}`)));
      drawThumb(canvas, p.tiles, 9);
    }
  }
}

// Le parcours dans un lien (#p=…) : une lettre par tuile de la boîte, les autres décrites entre parenthèses.
const KIND_CODE = { start: "s", finish: "f", straight: "t", soft: "o", sharp: "h" };

function planToCode(tiles) {
  return tiles.map((t) => (t.letter && same(t, faceTile(t.letter)) ? t.letter :
    `(${KIND_CODE[t.kind]}${t.direction || "_"}${t.cells})`)).join("");
}

function codeToPlan(code) {
  const out = [];
  for (const [part, kind, direction, cells] of code.matchAll(/\(([sftoh])([LR_])([a-z]+)\)|./g)) {
    if (kind) out.push({ kind: Object.keys(KIND_CODE).find((k) => KIND_CODE[k] === kind), direction: direction === "_" ? null : direction, cells });
    else if (Object.hasOwn(ed.faces, part)) out.push(faceTile(part));
    else throw new Error("Ce lien de parcours est abîmé.");
  }
  return out;
}

async function share() {
  const url = `${location.origin}${location.pathname}#${new URLSearchParams({ p: planToCode(ed.tiles), n: ed.name })}`;
  try {
    await navigator.clipboard.writeText(url);
    flash("Lien copié : il contient tout le parcours.");
  } catch (e) { prompt("Copie ce lien :", url); }
}

async function openHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.get("p")) return;
  history.replaceState(null, "", location.pathname);
  const tiles = codeToPlan(params.get("p"));
  await ask("check", { tiles }); // un lien trafiqué est refusé ; le parcours en cours reste
  openPlan(tiles, (params.get("n") || "").slice(0, 40));
  flash("Parcours du lien ouvert. Annuler (↶) ramène le tien.");
}

async function importFile(file) {
  $("import-file").value = "";
  if (!file) return;
  let data = null;
  try { data = JSON.parse(await file.text()); } catch (e) { /* message ci-dessous */ }
  if (!data || !Array.isArray(data.tiles)) throw new Error("Ce fichier n'est pas un parcours Flamme Rouge.");
  if ((data.version || 1) < 2) throw new Error("Ce parcours vient d'une ancienne version : recrée-le dans l'éditeur.");
  await ask("check", { tiles: data.tiles }); // un fichier abîmé est refusé ; le parcours en cours reste
  openPlan(data.tiles, file.name.replace(/\.json$/i, "").slice(0, 40));
}

function download() {
  const text = JSON.stringify({ version: 2, tiles: ed.tiles }, null, 2);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = el("a", { href: url, download: ((ed.name || "Mon parcours").replace(/[\\/:*?"<>|]/g, "") || "Mon parcours") + ".json" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function save() {
  if (!ed.name) { $("name").focus(); throw new Error("Donne d'abord un nom au parcours, en haut à gauche."); }
  const mine = (await ask("open")).parcours.filter((p) => p.group === "Mes parcours").map((p) => p.label.toLowerCase());
  if (mine.includes(ed.name.toLowerCase()) && !confirm(`« ${ed.name} » existe déjà dans « Mes parcours ». Le remplacer ?`)) return;
  const r = await ask("save", { name: ed.name, tiles: ed.tiles });
  ed.name = $("name").value = r.saved;
  saveDraft();
  flash(`« ${r.saved} » ${r.replaced ? "remplacé" : "enregistré"} dans « Mes parcours ».`);
}

async function random(style, tiles) {
  const data = await ask("random", { style, tiles });
  close3d();
  if (tiles) { ed.free = false; change({ tiles: named(data.tiles), selected: null }); } else openPlan(data.tiles, "");
}

// Une partie sur ce parcours : on en est l'hôte, et on arrive dans le salon (app.js retrouve le jeton rangé ici).
async function play() {
  let player = null;
  try { player = localStorage.getItem("fr-name"); } catch (e) { /* stockage refusé */ }
  if (!player) { // jamais joué ici : le nom ne se change plus une fois dans le salon
    player = (prompt("Ton nom pour cette partie :") || "").trim();
    if (!player) return;
    try { localStorage.setItem("fr-name", player); } catch (e) { /* stockage refusé */ }
  }
  const r = await ask("play", { player, name: ed.name, tiles: ed.tiles });
  try { localStorage.setItem("fr-session-" + r.code, r.token); } catch (e) {
    throw new Error("Ton navigateur refuse de garder la partie (navigation privée ?).");
  }
  location.href = "/?code=" + r.code;
}

// ------------------------------------------------------------------ menus et démarrage

function closeMenus(except) {
  for (const button of document.querySelectorAll("[data-menu]")) {
    if (button === except) continue;
    $(button.dataset.menu).classList.add("hidden");
    button.setAttribute("aria-expanded", "false");
  }
}

function wire() {
  for (const name of ["undo", "redo", "remove", "flip", "replace", "clear"]) $(name).addEventListener("click", () => actions[name]());
  $("up").addEventListener("click", () => actions.move(-1));
  $("down").addEventListener("click", () => actions.move(1));
  $("fit").addEventListener("click", fitAll);
  $("toggle3d").addEventListener("click", toggle3d);
  $("open").addEventListener("click", attempt(showGallery));
  $("share").addEventListener("click", attempt(share));
  $("save").addEventListener("click", attempt(save));
  $("play").addEventListener("click", attempt(play));
  $("download").addEventListener("click", download);
  $("import").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", attempt(() => importFile($("import-file").files[0])));
  $("help").addEventListener("click", () => $("help-box").showModal());
  $("unlimited").addEventListener("click", () => { ed.unlimited = !ed.unlimited; render(); });
  $("complete").addEventListener("click", attempt(() => random("vallonne", ed.tiles)));
  for (const b of document.querySelectorAll("[data-style]")) b.addEventListener("click", attempt(() => random(b.dataset.style)));
  $("name").addEventListener("input", () => { ed.name = $("name").value.trim(); saveDraft(); });
  $("name").addEventListener("keydown", (ev) => { if (ev.key === "Enter") $("name").blur(); });
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.addEventListener("click", (ev) => { if (ev.target === dialog || ev.target.closest("[data-close]")) dialog.close(); });
  }
  for (const button of document.querySelectorAll("[data-menu]")) {
    button.addEventListener("click", () => {
      closeMenus(button);
      const open = !$(button.dataset.menu).classList.toggle("hidden");
      button.setAttribute("aria-expanded", open);
    });
  }
  document.addEventListener("click", (ev) => { // un clic ailleurs, ou sur un choix, ferme le menu
    if (!ev.target.closest("[data-menu]")) closeMenus();
  });
  document.addEventListener("keydown", onKey);
  window.addEventListener("hashchange", attempt(openHash));
  wireMap();
  wireProfile();
  $("box").addEventListener("wheel", (ev) => { // la molette fait défiler la boîte quand elle déborde
    if (!ev.deltaX && $("box").scrollWidth > $("box").clientWidth) { $("box").scrollLeft += ev.deltaY; ev.preventDefault(); }
  }, { passive: false });
  new ResizeObserver(() => { drawFaces(); requestDraw(); }).observe($("stage"));
}

// Le brouillon de la dernière visite, s'il est encore lisible ; sinon un parcours au hasard, prêt à jouer.
async function firstPlan() {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (draft && Array.isArray(draft.tiles)) {
      await ask("check", { tiles: draft.tiles });
      return { tiles: draft.tiles, name: String(draft.name || "") };
    }
  } catch (e) { /* brouillon abîmé ou stockage refusé */ }
  flash("Voici un parcours au hasard. Pour partir de zéro : ⋯ puis Nouveau parcours.");
  return { tiles: (await ask("random", { style: "vallonne" })).tiles, name: "" };
}

async function startEditor() {
  const [{ groups, faces }, { local }] = await Promise.all([ask("tiles"), ask("open")]);
  ed.faces = faces;
  ed.local = local;
  $("save").classList.toggle("hidden", !local);
  buildBox(groups);
  const plan = await firstPlan();
  ed.tiles = named(plan.tiles);
  ed.name = $("name").value = plan.name;
  wire();
  ed.view = fitted(layoutTiles(ed.tiles).cells);
  refresh();
  await openHash();
}

attempt(startEditor)();
