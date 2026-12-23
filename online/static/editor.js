"use strict";
// Éditeur de parcours : la page garde le parcours (liste de tuiles, sélection, annulation) ; le serveur dessine
// l'aperçu et vérifie le parcours à chaque modification (online/editor_api.py).

const UNDO_LIMIT = 100;
const DRAFT_KEY = "flamme-rouge-editeur"; // brouillon gardé par le navigateur : fermer la page ne perd rien
const HIT_RADIUS = 28; // distance au centre d'une case, en pixels, pour toucher une tuile sur la carte
const ed = {
  catalog: null, // tuiles de la boîte : faces, petites cartes
  side: "plat", // face affichée dans la palette
  mode: "add", // un clic dans la palette : "add" ajoute une tuile, "replace" change la tuile choisie
  tiles: [], selected: null, undo: [], redo: [],
  check: null, // dernière réponse du serveur (aperçu, profil, messages)
  checked: null, // les tuiles auxquelles elle correspond
  loose: new Map(), // petites cartes des tuiles « libres » (sans lettre), par contenu
  local: false, // serveur sur ce PC : on peut enregistrer dans « Mes parcours »
  name: "", // nom du parcours ouvert (proposé pour l'enregistrer)
  saved: [], // noms de « Mes parcours » (pour prévenir avant de remplacer un fichier)
  drag: null, // glisser-déposer : { from: numéro } (vignette) ou { letter } (palette)
};

async function edGet(path, params = {}) {
  const res = await fetch(path + "?" + new URLSearchParams(params));
  const data = await res.json().catch(() => ({ error: "Réponse illisible du serveur." }));
  if (!res.ok) throw new Error(data.error || "Erreur.");
  return data;
}

async function edPost(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: "Réponse illisible du serveur." }));
  if (!res.ok) throw new Error(data.error || "Erreur.");
  return data;
}

function showEditorError(err) {
  $("editor-error").textContent = err ? (err.message || String(err)) : "";
}

// ------------------------------------------------------------------ édition

const snapshot = () => ({ tiles: ed.tiles.slice(), selected: ed.selected, name: ed.name });

function restore(state) {
  ed.tiles = state.tiles;
  ed.selected = state.selected;
  // un nom tapé à la main reste ; il ne change que si on revient à un autre parcours ouvert
  if (state.name !== ed.name) { ed.name = state.name; $("save-name").value = state.name; }
}

function remember() {
  ed.undo.push(snapshot());
  if (ed.undo.length > UNDO_LIMIT) ed.undo.shift();
  ed.redo = [];
}

const cardTile = (letter) => ({ ...ed.catalog.cards[letter].tile });
const kindAt = (i) => (ed.tiles[i] || {}).kind;

// Pose une tuile à la place `at`. Le départ va toujours en tête et l'arrivée à la fin, à la place de l'ancienne.
function place(tile, at) {
  if (tile.kind === "start") {
    ed.tiles.splice(0, kindAt(0) === "start" ? 1 : 0, tile);
    ed.selected = 0;
    return;
  }
  const last = ed.tiles.length - 1;
  if (tile.kind === "finish") {
    if (kindAt(last) === "finish") ed.tiles[last] = tile;
    else ed.tiles.push(tile);
    ed.selected = null; // la suite s'ajoute juste avant l'arrivée
    return;
  }
  if (kindAt(last) === "finish") at = Math.min(at, last);
  if (kindAt(0) === "start") at = Math.max(at, 1);
  ed.tiles.splice(at, 0, tile);
  ed.selected = at;
}

const actions = {
  pick(letter) {
    remember();
    if (ed.mode === "replace" && ed.selected != null) ed.tiles[ed.selected] = cardTile(letter);
    else place(cardTile(letter), ed.selected == null ? ed.tiles.length : ed.selected + 1);
  },
  insertAt(letter, at) { remember(); place(cardTile(letter), at); },
  remove() {
    if (ed.selected == null) return;
    remember();
    ed.tiles.splice(ed.selected, 1);
    ed.selected = ed.tiles.length ? Math.min(ed.selected, ed.tiles.length - 1) : null;
  },
  // `to` : la place parmi les tuiles restantes, une fois la tuile `from` retirée
  moveTo(from, to) {
    if (from == null || to < 0 || to >= ed.tiles.length || to === from) return;
    remember();
    ed.tiles.splice(to, 0, ...ed.tiles.splice(from, 1));
    ed.selected = to;
  },
  move(delta) { if (ed.selected != null) actions.moveTo(ed.selected, ed.selected + delta); },
  flip() {
    const other = otherFace(ed.selected);
    if (!other) return;
    remember();
    ed.tiles[ed.selected] = cardTile(other);
  },
  clear() { if (ed.tiles.length) { remember(); ed.tiles = []; ed.selected = null; } },
  load(tiles, name) {
    remember();
    ed.tiles = tiles.slice(); ed.selected = null; ed.name = name || "";
    $("save-name").value = ed.name;
  },
  undo() { if (ed.undo.length) { ed.redo.push(snapshot()); restore(ed.undo.pop()); } },
  redo() { if (ed.redo.length) { ed.undo.push(snapshot()); restore(ed.redo.pop()); } },
};

function act(name, ...args) {
  showEditorError(null);
  actions[name](...args);
  refresh();
}

function select(i) {
  ed.selected = i;
  const letter = i == null ? null : letterOf(i);
  if (letter) ed.side = sideOf(letter); // la palette montre la face de la tuile choisie
  refresh();
}

// ------------------------------------------------------------------ affichage

function sideOf(letter) {
  return ed.catalog.sides.find((s) => s.letters.includes(letter)).key;
}

const looseKey = (tile) => [tile.kind, tile.direction || "", tile.cells].join("|");

// La lettre d'une tuile du parcours, ou null (tuile « libre » : pas dans la boîte).
function letterOf(i) {
  const tile = ed.tiles[i];
  if (!tile) return null;
  if (tile.letter && ed.catalog.cards[tile.letter]) return tile.letter;
  for (const [letter, card] of Object.entries(ed.catalog.cards)) {
    if (looseKey(card.tile) === looseKey(tile) && sideOf(letter) !== "peloton") return letter;
  }
  return null;
}

// L'autre face de la tuile (b ↔ B) ; les tuiles Peloton et les tuiles libres n'en ont pas.
function otherFace(i) {
  const letter = i == null ? null : letterOf(i);
  if (!letter) return null;
  const other = letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase();
  return other !== letter && ed.catalog.cards[other] ? other : null;
}

function toggleButtons(box, key, value) {
  for (const b of box.children) {
    b.classList.toggle("on", b.dataset[key] === value);
    b.setAttribute("aria-pressed", b.dataset[key] === value);
  }
}

// Les cartes ne sont redessinées que si la face change : le clavier garde sa place dans la palette.
function renderPalette() {
  const palette = $("palette");
  toggleButtons($("sides"), "side", ed.side);
  const side = ed.catalog.sides.find((s) => s.key === ed.side);
  if (palette.dataset.side !== ed.side) {
    palette.dataset.side = ed.side;
    palette.innerHTML = "";
    const [w, h] = ed.catalog.card_size;
    for (const letter of side.letters) {
      const card = ed.catalog.cards[letter];
      const canvas = el("canvas");
      palette.append(el("button", {
        class: "tile-card", title: card.label, "data-letter": letter, draggable: "true",
        "aria-label": `Tuile ${card.label}`,
        onclick: () => act("pick", letter),
        ondragstart: (ev) => startDrag(ev, { letter }),
        ondragend: endDrag,
      }, canvas));
      paint(canvas, card.prims, w, h);
    }
  }
  const used = new Set(ed.tiles.map((_, i) => letterOf(i)).filter(Boolean).map((l) => l.toLowerCase()));
  for (const b of palette.children) b.classList.toggle("used", used.has(b.dataset.letter.toLowerCase()));

  const replacing = ed.mode === "replace";
  toggleButtons($("modes"), "mode", ed.mode);
  const n = ed.selected == null ? null : ed.selected + 1;
  $("mode-note").textContent = replacing ?
    (n ? `Un clic remplace la tuile ${n}.` : "Choisis d'abord une tuile du parcours ; sans choix, le clic ajoute.") :
    n && kindAt(ed.selected) !== "finish" ? `Un clic pose la tuile après la tuile ${n}.` :
      "Un clic pose la tuile au bout du parcours, avant l'arrivée.";
}

function renderPlan() {
  const list = $("plan");
  const hadFocus = list.contains(document.activeElement);
  const scroll = list.scrollLeft;
  list.innerHTML = "";
  const current = ed.check && ed.checked === JSON.stringify(ed.tiles);
  const faulty = new Set(current ? ed.check.issues.filter((i) => i.level === "error").map((i) => i.tile) : []);
  const [w, h] = ed.catalog.card_size;
  ed.tiles.forEach((tile, i) => {
    const letter = letterOf(i);
    const label = letter ? ed.catalog.cards[letter].label : (current && ed.check.labels[i]) || "Tuile";
    const canvas = el("canvas");
    const item = el("li", {
      class: (i === ed.selected ? "selected" : "") + (faulty.has(i) ? " faulty" : ""), draggable: "true",
      ondragstart: (ev) => startDrag(ev, { from: i }),
      ondragend: endDrag,
    }, el("button", { class: "tile-card", title: label, "aria-label": `${i + 1} : ${label}`,
                      "aria-pressed": i === ed.selected,
                      onclick: () => select(i === ed.selected ? null : i) }, canvas),
    el("span", { class: "num" }, String(i + 1)));
    list.append(item);
    paint(canvas, letter ? ed.catalog.cards[letter].prims : ed.loose.get(looseKey(tile)), w, h);
  });
  if (!ed.tiles.length) list.append(el("li", { class: "muted small", style: "width:auto" }, "Le parcours est vide : pose une tuile de départ."));
  list.scrollLeft = scroll;
  const sel = list.querySelector(".selected");
  if (sel) { // la vignette choisie reste en vue, sans faire défiler la page
    if (sel.offsetLeft < list.scrollLeft + list.offsetLeft) list.scrollLeft = sel.offsetLeft - list.offsetLeft;
    const over = sel.offsetLeft - list.offsetLeft + sel.offsetWidth - list.clientWidth;
    if (over > list.scrollLeft) list.scrollLeft = over;
    if (hadFocus) sel.firstChild.focus({ preventScroll: true });
  }
  const i = ed.selected;
  $("up").disabled = i == null || i === 0;
  $("down").disabled = i == null || i === ed.tiles.length - 1;
  $("remove").disabled = i == null;
  $("flip").disabled = !otherFace(i);
  $("undo").disabled = !ed.undo.length;
  $("redo").disabled = !ed.redo.length;
  $("clear").disabled = $("download").disabled = !ed.tiles.length;
}

function renderCheck() {
  const c = ed.check;
  if (!c) return;
  const [w, h, ph] = c.size;
  paint($("ed-map"), c.preview, w, h);
  $("ed-profile").classList.toggle("hidden", !c.profile);
  if (c.profile) paint($("ed-profile"), c.profile, w, ph);
  $("summary").textContent = c.summary;
  const issues = $("issues");
  issues.innerHTML = "";
  for (const i of c.issues) {
    const text = (i.level === "error" ? "✖ " : "⚠ ") + i.text;
    issues.append(i.tile == null ? el("div", { class: i.level }, text) :
      el("button", { class: i.level, title: "Choisir cette tuile", onclick: () => select(i.tile) }, text));
  }
  if (!c.issues.length) {
    const loose = Object.keys(c.loose).length;
    issues.append(el("div", { class: "ok" }, !loose ? "✔ Parcours valide, conforme au contenu de la boîte." :
      `✔ Parcours valide. ${loose} tuile${loose > 1 ? "s" : ""} hors de la boîte (vignette « – »).`));
  }
  $("save").disabled = !c.playable;
}

function askCheck(tiles, selected) {
  const box = $("map-box");
  return edPost("/api/editor/check", { tiles, selected, size: [box.clientWidth, box.clientHeight] });
}

let checkSeq = 0;
async function refresh() {
  renderPlan();
  renderPalette();
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ tiles: ed.tiles, name: ed.name })); } catch (e) { /* stockage refusé */ }
  const seq = ++checkSeq;
  const sent = JSON.stringify(ed.tiles);
  try {
    const result = await askCheck(ed.tiles, ed.selected);
    if (seq !== checkSeq) return; // une modification plus récente est partie
    for (const [i, prims] of Object.entries(result.loose)) ed.loose.set(looseKey(ed.tiles[i]), prims);
    ed.check = result;
    ed.checked = sent;
    if (!ed.drag) renderPlan(); // pas pendant un glisser : la vignette tenue disparaîtrait
    renderCheck();
  } catch (e) { if (seq === checkSeq) showEditorError(e); }
}

// ------------------------------------------------------------------ carte : toucher une tuile

function tileAt(ev) {
  const c = ed.check;
  if (!c || ed.checked !== JSON.stringify(ed.tiles)) return null;
  const box = $("ed-map").getBoundingClientRect();
  const x = ((ev.clientX - box.left) * c.size[0]) / box.width, y = ((ev.clientY - box.top) * c.size[1]) / box.height;
  let best = null, nearest = HIT_RADIUS;
  c.spots.forEach((spot, i) => {
    for (let k = 0; k < spot.length; k += 2) {
      const d = Math.hypot(spot[k] - x, spot[k + 1] - y);
      if (d < nearest) { nearest = d; best = i; }
    }
  });
  return best;
}

// ------------------------------------------------------------------ glisser-déposer

function startDrag(ev, what) {
  ed.drag = what;
  ev.dataTransfer.effectAllowed = "move";
  ev.dataTransfer.setData("text/plain", what.letter || ""); // Firefox ne commence pas un glisser sans données
  if (what.from != null) ev.currentTarget.classList.add("dragged");
}

function endDrag() {
  if (!ed.drag) return;
  ed.drag = null;
  renderPlan();
}

// La place visée : avant ou après la vignette survolée ; ailleurs dans la bande, au bout.
function dropPlace(ev) {
  const li = ev.target.closest("#plan li");
  const i = li ? [...$("plan").children].indexOf(li) : -1;
  if (i < 0 || !ed.tiles.length) return { li: null, at: ed.tiles.length };
  const box = li.getBoundingClientRect();
  const after = ev.clientX > box.left + box.width / 2;
  return { li, after, at: i + (after ? 1 : 0) };
}

function clearDropMark() {
  for (const li of $("plan").children) li.classList.remove("drop-before", "drop-after");
}

function wireDrop() {
  const list = $("plan");
  list.addEventListener("dragover", (ev) => {
    if (!ed.drag) return;
    ev.preventDefault();
    clearDropMark();
    const { li, after } = dropPlace(ev);
    if (li) li.classList.add(after ? "drop-after" : "drop-before");
  });
  list.addEventListener("dragleave", clearDropMark);
  list.addEventListener("drop", (ev) => {
    if (!ed.drag) return;
    ev.preventDefault();
    const { at } = dropPlace(ev);
    const { from, letter } = ed.drag;
    ed.drag = null;
    if (letter) act("insertAt", letter, at);
    else act("moveTo", from, at > from ? at - 1 : at);
  });
}

// ------------------------------------------------------------------ clavier

function onKey(ev) {
  if (!ed.catalog || ev.altKey || ev.target.closest("input, select, textarea")) return;
  const key = ev.key.toLowerCase();
  let run = null;
  if (ev.ctrlKey || ev.metaKey) {
    if (key === "z") run = () => act(ev.shiftKey ? "redo" : "undo");
    else if (key === "y") run = () => act("redo");
  } else if (key === "arrowleft" || key === "arrowright") {
    const delta = key === "arrowleft" ? -1 : 1, last = ed.tiles.length - 1;
    if (ev.shiftKey) run = () => act("move", delta);
    else if (last >= 0) {
      run = () => select(ed.selected == null ? (delta > 0 ? 0 : last) : Math.min(last, Math.max(0, ed.selected + delta)));
    }
  } else if (key === "delete" || key === "backspace") run = () => act("remove");
  else if (key === "r") run = () => act("flip");
  else if (key === "escape") run = () => select(null);
  if (run) { ev.preventDefault(); run(); }
}

// ------------------------------------------------------------------ fichiers

async function fillOpenList() {
  const data = await edGet("/api/editor/open");
  ed.local = data.local;
  ed.saved = data.parcours.filter((p) => p.group === "Mes parcours").map((p) => p.label.toLowerCase());
  const list = $("open");
  list.innerHTML = "";
  list.append(el("option", { value: "" }, "— choisis un parcours —"));
  let group = null, optgroup = null;
  for (const p of data.parcours) {
    if (p.group !== group) { group = p.group; optgroup = el("optgroup", { label: group }); list.append(optgroup); }
    optgroup.append(el("option", { value: p.key }, p.label));
  }
  $("save").classList.toggle("hidden", !ed.local);
  $("save-note").textContent = ed.local ?
    "Les parcours enregistrés apparaissent dans le salon, rubrique « Mes parcours » (dossier parcours/ de ce PC)." :
    "Sur le site en ligne, télécharge le fichier ; « Importer » le rouvre ici. Pour le jouer dans un salon, " +
    "lance le jeu sur ton PC (python main.py) et enregistre-le.";
}

async function openTrack(key) {
  if (!key) return;
  showEditorError(null);
  try {
    const data = await edGet("/api/editor/load", { key });
    act("load", data.tiles, data.label === "exemple" ? "" : data.label);
  } catch (e) { showEditorError(e); }
  $("open").value = "";
}

async function importFile(file) {
  $("import-file").value = "";
  if (!file) return;
  showEditorError(null);
  try {
    let data = null;
    try { data = JSON.parse(await file.text()); } catch (e) { /* message ci-dessous */ }
    if (!data || !Array.isArray(data.tiles)) throw new Error("Ce fichier n'est pas un parcours Flamme Rouge.");
    if ((data.version || 1) < 2) throw new Error("Ce parcours vient d'une ancienne version : recrée-le dans l'éditeur.");
    await askCheck(data.tiles, null); // le serveur refuse un fichier abîmé : le parcours en cours reste intact
    act("load", data.tiles, file.name.replace(/\.json$/i, ""));
  } catch (e) { showEditorError(e); }
}

function download() {
  const text = JSON.stringify({ version: 2, tiles: ed.tiles }, null, 2);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const name = ($("save-name").value.trim() || ed.name || "mon_parcours").replace(/[\\/:*?"<>|]/g, "");
  const a = el("a", { href: url, download: name + ".json" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function save() {
  showEditorError(null);
  const name = $("save-name").value.trim();
  if (!name) { showEditorError("Choisis un nom pour le parcours."); $("save-name").focus(); return; }
  if (ed.saved.includes(name.toLowerCase()) && !confirm(`« ${name} » existe déjà dans « Mes parcours ». Le remplacer ?`)) return;
  try {
    const r = await edPost("/api/editor/save", { name, tiles: ed.tiles });
    ed.name = r.saved;
    $("save-name").value = r.saved;
    $("save-note").textContent = `« ${r.saved} » ${r.replaced ? "remplacé" : "enregistré"} : il est dans le salon, ` +
      "rubrique « Mes parcours » (un salon déjà ouvert le voit en rechargeant sa page).";
    await fillOpenList().catch(() => {});
  } catch (e) { showEditorError(e); }
}

// ------------------------------------------------------------------ démarrage

// Le brouillon de la dernière visite, s'il est encore lisible ; sinon le parcours d'exemple.
async function firstPlan() {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (draft && Array.isArray(draft.tiles)) {
      await askCheck(draft.tiles, null);
      return { tiles: draft.tiles, name: String(draft.name || "") };
    }
  } catch (e) { /* brouillon abîmé ou stockage refusé */ }
  return { tiles: (await edGet("/api/editor/load", { key: "exemple" })).tiles, name: "" };
}

async function startEditor() {
  try {
    ed.catalog = await edGet("/api/editor/tiles");
    await fillOpenList();
    const plan = await firstPlan();
    ed.tiles = plan.tiles;
    ed.name = $("save-name").value = plan.name;
  } catch (e) {
    showEditorError("Le serveur ne répond pas.");
    return;
  }
  for (const s of ed.catalog.sides) {
    $("sides").append(el("button", { "data-side": s.key, onclick: () => { ed.side = s.key; renderPalette(); } }, s.label));
  }
  for (const b of $("modes").children) b.addEventListener("click", () => { ed.mode = b.dataset.mode; renderPalette(); });
  for (const name of ["remove", "flip", "undo", "redo", "clear"]) $(name).addEventListener("click", () => act(name));
  $("up").addEventListener("click", () => act("move", -1));
  $("down").addEventListener("click", () => act("move", 1));
  $("ed-map").addEventListener("click", (ev) => select(tileAt(ev)));
  $("ed-map").addEventListener("mousemove", (ev) => $("ed-map").classList.toggle("over", tileAt(ev) != null));
  $("open").addEventListener("change", () => openTrack($("open").value));
  $("import").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", () => importFile($("import-file").files[0]));
  $("download").addEventListener("click", download);
  $("save").addEventListener("click", save);
  document.addEventListener("keydown", onKey);
  wireDrop();
  let timer = null, size = "";
  new ResizeObserver(() => { // la carte est dessinée à la taille de son cadre
    const now = $("map-box").clientWidth + "x" + $("map-box").clientHeight;
    if (now === size) return;
    size = now;
    clearTimeout(timer);
    timer = setTimeout(refresh, 150);
  }).observe($("map-box"));
  refresh();
}

startEditor();
