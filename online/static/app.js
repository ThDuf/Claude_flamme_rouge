"use strict";
// Flamme Rouge en ligne : accueil, salon, course. Le serveur envoie l'état ; on le redessine.
// Les outils de dessin ($, el, paint) sont dans draw.js, partagé avec l'éditeur de parcours.

const TEAM_FILL = ["#ff4d4f", "#3b82f6", "#22c55e", "#facc15", "#f472b6", "#f1f5f9"];
const TEAM_TEXT = ["#ff7b7d", "#6aa7ff", "#4ade80", "#fde047", "#f9a8d4", "#f8fafc"];
const LABEL_ON_FILL = ["#fff", "#fff", "#000", "#000", "#000", "#000"];
const POLL_MS = 600;
// téléphone tenu droit (mêmes conditions que dans style.css) : plateau en haut, cartes et bouton fixés en bas
const PHONE = window.matchMedia("(max-width: 700px) and (orientation: portrait)");
const DESKTOP = window.matchMedia("(min-width: 1000px)"); // ordinateur (comme dans style.css)

// ------------------------------------------------------------------ réseau

const session = { code: null, token: null, version: 0, camera: "", showPodium: true, info: null, state: null,
                  anim: null, playedAnim: null, animate: true,
                  view: null, // cadrage libre [échelle, x, y] (molette, ＋/－, glisser) ; null = caméra
                  iso: true, // vue 3D (par défaut, board3d.js) : la route arrive une fois par course (scene)
                  drawn3d: { race: false, preview: false }, // une première image 3D est dessinée (sinon : la roue)
                  scene: null, // {id, data} : la route 3D reçue du serveur (parcours du salon ou course)
                  board3d: null, previewBoard: null, // les vues Three.js de la course et du salon, une fois chargées
                  replay: { t: 0, playing: false, last: 0 }, // revoir la course : position dans l'historique
                  previewing: false, // un zoom est affiché en attendant le dessin net du serveur
                  picks: {}, picksKey: "", // cartes choisies (pas encore validées) pour chacun de mes coureurs
                  chatLast: 0, chatReady: false, chatUnread: 0, // chat : dernier message reçu, historique reçu, non lus
                  uncovered: "", // même écran : la main que l'équipe a dévoilée (« voir mes cartes »)
                  watch: false }; // écran partagé : la course sans aucune information d'un joueur

function store(key, value) {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch (e) { /* privé */ }
}
function load(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

async function api(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: session.code, token: session.token, ...body }),
  });
  const data = await res.json().catch(() => ({ error: "Réponse illisible du serveur." }));
  if (!res.ok) throw new Error(data.error || "Erreur.");
  return data;
}

async function get(path, params) {
  const res = await fetch(path + "?" + new URLSearchParams(params));
  const data = await res.json().catch(() => ({ error: "Réponse illisible du serveur." }));
  if (!res.ok) throw Object.assign(new Error(data.error || "Erreur."), { status: res.status });
  return data;
}

function showError(id, err) {
  $(id).textContent = err ? (err.message || String(err)) : "";
}

function riderTag(name, team) {
  return el("span", { class: "rider", style: `background:${TEAM_FILL[team]};color:${LABEL_ON_FILL[team]}` }, name);
}

// ------------------------------------------------------------------ écrans

function show(screen) {
  for (const id of ["home", "lobby", "race", "tour"]) $(id).classList.toggle("hidden", id !== screen);
  if (screen === "home") endOpening();
}

// La page de chargement d'un lien secret (posée par index.html) : elle couvre tout jusqu'au salon complet, vue 3D
// comprise ; une erreur ramène à l'accueil, donc l'enlève aussi.
const OPENING_MAX_MS = 20000; // le salon est là mais la 3D traîne : on le montre quand même
const opening = () => document.documentElement.classList.contains("opening");
function endOpening() {
  document.documentElement.classList.remove("opening");
}

// L'interface prend la couleur de l'équipe du joueur ; rouge d'origine (celui de style.css) pour un spectateur,
// sur l'accueil ou sur l'écran partagé. Le texte posé sur l'accent suit LABEL_ON_FILL (foncé sur jaune, blanc…).
function setAccent(team) {
  const style = document.documentElement.style;
  if (team == null || !TEAM_FILL[team]) {
    style.removeProperty("--accent");
    style.removeProperty("--on-accent");
  } else {
    style.setProperty("--accent", TEAM_FILL[team]);
    style.setProperty("--on-accent", LABEL_ON_FILL[team]);
  }
}

// Même écran : l'interface prend la couleur de l'équipe dont la main est à l'écran (celle qui choisit) ;
// entre deux choix, ou dans le salon, celle de l'équipe principale de l'appareil.
function accentTeam(state) {
  if (session.watch || !state.me) return null;
  if (state.race && state.me.teams && state.me.teams.length > 1) {
    const team = activeTeam(state.race);
    if (team != null) return team;
  }
  return state.me.team;
}

async function enter(code, token) {
  session.code = code;
  session.token = token;
  session.version = session.seenVersion = 0;
  session.view = null;
  resetChat();
  store("fr-session-" + code, token);
  history.replaceState(null, "", "?code=" + code);
  $("room-chip").innerHTML = "";
  $("room-chip").append("Partie ", el("b", {}, code));
  $("room-chip").classList.remove("hidden");
  poll();
}

async function onCreate() {
  showError("home-error", null);
  const name = $("name").value.trim();
  store("fr-name", name);
  try {
    const secret = new URLSearchParams(location.search).get("secret"); // un lien secret ouvre un parcours caché
    const r = await api("/api/create", secret ? { name, secret } : { name });
    enter(r.code, r.token);
  } catch (e) { showError("home-error", e); }
}

// un lien secret mène droit au salon : la partie se crée tout de suite, au dernier nom utilisé (sinon « Hôte »)
async function createFromSecret(secret) {
  const name = load("fr-name") || "Hôte";
  try {
    const r = await api("/api/create", { name, secret });
    setTimeout(endOpening, OPENING_MAX_MS);
    enter(r.code, r.token);
  } catch (e) {
    show("home");
    showError("home-error", e);
  }
}

async function onJoin() {
  showError("home-error", null);
  const name = $("name").value.trim();
  const code = $("code").value.trim().toUpperCase();
  store("fr-name", name);
  try {
    session.code = code;
    const r = await api("/api/join", { name, code });
    enter(r.code, r.token);
  } catch (e) { showError("home-error", e); }
}

// téléphone tenu droit : la hauteur de la carte à demander pour remplir sa place (largeur 520, voir rooms.PHONE_W)
function phoneLayout() {
  return PHONE.matches && !session.watch;
}
function phoneHeight() {
  const layer = $("map-layer");
  const height = layer.clientWidth ? (520 * layer.clientHeight) / layer.clientWidth : 440; // pas encore affichée
  return Math.min(Math.max(Math.round(height / 40) * 40, 200), 1000);
}
function phoneSizeChanged() { // la carte reçue n'a pas la taille de sa place
  const race = session.state && session.state.race;
  return phoneLayout() && !!race && !!$("map-layer").clientWidth && race.size[1] !== phoneHeight();
}

let pollTimer = null;
let pollSeq = 0; // seule la réponse à la dernière demande compte (un zoom peut partir pendant une autre demande)
async function poll() {
  clearTimeout(pollTimer);
  const seq = ++pollSeq;
  try {
    const params = { code: session.code, since: session.version, camera: session.camera };
    if (session.watch) params.watch = 1;
    else { params.token = session.token; params.chat = session.chatLast; } // les messages après le dernier reçu
    if (phoneLayout()) { // la carte au format du téléphone ; un dessin d'une autre taille est redemandé
      params.phone = phoneHeight();
      if (phoneSizeChanged()) params.since = session.version = 0;
    }
    if (session.view) params.view = session.view.map((v) => v.toFixed(2)).join(",");
    if (session.iso) params.scene = session.scene ? session.scene.id : "-"; // la route 3D, si on ne l'a pas
    const state = await get("/api/state", params);
    if (seq !== pollSeq) return; // une demande plus récente est partie : elle reprendra la boucle
    if (!state.same) {
      session.previewing = false;
      // dernière version vraiment reçue (un zoom remet `version` à 0 pour forcer un dessin, pas pour rejouer)
      const previousVersion = session.seenVersion || 0;
      const hadRace = !!(session.state && session.state.race && session.state.code === state.code);
      session.version = session.seenVersion = state.version;
      session.state = state;
      render(state, previousVersion, hadRace);
    }
    if (!session.watch) receiveChat(state.chat || []); // après render : on sait si le chat est affiché
  } catch (e) {
    if (seq !== pollSeq) return;
    if (e.status === 400 && session.watch) { // écran partagé : la partie n'existe plus
      $("subtitle").textContent = e.message;
      return;
    }
    if (e.status === 400) { // salon disparu ou jeton inconnu : retour à l'accueil
      store("fr-session-" + session.code, null);
      session.code = session.token = null;
      history.replaceState(null, "", location.pathname);
      $("room-chip").classList.add("hidden");
      show("home");
      setAccent(null);
      showError("home-error", e);
      return;
    }
  }
  pollTimer = setTimeout(poll, POLL_MS);
}

function render(state, previousVersion, hadRace) {
  setAccent(accentTeam(state));
  if (state.lobby) {
    session.anim = null;
    session.view = null; // le prochain parcours repart en vue complète
    if (state.lobby.scene) session.scene = { id: state.lobby.scene_id, data: state.lobby.scene };
    show("lobby");
    renderLobby(state);
  } else if (state.tour_results) {
    session.anim = null;
    session.view = null; // l'étape suivante repart en vue complète
    show("tour");
    renderTourResults(state);
  } else {
    if (state.race.scene) session.scene = { id: state.race.scene_id, data: state.race.scene };
    show("race");
    renderRace(state, previousVersion, hadRace);
    followStart(state);
    maybeShowTuto(state);
  }
}

// ------------------------------------------------------------------ tuto des règles

// Chaque joueur voit les règles au premier tour d'une course (pour un Tour : à la première étape seulement),
// une fois par course et par navigateur ; il les referme lui-même, et peut les revoir avec « ? Règles ».
function tutoKey(state) {
  return "fr-tuto-" + session.code + "-" + state.race.scene_id;
}

function maybeShowTuto(state) {
  const race = state.race;
  if (session.watch || !state.me.teams.length || race.finished || race.turn !== 1) return;
  if (race.tour && race.tour.stage > 1) return;
  if (load(tutoKey(state))) return;
  store(tutoKey(state), "1");
  openTuto();
}

function openTuto() {
  $("tuto").classList.remove("hidden");
  showTutoPage(1);
}

// les écrans du tuto : sur un téléphone, une partie à la fois ; ailleurs, les decks et les déplacements ensemble,
// puis les côtes et descentes. « C'est parti ! » n'apparaît que sur le dernier écran.
const TUTO_PHONE = matchMedia("(max-width: 700px), (max-height: 500px)"); // la même condition que dans style.css
const TUTO_NAMES = { 1: "Les decks", 2: "Les déplacements", 3: "Côtes et descentes" };

// affiche l'écran qui contient la partie `page`, toujours depuis le haut
function showTutoPage(page) {
  const tuto = $("tuto"), screens = TUTO_PHONE.matches ? [[1], [2], [3]] : [[1, 2], [3]];
  const at = screens.findIndex((parts) => parts.includes(page));
  tuto.dataset.page = String(page);
  for (const part of tuto.querySelectorAll(".tuto-page")) {
    part.classList.toggle("hidden", !screens[at].includes(Number(part.dataset.page)));
  }
  const prev = screens[at - 1], next = screens[at + 1];
  $("tuto-prev").classList.toggle("hidden", !prev);
  $("tuto-next").classList.toggle("hidden", !next);
  $("tuto-close").classList.toggle("hidden", !!next);
  tuto.querySelector(".tuto-hint").classList.toggle("hidden", !!next);
  if (prev) {
    const name = prev.length > 1 ? "Les bases" : TUTO_NAMES[prev[0]];
    $("tuto-prev").textContent = TUTO_PHONE.matches ? "◀" : "◀ " + name; // la place manque sur un téléphone
    $("tuto-prev").setAttribute("aria-label", "Page précédente : " + name);
    $("tuto-prev").onclick = () => showTutoPage(prev[0]);
  }
  if (next) {
    $("tuto-next").textContent = TUTO_NAMES[next[0]] + " ▶";
    $("tuto-next").onclick = () => showTutoPage(next[0]);
  }
  $("tuto-count").textContent = `${at + 1} / ${screens.length}`;
  tuto.scrollTop = 0;
  const button = next ? $("tuto-next") : $("tuto-close");
  button.focus({ preventScroll: true }); // sans cela, la page défilerait jusqu'au bouton, tout en bas
}

function closeTuto() {
  $("tuto").classList.add("hidden");
}

// schéma d'une phase : une rangée de cases, des jetons (moi = accent, les autres en gris) et une flèche
function figSvg(fig) {
  const W = 30, Y = 34, N = 7, x = (i) => 6 + i * W + W / 2;
  let body = "";
  for (let i = 0; i < N; i++) {
    body += `<rect x="${6 + i * W + 1}" y="${Y - 13}" width="${W - 2}" height="26" rx="3" fill="var(--panel)" stroke="var(--border)"/>`;
  }
  const token = (i, me) =>
    `<circle cx="${x(i)}" cy="${Y}" r="9" fill="${me ? "currentColor" : "var(--faint)"}" stroke="var(--bg)" stroke-width="2"/>`;
  const ghost = (i) => `<circle cx="${x(i)}" cy="${Y}" r="9" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/>`;
  const arrow = (a, b) => `<path d="M${x(a)} ${Y - 12} Q${(x(a) + x(b)) / 2} ${Y - 30 - (b - a) * 2} ${x(b)} ${Y - 14}"
    fill="none" stroke="var(--text)" stroke-width="2" stroke-dasharray="4 3" marker-end="url(#tuto-head-${fig})"/>`;
  const card = (cx, label, fatigue) => `<g transform="translate(${cx - 10} 54)"><rect width="20" height="27" rx="3"
    fill="${fatigue ? "#94a3b8" : "#f8fafc"}"/><text x="10" y="20" text-anchor="middle" font-size="16" font-weight="800"
    fill="#0f172a">${label}</text></g>`;
  if (fig === "move") body += token(0, true) + ghost(5) + arrow(0, 5) + card(x(0), "5");
  if (fig === "draft") body += token(1, true) + ghost(2) + token(3, false) + token(4, false) + arrow(1, 2);
  if (fig === "fatigue") body += token(2, false) + token(3, true) +
    `<text x="${x(4)}" y="${Y + 4}" text-anchor="middle" font-size="9" fill="var(--faint)">vide</text>` +
    `<text x="${x(3) - 20}" y="73" font-size="16" font-weight="800" fill="var(--text)">+</text>` + card(x(3), "2", true);
  return `<svg viewBox="0 0 ${12 + N * W} 84" aria-hidden="true"><defs><marker id="tuto-head-${fig}" viewBox="0 0 10 10"
    refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z"
    fill="var(--text)"/></marker></defs>${body}</svg>`;
}

// schémas des côtes et descentes : la route de profil, `road` = le terrain de chaque case (. plat, A côte, D descente),
// `me` = ma case, `to` = où j'arrive, `other` = un autre coureur, `card` = la carte jouée, `note` = à côté de la carte
const HILL_FIGS = {
  climb: { road: "..AAAAA", me: 0, to: 5, card: "7", note: "→ 5 cases" },
  climbdraft: { road: ".AAAAAA", me: 2, other: 4, note: "✕ on ne recolle pas" },
  descent: { road: "DDDD...", me: 0, to: 5, card: "2", fatigue: true, note: "→ 5 cases" },
  descentdraft: { road: "DDDDDDD", me: 2, to: 3, other: 4, note: "✓ on recolle" },
};

function hillSvg(name) {
  const fig = HILL_FIGS[name], W = 30, STEP = 5, HALF = 12;
  const fill = { ".": "var(--bg)", A: "var(--climb)", D: "var(--descent)" };
  const x = (k) => 6 + k * W; // le bord k, entre les cases k − 1 et k
  const heights = [0]; // l'altitude de chaque bord
  for (const kind of fig.road) heights.push(heights[heights.length - 1] + (kind === "A" ? STEP : kind === "D" ? -STEP : 0));
  const top = Math.max(...heights);
  const y = (k) => 36 + top - heights[k];
  const mid = (i) => [x(i) + W / 2, (y(i) + y(i + 1)) / 2];
  let body = "";
  [...fig.road].forEach((kind, i) => {
    body += `<path d="M${x(i) + 1} ${y(i) - HALF} L${x(i + 1) - 1} ${y(i + 1) - HALF} V${y(i + 1) + HALF} L${x(i) + 1} ${y(i) + HALF} Z"
      fill="${fill[kind]}" stroke="var(--border)" stroke-linejoin="round"/>`;
  });
  const token = (i, color) => `<circle cx="${mid(i)[0]}" cy="${mid(i)[1]}" r="9" fill="${color}" stroke="var(--bg)" stroke-width="2"/>`;
  body += token(fig.me, "currentColor");
  if (fig.other != null) body += token(fig.other, "var(--muted)");
  if (fig.to != null) {
    const [ax, ay] = mid(fig.me), [bx, by] = mid(fig.to);
    body += `<circle cx="${bx}" cy="${by}" r="9" fill="var(--bg)" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/>
      <path d="M${ax} ${ay - 13} Q${(ax + bx) / 2} ${Math.min(ay, by) - 16 - 6 * (fig.to - fig.me)} ${bx} ${by - 15}" fill="none" stroke="var(--text)"
        stroke-width="2" stroke-dasharray="4 3" marker-end="url(#tuto-head-${name})"/>`;
  }
  const base = 36 + top - Math.min(...heights) + HALF + 5; // sous la route : la carte et ce qu'elle donne
  if (fig.card) {
    body += `<rect x="11" y="${base}" width="20" height="27" rx="3" fill="${fig.fatigue ? "#94a3b8" : "#f8fafc"}"/>
      <text x="21" y="${base + 20}" text-anchor="middle" font-size="16" font-weight="800" fill="#0f172a">${fig.card}</text>`;
  }
  body += `<text x="${fig.card ? 38 : 111}" y="${base + 19}" text-anchor="${fig.card ? "start" : "middle"}" font-size="14"
    font-weight="700" fill="var(--text)">${fig.note}</text>`;
  return `<svg viewBox="0 0 222 ${base + 30}" aria-hidden="true"><defs><marker id="tuto-head-${name}" viewBox="0 0 10 10"
    refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z"
    fill="var(--text)"/></marker></defs>${body}</svg>`;
}

function setupTuto() {
  const tuto = $("tuto");
  for (const box of tuto.querySelectorAll("[data-values]")) {
    for (const v of box.dataset.values.split(",")) {
      box.append(el("div", { class: "mini-wrap" }, el("div", { class: "mini" }, v), el("span", { class: "mini-count" }, "×3")));
    }
  }
  for (const fig of tuto.querySelectorAll("[data-fig]")) {
    fig.innerHTML = HILL_FIGS[fig.dataset.fig] ? hillSvg(fig.dataset.fig) : figSvg(fig.dataset.fig);
  }
  $("tuto-close").addEventListener("click", closeTuto);
  $("tuto-cross").addEventListener("click", closeTuto);
  $("tuto-open").addEventListener("click", openTuto);
  TUTO_PHONE.addEventListener("change", () => { // téléphone tourné, fenêtre redimensionnée
    if (!tuto.classList.contains("hidden")) showTutoPage(Number(tuto.dataset.page));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !tuto.classList.contains("hidden")) closeTuto();
  });
}

// ------------------------------------------------------------------ salon

// le menu simple d'un parcours caché : la vue 3D d'emblée (sans changer le réglage enregistré du navigateur)
function forceIso() {
  if (session.iso) return;
  session.iso = true;
  paintIsoButton();
  load3d();
  session.version = 0; // on redemande l'état : la route 3D part avec lui
}

function renderLobby(state) {
  const lobby = state.lobby;
  const host = state.me.host;
  $("lobby").classList.toggle("simple-menu", !!lobby.simple_menu);
  $("parcours-title").textContent = lobby.simple_menu ? lobby.parcours_label : "Parcours";
  if (lobby.simple_menu) forceIso();
  for (const opt of $("teams").options) opt.hidden = !!lobby.max_teams && Number(opt.value) > lobby.max_teams;
  $("subtitle").textContent = "Salon";
  $("lobby-code").textContent = state.code;
  $("share").value = location.origin + location.pathname + "?code=" + state.code;

  const seats = $("seats");
  seats.innerHTML = "";
  for (const seat of lobby.seats) {
    const row = el("div", { class: "seat" }, el("span", { class: "dot", style: `background:${TEAM_FILL[seat.team]}` }),
      el("b", {}, `Équipe ${seat.team + 1}`), el("span", { class: "muted" }, seat.color));
    const who = el("span", { class: "who" });
    if (seat.kind === "joueur") {
      if (seat.player) who.append(seat.player === state.me.name ? el("b", {}, seat.player + " (toi)") : seat.player);
      else who.append(el("span", { class: "muted" }, "libre (sinon IA)"));
    } else {
      who.append(el("span", { class: "muted" }, session.info.seat_kinds[seat.kind]));
    }
    row.append(who);
    const mine = state.me.teams.includes(seat.team);
    if (seat.kind === "joueur" && !seat.player) {
      row.append(el("button", { onclick: () => seatAction(seat.team) },
        state.me.teams.length ? "Changer" : "Prendre"));
      if (state.me.teams.length) {
        row.append(el("button", { title: "Cette équipe se joue aussi sur cet appareil",
          onclick: () => seatAction(seat.team, { also: true }) }, "+ Ici aussi"));
      }
    } else if (mine) {
      row.append(state.me.teams.length > 1 ?
        el("button", { onclick: () => seatAction(seat.team, { drop: true }) }, "Lâcher") :
        el("button", { onclick: () => seatAction(null) }, "Quitter"));
    }
    if (host) {
      const select = el("select", { class: "seat-kind", onchange: (ev) => changeSeat(seat.team, ev.target.value) });
      const kinds = ["joueur", "ia"].concat(lobby.extensions.includes("peloton") ? ["peloton", "muscle"] : []);
      for (const k of kinds) {
        const opt = el("option", { value: k }, session.info.seat_kinds[k]);
        if (k === seat.kind) opt.selected = true;
        select.append(opt);
      }
      row.append(select);
    }
    seats.append(row);
  }
  $("players").textContent = state.players.map((p) => p.name + (p.host ? " (hôte)" : "") +
    (p.team == null ? " · spectateur" : p.teams.length > 1 ? ` · ${p.teams.length} équipes sur un écran` : ""))
    .join(", ");

  const tour = lobby.mode === "tour";
  $("host-settings").classList.toggle("hidden", !host);
  $("teams").classList.toggle("hidden", !host);
  $("guest-settings").textContent = host ? "" :
    (tour ? `Grand Tour de ${lobby.tour_stages.length} étapes : ` +
            lobby.tour_stages.map((s) => s.label).join(", ") +
            (lobby.rest_after ? ` (repos après l'étape ${lobby.rest_after})` : "") + " · " :
            `${lobby.parcours_label} · `) +
    `${lobby.teams} équipes` + (lobby.simple_menu ? (lobby.extensions.includes("meteo") ? " · météo" : "") : " · " +
    (lobby.extensions.length ? "extensions : " + lobby.extensions.join(", ") : "jeu de base")) +
    (lobby.breakaway_available && lobby.breakaway ? " · variante Échappée" : "") +
    " — l'hôte règle la partie.";
  if (host) {
    addHiddenParcours(lobby.hidden_parcours || []);
    if (document.activeElement !== $("parcours")) $("parcours").value = lobby.parcours;
    if (document.activeElement !== $("teams")) $("teams").value = String(lobby.teams);
    for (const box of $("extensions").querySelectorAll("input")) box.checked = lobby.extensions.includes(box.value);
    $("breakaway").checked = lobby.breakaway;
    $("simple-meteo-box").checked = lobby.extensions.includes("meteo");
  }
  $("simple-meteo").classList.toggle("hidden", !(host && lobby.simple_menu));
  $("breakaway-row").classList.toggle("hidden", !(host && lobby.breakaway_available));
  const [w, h, ph] = lobby.preview_size;
  paint($("preview"), lobby.preview.map, w, h);
  paint($("preview-profile"), lobby.preview.profile, w, ph);
  const shown3d = showPreview3d();
  $("preview3d").classList.toggle("hidden", !shown3d);
  setLoading3d("preview3d", session.iso && !(shown3d && session.drawn3d.preview));
  $("lobby-details").textContent = `${lobby.parcours_label} · ${lobby.details}`;
  $("start").classList.toggle("hidden", !host);
  renderTourSettings(lobby, host);
}

// Grand Tour dans le salon : la liste des étapes (▲ ▼ ✕), le jour de repos
function renderTourSettings(lobby, host) {
  const tour = lobby.mode === "tour";
  for (const b of $("mode").querySelectorAll("button")) b.classList.toggle("on", b.dataset.mode === lobby.mode);
  $("tour-settings").classList.toggle("hidden", !(host && tour));
  const enough = !tour || lobby.tour_stages.length >= lobby.min_stages;
  $("start").textContent = tour ? "▶ Lancer le Tour" : "▶ Lancer la course";
  $("start").disabled = !enough;
  $("start").title = enough ? "" : `Un Tour compte au moins ${lobby.min_stages} étapes`;
  if (!host || !tour) return;
  const keys = lobby.tour_stages.map((s) => s.key);
  const list = $("tour-list");
  list.innerHTML = "";
  lobby.tour_stages.forEach((stage, i) => {
    const move = (delta) => {
      const order = keys.slice();
      [order[i], order[i + delta]] = [order[i + delta], order[i]];
      settings({ tour_stages: order });
    };
    const row = el("div", { class: "row" }, el("span", { class: "label" }, stage.label),
      el("button", { title: "Plus tôt", onclick: () => move(-1), ...(i ? {} : { disabled: "" }) }, "▲"),
      el("button", { title: "Plus tard", onclick: () => move(1), ...(i < keys.length - 1 ? {} : { disabled: "" }) }, "▼"),
      el("button", { title: "Enlever", onclick: () => settings({ tour_stages: keys.filter((_, j) => j !== i) }) }, "✕"));
    list.append(el("li", {}, row));
  });
  if (!keys.length) {
    list.append(el("p", { class: "muted small" },
      `Aucune étape : choisis un parcours ci-dessus, puis « Ajouter ce parcours au Tour » (au moins ${lobby.min_stages}).`));
  }
  $("tour-add").disabled = keys.length >= lobby.max_stages;
  const rest = $("rest-after");
  rest.innerHTML = "";
  rest.append(el("option", { value: "0" }, "aucun"));
  for (let n = 1; n < keys.length; n++) rest.append(el("option", { value: String(n) }, String(n)));
  rest.value = String(lobby.rest_after || 0);
  $("tour-count").textContent = `${keys.length} étape${keys.length > 1 ? "s" : ""}` +
    (enough ? "" : ` · encore ${lobby.min_stages - keys.length} au moins`);
}

// les parcours cachés que ce salon a ouverts (lien secret) : ajoutés en tête de la liste, une seule fois
function addHiddenParcours(list) {
  const select = $("parcours");
  for (const p of list) {
    if ([...select.options].some((o) => o.value === p.key)) continue;
    let group = [...select.querySelectorAll("optgroup")].find((g) => g.label === p.group);
    if (!group) {
      group = el("optgroup", { label: p.group });
      select.prepend(group);
    }
    group.append(el("option", { value: p.key }, p.label));
  }
}

function buildSettings() {
  const parcours = $("parcours");
  let group = null;
  let optgroup = null;
  for (const p of session.info.parcours) {
    if (p.group !== group) {
      group = p.group;
      optgroup = el("optgroup", { label: group });
      parcours.append(optgroup);
    }
    optgroup.append(el("option", { value: p.key }, p.label));
  }
  parcours.addEventListener("change", () => settings({ parcours: parcours.value }));
  const teams = $("teams");
  for (let n = 2; n <= 6; n++) teams.append(el("option", { value: n }, `${n} équipes`));
  teams.addEventListener("change", () => settings({ teams: Number(teams.value) }));
  const meteo = session.info.extensions.find((e) => e.key === "meteo"); // menu simple : une petite case à part
  $("simple-meteo").title = meteo ? meteo.description : "";
  $("simple-meteo-box").addEventListener("change", (ev) => settings({ extensions: ev.target.checked ? ["meteo"] : [] }));
  for (const ext of session.info.extensions) {
    const box = el("input", { type: "checkbox", value: ext.key });
    box.addEventListener("change", () => {
      const chosen = [...$("extensions").querySelectorAll("input:checked")].map((b) => b.value);
      settings({ extensions: chosen });
    });
    $("extensions").append(el("label", { class: "ext", title: ext.description }, box, ext.label));
  }
  $("breakaway").addEventListener("change", () => settings({ breakaway: $("breakaway").checked }));
  // Grand Tour
  for (const b of $("mode").querySelectorAll("button")) b.addEventListener("click", () => settings({ mode: b.dataset.mode }));
  const stageKeys = () => session.state.lobby.tour_stages.map((s) => s.key);
  $("tour-add").addEventListener("click", () => settings({ tour_stages: stageKeys().concat([$("parcours").value]) }));
  $("tour-official").addEventListener("click", () => settings({
    tour_stages: session.info.parcours.filter((p) => p.group === "Parcours officiels").map((p) => p.key).slice(0, 6) }));
  $("tour-clear").addEventListener("click", () => settings({ tour_stages: [] }));
  $("rest-after").addEventListener("change", () => settings({ rest_after: Number($("rest-after").value) }));
  $("tour-next").addEventListener("click", () => {
    const r = session.state && session.state.tour_results;
    if (r) tourNext(r.stage, "results", "tour-error");
  });
  $("tour-quit").addEventListener("click", () => {
    if (confirm("Abandonner le Tour et revenir au salon ?")) backToLobby("tour-error");
  });
}

async function tourNext(stage, screen, errorId) {
  showError(errorId, null);
  try { await api("/api/tour_next", { stage, screen }); poll(); } catch (e) { showError(errorId, e); poll(); }
}

async function backToLobby(errorId) {
  showError(errorId, null);
  try { await api("/api/lobby", {}); poll(); } catch (e) { showError(errorId, e); }
}

// ------------------------------------------------------------------ Grand Tour : résultats et classement final

const JERSEY_COLORS = { jaune: "#facc15", vert: "#22c55e" };

function jerseyDot(jersey) {
  return el("span", { class: "jersey-dot " + jersey, style: JERSEY_COLORS[jersey] ? `background:${JERSEY_COLORS[jersey]}` : "" });
}

// Un petit tableau : un titre, puis des lignes de cellules (texte, ou nœud HTML).
function tourTable(title, rows, empty = "—") {
  const box = el("div", { class: "card tour-table" }, el("h3", {}, title));
  const table = el("table");
  for (const row of rows) {
    const tr = el("tr");
    row.forEach((cell, i) => {
      const td = el("td", { class: i === 0 && typeof cell === "string" && /^\d+\.$/.test(cell) ? "n" : "" });
      if (cell && cell.wide) { td.className = "wide"; td.append(cell.wide); } else td.append(cell == null ? "" : cell);
      tr.append(td);
    });
    table.append(tr);
  }
  box.append(rows.length ? table : el("div", { class: "muted" }, empty));
  return box;
}

function renderTourResults(state) {
  const r = state.tour_results;
  $("subtitle").textContent = r.finished ? "Fin du Tour" : `Grand Tour · étape ${r.stage}/${r.stages}`;
  $("tour-badge").textContent = r.finished ? "FIN DU TOUR" : `ÉTAPE ${r.stage} / ${r.stages}`;
  $("tour-title").textContent = r.name;
  const tag = (x) => riderTag(x.name, x.team);

  const final = $("tour-final");
  final.innerHTML = "";
  final.classList.toggle("hidden", !r.final);
  if (r.final) {
    final.append(tourTable("Classement du Tour (Points de Tour)", r.final.ranking.map((t, i) =>
      [`${i + 1}.`, el("b", { style: `color:${TEAM_TEXT[t.team]}` }, t.label), `${t.points} PT`, { wide: t.detail }])));
    final.append(el("div", { class: "winner", style: `color:${TEAM_TEXT[r.final.winner_team]}` },
      `★ ${r.final.winner} remporte le Tour !`));
  }

  const col1 = $("tour-col1"), col2 = $("tour-col2"), col3 = $("tour-col3");
  for (const col of [col1, col2, col3]) col.innerHTML = "";
  col1.append(tourTable("Arrivée de l'étape", r.arrival.map((x, i) => [`${i + 1}.`, tag(x), x.time, x.gap])));
  col1.append(tourTable("Jetons pris", r.tokens.map((x) => [tag(x), x.text])));
  col2.append(tourTable(r.finished ? "Classement général final" : "Classement général (temps)",
    r.gc.map((x, i) => [`${i + 1}.`, tag(x), x.time, x.gap, x.jersey ? jerseyDot(x.jersey) : ""])));
  col2.append(tourTable("Maillots", r.jerseys.map((x) => [jerseyDot(x.jersey), x.label, tag(x)])));
  if (!r.finished) {
    col3.append(tourTable("Points de Tour (podiums + repos)", r.points.map((t) =>
      [el("b", { style: `color:${TEAM_TEXT[t.team]}` }, t.label), `${t.points} PT`, { wide: t.detail }])));
  }
  col3.append(tourTable("Sprint", r.sprint.map((x) => [tag(x), `${x.points} pts`])));
  col3.append(tourTable("Montagne", r.mountain.map((x) => [tag(x), `${x.points} pts`])));
  $("tour-notes").innerHTML = "";
  for (const note of r.notes) $("tour-notes").append(el("div", {}, note));

  const next = $("tour-next");
  next.classList.toggle("hidden", r.finished);
  next.textContent = `Étape ${r.stage + 1} : ${r.next || ""} ▶`;
  next.disabled = !state.me.teams.length;
  next.title = state.me.teams.length ? "" : "Les spectateurs ne font pas avancer le Tour";
  const quit = $("tour-quit");
  quit.classList.toggle("hidden", !state.me.host);
  quit.textContent = r.finished ? "Revenir au salon" : "⟵ Abandonner le Tour";
  quit.classList.toggle("primary", r.finished);
}

// les points d'un sprint ou d'un col : ceux déjà pris sont barrés
const spotValues = (s) => el("span", { class: "spot-values" },
  ...s.values.map((v, i) => el("b", { class: i < s.taken ? "taken" : "" }, String(v))));

// les cases à points à cet instant : pendant un déplacement, un point est barré quand un coureur entre sur la case
function liveSpots(race, positions) {
  if (!race.tour) return [];
  const coming = (r, s) => positions[r.name] && r.position >= s.square && positions[r.name][0] < s.square - 0.5;
  return race.tour.spots.map((s) => {
    const short = race.riders.filter((r) => coming(r, s)).length;
    return { ...s, taken: Math.min(s.values.length, Math.max(0, s.passed - short)) };
  });
}

function strikeSpots(spots) { // la ligne au-dessus de la carte suit aussi
  document.querySelectorAll("#tour-info .spot-values").forEach((box, k) => {
    [...box.children].forEach((b, i) => b.classList.toggle("taken", !!spots[k] && i < spots[k].taken));
  });
}

// Pendant une étape du Tour : le numéro de l'étape, les maillots et le haut du général
function renderTourInfo(race) {
  const box = $("tour-info");
  box.innerHTML = "";
  box.classList.toggle("hidden", !race.tour);
  if (!race.tour) return;
  const t = race.tour;
  box.append(el("span", { class: "stage" }, `Grand Tour · étape ${t.stage}/${t.stages} : ${t.name}`));
  for (const s of t.spots) { // où prendre des points, comme sur la carte
    box.append(el("span", { class: "tour-spot" },
      jerseyDot(s.jersey), `${s.label} : ${s.finish ? "arrivée" : "case " + s.square} `, spotValues(s)));
  }
  for (const j of t.jerseys) {
    box.append(el("span", { title: j.label }, jerseyDot(j.jersey), riderTag(j.name, j.team), ` ${j.detail}`));
  }
  if (t.gc.length) {
    const gc = el("span", { class: "muted" }, "Général : ");
    t.gc.forEach((g, i) => gc.append(i ? " · " : "", riderTag(g.name, g.team), ` ${g.gap || g.time}`));
    box.append(gc);
  }
}

// Panneau « Tour » (bord droit) : où en est le Tour, puis une page à la fois (l'étape, les coureurs, les équipes).
// En vert : ce qui est gagné dans l'étape en cours.
function renderStandings(race) {
  const open = !!(race.tour && session.standingsOpen);
  $("standings-tab").classList.toggle("hidden", !race.tour);
  $("standings-panel").classList.toggle("hidden", !open);
  if (!open) return;
  const t = race.tour, live = t.live, page = session.standingsPage || "riders";
  $("standings-title").textContent = `Étape ${t.stage} sur ${t.stages}`;
  $("standings-stage").textContent = t.name;
  const steps = $("standings-steps");
  steps.innerHTML = "";
  for (let i = 1; i <= t.stages; i++) steps.append(el("span", { class: i < t.stage ? "done" : i === t.stage ? "now" : "" }));
  for (const b of document.querySelectorAll(".standings-pages button")) {
    b.classList.toggle("on", b.dataset.page === page);
    b.setAttribute("aria-pressed", b.dataset.page === page ? "true" : "false");
  }
  const body = $("standings-body");
  body.innerHTML = "";
  const names = Object.fromEntries(race.lineup.map((l) => [l.team, l.who]));
  body.append(...{ stage: standingsStage, riders: standingsRiders, teams: standingsTeams }[page](live, names));
}

const standingsNote = (text) => el("p", { class: "muted small standings-note" }, ...[].concat(text));

// un coureur : sa pastille, puis le nom de son joueur
function standingsWho(x, names) {
  return el("div", { class: "standings-who" }, riderTag(x.name, x.team), el("span", {}, names[x.team] || ""));
}

// `head` : les titres des colonnes ; dans un classement (numéros en premier), le premier est en gras
function standingsTable(head, rows) {
  const ranked = head[1] !== "Vainqueur" && rows.length && rows[0][0]; // ni les jetons ni les étapes passées
  const table = el("table", { class: "standings-table" + (ranked ? " ranked" : "") });
  table.append(el("tr", {}, ...head.map((h) => el("th", {}, h))));
  for (const row of rows) table.append(el("tr", {}, ...row.map((cell) => el("td", {}, cell))));
  return table;
}

function standingsPoints(points, gain) {
  const box = el("span", { class: points ? "" : "faint" }, points ? String(points) : "–");
  if (gain) box.append(el("span", { class: "gain", title: "Gagné dans cette étape" }, ` +${gain}`));
  return box;
}

function standingsStage(live, names) {
  const out = [el("h3", {}, "Arrivée")];
  if (live.arrival.length) {
    out.push(standingsTable(["", "Coureur", "Temps", "Écart"],
      live.arrival.map((x, i) => [String(i + 1), standingsWho(x, names), x.time, x.gap])));
  } else out.push(standingsNote("Personne n'a encore passé la ligne."));
  if (live.racing.length && live.arrival.length) {
    out.push(el("div", { class: "standings-racing" }, el("span", { class: "muted small" }, "Encore en course"),
      ...live.racing.map((x) => riderTag(x.name, x.team))));
  }
  out.push(el("h3", {}, "Jetons pris"));
  if (live.tokens.length) {
    out.push(standingsTable(["", "Coureur", "Points"], live.tokens.map((x) => ["", standingsWho(x, names), x.text])));
  } else out.push(standingsNote("Aucun jeton pris pour l'instant."));
  if (live.past.length) {
    out.push(el("h3", {}, "Étapes passées"));
    out.push(standingsTable(["", "Vainqueur", "Étape"],
      live.past.map((x) => [String(x.stage), standingsWho(x, names), x.stage_name])));
  }
  return out;
}

// sous un classement : les points en vert sont déjà dans le total
const standingsGainNote = (gained) => gained ? [standingsNote([el("span", { class: "gain" }, "+"),
  " : gagné dans cette étape, déjà compté dans le total."])] : [];

// un seul tableau pour les trois classements : on touche un titre de colonne pour classer par temps, sprint ou montagne
function standingsRiders(live, names) {
  const sort = session.standingsSort || "time";
  const riders = live.riders.slice(); // déjà dans l'ordre du général
  if (sort !== "time") riders.sort((a, b) => b[sort] - a[sort]);
  const title = (key, jersey, text) => el("button", { class: "standings-sort" + (sort === key ? " on" : ""),
    title: "Classer par " + text.toLowerCase(), "aria-pressed": sort === key ? "true" : "false",
    onclick: () => { session.standingsSort = key; renderStandings(session.state.race); } }, jerseyDot(jersey), text);
  const rows = riders.map((x, i) => [String(i + 1),
    el("div", { class: "standings-who" }, riderTag(x.name, x.team), x.jersey ? jerseyDot(x.jersey) : "",
      el("span", {}, names[x.team] || "")),
    x.gap || x.time || "–", standingsPoints(x.sprint, x.sprint_gain), standingsPoints(x.mountain, x.mountain_gain)]);
  return [standingsTable(["", "Coureur", title("time", "jaune", "Temps"), title("sprint", "vert", "Sprint"),
    title("mountain", "pois", "Mont.")], rows),
  ...standingsGainNote(live.riders.some((x) => x.sprint_gain || x.mountain_gain)),
  standingsNote(live.past.length ? `Temps : à la fin de l'étape ${live.past.length}. Touche un titre pour changer de classement.`
    : "Les temps arrivent à la fin de la première étape.")];
}

function standingsTeams(live) {
  return [standingsTable(["", "Équipe", "Points de Tour"], live.teams.map((x, i) =>
    [String(i + 1), el("b", { style: `color:${TEAM_TEXT[x.team]}` }, x.label), standingsPoints(x.points, x.gain)])),
  ...standingsGainNote(live.teams.some((x) => x.gain)),
  standingsNote("L'équipe qui a le plus de Points de Tour gagne le Tour. Podium d'étape : 3, 2 et 1 points ; " +
    "les classements donnent un bonus à la fin.")];
}

async function settings(change) {
  showError("lobby-error", null);
  try { await api("/api/settings", change); poll(); } catch (e) { showError("lobby-error", e); poll(); }
}

async function changeSeat(team, kind) {
  const seats = session.state.lobby.seats.map((s) => s.kind);
  seats[team] = kind;
  settings({ seats });
}

async function seatAction(team, options = {}) {
  showError("lobby-error", null);
  try { await api("/api/seat", { team, ...options }); poll(); } catch (e) { showError("lobby-error", e); }
}

// ------------------------------------------------------------------ même écran, main cachée
// Plusieurs équipes jouées sur cet appareil : on ne montre les cartes que d'une
// équipe à la fois, après un écran « passe l'appareil ». Toujours actif dès qu'un appareil tient deux équipes.

function secretActive(state) {
  return state.me.teams.length > 1;
}

// L'équipe dont la main est à l'écran : celle qui doit choisir maintenant (ordre des équipes du joueur).
function activeTeam(race) {
  if (race.bid) return race.bid.stage === "rider" ? race.bid.riders[0].team : race.rider.team;
  return race.hands.length ? race.hands[0].team : null;
}

// Rien n'est montré tant que l'équipe n'a pas cliqué « Voir mes cartes » pour ce choix-là.
function coverKey(race, team) {
  return `${race.turn}|${race.phase}|${team}|` + (race.bid ? `${race.bid.stage}${race.bid.round || ""}` : "");
}

function renderCover(race, team) {
  const hand = $("hand");
  hand.innerHTML = "";
  hand.classList.add("stacked");
  $("hand-title").innerHTML = "";
  $("hand-title").append("Passe l'appareil à l'", el("b", { style: `color:${TEAM_TEXT[team]}` },
    `équipe ${team + 1}`), ".");
  hand.append(el("button", { class: "primary big validate",
    onclick: () => { session.uncovered = coverKey(race, team); renderRace(session.state); } },
    `Équipe ${team + 1} : voir mes cartes`));
}

// ------------------------------------------------------------------ animations (mouvement, aspiration, météo)
// Mêmes calculs que flamme_rouge/animation.py et les effets météo de boardview.py : le serveur envoie la géométrie
// de la route (bords droit et gauche de chaque case, en pixels) et celle du profil ; on anime ici, à ~30 images/s.

const MOVE_DURATION = 0.6, MOVE_GAP = 0.08, MOVE_TOTAL_MAX = 4.5, SLIPSTREAM_DURATION = 0.7;
const frac = (x) => x - Math.floor(x);
const ease = (t) => { t = Math.min(Math.max(t, 0), 1); return t * t * (3 - 2 * t); };

function mix(c1, c2, f) { // couleur entre c1 (f = 0) et c2 (f = 1), comme boardview._mix
  f = Math.min(Math.max(f, 0), 1);
  const a = [1, 3, 5].map((i) => parseInt(c1.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(c2.slice(i, i + 2), 16));
  return "#" + a.map((x, i) => Math.round(x + (b[i] - x) * f).toString(16).padStart(2, "0")).join("");
}

function roadPoint(road, progress, lane) { // comme geometry.point_on_road + SquareGeom.lane_center
  const last = road.length - 1;
  progress = Math.min(Math.max(progress, 0), last);
  const i = Math.min(Math.floor(progress), Math.max(last - 1, 0));
  const f = progress - i;
  const at = (row) => {
    const [rx, ry, lx, ly, lanes] = row;
    const g = (lane + 0.5) / lanes;
    return [rx + (lx - rx) * g, ry + (ly - ry) * g];
  };
  const here = at(road[i]);
  if (last === 0) return here;
  const next = at(road[i + 1]);
  return [here[0] + (next[0] - here[0]) * f, here[1] + (next[1] - here[1]) * f];
}

function makeAnimation(data) { // comme movement_animation / slipstream_animation
  let moves = data.moves.slice();
  let duration = SLIPSTREAM_DURATION, stagger = 0;
  if (data.kind === "movement") {
    moves.sort((a, b) => b.from[0] - a.from[0] || a.from[1] - b.from[1]); // le plus avancé part en premier
    duration = Math.min(MOVE_DURATION, MOVE_TOTAL_MAX / Math.max(moves.length, 1) - MOVE_GAP);
    stagger = duration + MOVE_GAP;
  }
  return {
    kind: data.kind, moves, duration, stagger,
    total: moves.length ? stagger * (moves.length - 1) + duration : 0,
    positions(t) {
      const out = {};
      moves.forEach((m, k) => {
        const e = ease((t - k * stagger) / duration);
        out[m.name] = [m.from[0] + (m.to[0] - m.from[0]) * e, m.from[1] + (m.to[1] - m.from[1]) * e];
      });
      return out;
    },
  };
}

function cyclistShapes(shapes, cx, cy, radius, font, r, facing) { // vue 3D : comme boardview._iso_cyclist
  const c = session.info.colors, cy_ = c.cyclist;
  const u = radius * 0.95, body = TEAM_FILL[r.team], stroke = Math.max(1, u * 0.16);
  const at = (x, y) => [cx + facing * x * u, cy - y * u];
  const line = (a, b, color, width) => shapes.push(["line", ...at(...a), ...at(...b), color, width]);
  shapes.push(["oval", cx - u * 1.2 + 2, cy - u * 0.28 + 1, cx + u * 1.2 + 2, cy + u * 0.28 + 1, c.shadow, "", 0]);
  const wr = 0.42;
  for (const hub of [-0.58, 0.58]) {
    const [x, y] = at(hub, wr);
    shapes.push(["oval", x - wr * u, y - wr * u, x + wr * u, y + wr * u, "", cy_.wheel, Math.max(1.5, stroke)]);
  }
  const rear = [-0.58, wr], bb = [-0.05, wr], seat = [-0.22, 1.0], head = [0.42, 1.0], front = [0.58, wr];
  for (const [a, b] of [[rear, bb], [bb, seat], [seat, head], [head, front], [rear, seat], [bb, head]]) {
    line(a, b, cy_.frame, Math.max(1, stroke * 0.7));
  }
  line(head, [0.52, 1.12], cy_.frame, Math.max(1, stroke * 0.7));
  const hip = [-0.2, 1.08], knee = [0.12, 0.78], pedal = [-0.02, 0.3], shoulder = [0.3, 1.45], hand = [0.52, 1.12];
  const legs = mix(body, "#000000", 0.45);
  line(hip, knee, legs, stroke * 1.1);
  line(knee, pedal, legs, stroke);
  line(hip, shoulder, body, stroke * 2.2);
  line(shoulder, hand, body, stroke * 1.1);
  const [hx, hy] = at(0.45, 1.66), hr = 0.2 * u;
  shapes.push(["oval", hx - hr, hy - hr, hx + hr, hy + hr, cy_.skin, "", 0]);
  shapes.push(["poly", [hx - hr * 1.1, hy - hr * 0.1, hx - hr * 0.6, hy - hr * 1.15, hx + hr * 0.6, hy - hr * 1.15,
                        hx + hr * 1.1, hy - hr * 0.1], body, mix(body, "#000000", 0.4), 1]);
  const ty = cy - (cy_.height + 0.25) * u - font * 0.6, tw = Math.max(font * 1.6, u * 1.1);
  shapes.push(["rect", cx - tw, ty - font * 0.75, cx + tw, ty + font * 0.75, body, c.rider_outline, 1]);
  shapes.push(["text", cx, ty, r.name, LABEL_ON_FILL[r.team], Math.max(font - 1, 7), true, "center"]);
}

function riderShapes(race, positions) { // les pastilles des coureurs, comme dans map_primitives
  const c = session.info.colors;
  const { road, radius, font, iso } = race.geo;
  const where = race.riders.map((r) => ({ r, at: positions[r.name] || [r.position, r.lane] }));
  if (iso) { // vue 3D : petits cyclistes, du plus loin (haut de l'écran) au plus proche
    for (const w of where) w.xy = roadPoint(road, w.at[0], w.at[1]);
    where.sort((a, b) => a.xy[1] - b.xy[1]);
    const shapes = [];
    for (const { r, at, xy } of where) {
      const ahead = roadPoint(road, at[0] + 0.3, at[1]), behind = roadPoint(road, at[0] - 0.3, at[1]);
      cyclistShapes(shapes, xy[0], xy[1], radius, font, r, ahead[0] >= behind[0] ? 1 : -1);
    }
    return shapes;
  }
  where.sort((a, b) => a.at[0] - b.at[0]); // ceux de derrière d'abord
  const shapes = [];
  for (const { r, at } of where) {
    const [cx, cy] = roadPoint(road, at[0], at[1]);
    shapes.push(["oval", cx - radius + 1.5, cy - radius + 3, cx + radius + 1.5, cy + radius + 3, c.shadow, "", 0]);
    shapes.push(["oval", cx - radius, cy - radius, cx + radius, cy + radius, TEAM_FILL[r.team], c.rider_outline, 2]);
    shapes.push(["text", cx, cy, r.name, LABEL_ON_FILL[r.team], font, true, "center"]);
  }
  return shapes;
}

function mapWeatherShapes(race, t) { // comme boardview.map_weather_fx_primitives
  const c = session.info.colors, fx = c.effects;
  const { road, first, last, scale } = race.geo;
  const px = Math.max(scale, 6);
  const at = (p, l) => roadPoint(road, p, l);
  const shapes = [];
  race.weather.forEach((zone, k) => {
    const start = Math.max(zone.start, first), end = Math.min(zone.end, last + 1, road.length);
    if (start >= end) return;
    const length = end - start, seed = frac(k * 0.37);
    if (zone.effect === fx.rain) {
      for (let d = 0; d < 4 * length; d++) {
        const phase = frac(d * 0.618 + seed);
        const p = start + frac(d * 0.381 + seed * 3.1) * length;
        const lane = -0.4 + frac(d * 0.727 + seed) * 1.8;
        const [x, y] = at(p, lane);
        const f = frac(t * 0.9 + phase);
        if (f < 0.35) {
          const drop = 0.5 * px * (1 - f / 0.35);
          shapes.push(["line", x - drop * 0.3, y - drop - 3, x - drop * 0.3 + 2, y - drop + 3, c.rain, 1]);
        } else {
          const g = (f - 0.35) / 0.65, r = 1.5 + g * 0.22 * px;
          shapes.push(["oval", x - r, y - r * 0.6, x + r, y + r * 0.6, "", mix(c.rain, c.road, g), 1]);
        }
      }
    } else if (zone.effect === fx.tailwind || zone.effect === fx.headwind) {
      const dir = zone.effect === fx.tailwind ? 1 : -1, color = c.wind[zone.effect];
      for (let d = 0; d < 3 * length; d++) {
        const phase = frac(d * 0.29 + seed), lane = -0.6 + frac(d * 0.53 + seed) * 2.2;
        const f = frac(t * 0.45 + phase);
        const head = start + (dir > 0 ? f : 1 - f) * length, tail = head - 0.7 * dir;
        if (tail < start || tail > end) continue;
        const [x0, y0] = at(tail, lane), [x1, y1] = at(head, lane);
        shapes.push(["line", x0, y0, x1, y1, mix(c.grass, color, 0.5 + 0.5 * Math.sin(f * Math.PI)), 2]);
      }
    } else if (zone.effect === fx.crosswind) {
      const color = c.wind[zone.effect];
      for (const depth of [0.35, 0.65, 1.0]) {
        const count = Math.max(2, Math.floor(length * 1.5));
        for (let d = 0; d < count; d++) {
          const phase = frac(d * 0.41 + depth * 0.77 + seed), p = start + ((d + 0.5) / count) * length;
          const f = frac(t * (0.25 + 0.45 * depth) + phase), lane = 2.6 - f * 4.0, streak = 0.35 + 0.6 * depth;
          const [x0, y0] = at(p, lane + streak), [x1, y1] = at(p, lane);
          const lift = (1 - depth) * 0.18 * px, fade = Math.sin(f * Math.PI);
          shapes.push(["line", x0, y0 - lift, x1, y1 - lift, mix(c.grass, color, (0.3 + 0.7 * depth) * fade),
                       depth < 0.5 ? 1 : depth < 0.9 ? 2 : 3]);
        }
      }
    } else if (zone.effect === fx.sunny) {
      const [cx, cy] = at(start + length / 2, 2.8), r = Math.max(4, Math.min(9, 0.22 * px));
      shapes.push(["oval", cx - r, cy - r, cx + r, cy + r, c.sun, c.sun, 1]);
      for (let ray = 0; ray < 8; ray++) {
        const a = t * 0.8 + (ray * Math.PI) / 4;
        shapes.push(["line", cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2),
                     cx + Math.cos(a) * (r + 2 + r * 0.7), cy + Math.sin(a) * (r + 2 + r * 0.7), c.sun, 2]);
      }
    }
  });
  return shapes;
}

function profileWeatherShapes(race, t) { // comme boardview.weather_fx_primitives
  const c = session.info.colors, fx = c.effects;
  const { x0: px0, x1: px1, ys, n, top } = race.profile_geo;
  const sx = px1 != null && n ? (px1 - px0) / n : race.profile_geo.sx; // largeur exacte malgré les arrondis
  const xOf = (i) => px0 + i * sx;
  const yAt = (s) => {
    const i = Math.max(0, Math.min(n, Math.floor(s))), j = Math.min(n, i + 1), f = Math.max(0, Math.min(1, s - i));
    return ys[i] + (ys[j] - ys[i]) * f;
  };
  const shapes = [];
  race.weather.forEach((zone, k) => {
    const end = Math.min(zone.end, n), x0 = xOf(zone.start), x1 = xOf(end);
    const w = Math.max(x1 - x0, 1), seed = (k * 0.37) % 1;
    const lowest = () => { let m = Infinity; for (let s = zone.start; s < end; s++) m = Math.min(m, yAt(s + 0.5)); return m; };
    if (zone.effect === fx.rain) {
      const count = Math.max(6, Math.floor(w / 7));
      for (let d = 0; d < count; d++) {
        const phase = (d * 0.618 + seed) % 1, x = x0 + ((d + 0.5) * w) / count;
        const ground = yAt(zone.start + ((x - x0) / w) * (end - zone.start));
        const y = top + ((t * 1.6 + phase) % 1) * Math.max(ground - top - 4, 1);
        shapes.push(["line", x, y, x - 2, y + 6, c.rain, 1]);
      }
    } else if (c.wind[zone.effect]) {
      const dir = zone.effect === fx.tailwind ? 1 : zone.effect === fx.headwind ? -1 : 0, color = c.wind[zone.effect];
      const ground = lowest();
      for (let d = 0; d < 4; d++) {
        const phase = (d * 0.29 + seed) % 1, level = ground - 8 - d * 6;
        if (dir) {
          const f = (t * 0.7 + phase) % 1, x = x0 + (dir > 0 ? f : 1 - f) * w, tail = x - 10 * dir;
          shapes.push(["line", Math.max(Math.min(tail, x1), x0), level, Math.max(Math.min(x, x1), x0), level, color, 2]);
          shapes.push(["line", x, level, x - 3 * dir, level - 2, color, 1]);
        } else {
          for (let g = 0; g < 2; g++) {
            const f = frac(t * 0.55 + phase + g * 0.5), cx = x0 + frac(d * 0.31 + g * 0.47 + seed) * w;
            const cy = ground - 10 - frac(d * 0.59 + g * 0.23) * 22 + f * 8, size = 2 + 10 * f;
            shapes.push(["line", cx - size, cy - size * 0.25, cx + size, cy + size * 0.25,
                         mix(c.card, color, Math.sin(f * Math.PI)), f < 0.4 ? 1 : f < 0.75 ? 2 : 3]);
          }
        }
      }
    } else if (zone.effect === fx.sunny) {
      const cx = (x0 + x1) / 2, cy = lowest() - 16, r = 4.5;
      shapes.push(["oval", cx - r, cy - r, cx + r, cy + r, c.sun, c.sun, 1]);
      for (let ray = 0; ray < 8; ray++) {
        const a = t * 0.8 + (ray * Math.PI) / 4;
        shapes.push(["line", cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2),
                     cx + Math.cos(a) * (r + 5), cy + Math.sin(a) * (r + 5), c.sun, 1]);
      }
    }
  });
  return shapes;
}

// ------------------------------------------------------------------ zoom et déplacement de la carte
// Comme boardview.zoom_view / pan_view. Le navigateur agrandit tout de suite ce qu'il a déjà (aperçu), puis
// demande au serveur un dessin net de ce cadrage (numéros de case, chevrons, taille des coureurs).

const MIN_SCALE = 3, MAX_SCALE = 140;

function zoomView([s, cx, cy], f, px, py, W, H) {
  const ns = Math.min(Math.max(s * f, MIN_SCALE), MAX_SCALE);
  const wx = cx + (px - W / 2) / s, wy = cy - (py - H / 2) / s;
  return [ns, wx - (px - W / 2) / ns, wy + (py - H / 2) / ns];
}

function panView([s, cx, cy], dx, dy) {
  return [s, cx - dx / s, cy + dy / s];
}

// la barre de la caméra : le cran choisi ; en cadrage libre (molette, glissement), aucun
function paintCamera() {
  const stops = [...$("camera").querySelectorAll("button")];
  const at = stops.findIndex((b) => b.dataset.camera === session.camera);
  stops.forEach((b, i) => b.classList.toggle("on", !session.view && i === at));
  $("camera").classList.toggle("free", !!session.view);
  $("camera").style.setProperty("--stop", at);
  $("camera-range").value = String(at);
  $("camera-range").setAttribute("aria-valuetext", session.view ? "Cadrage libre" : stops[at].textContent);
}

function setCamera(camera) {
  session.camera = camera;
  session.view = null; // une caméra remplace le cadrage libre
  paintCamera();
  if (show3d()) session.board3d.frame(session.camera, riderList(session.state.race, {}));
  session.version = 0;
  poll();
}

function setupCamera() {
  const stops = [...$("camera").querySelectorAll("button")], range = $("camera-range");
  for (const b of stops) b.addEventListener("click", () => setCamera(b.dataset.camera));
  let moved = false;
  range.addEventListener("pointerdown", () => { moved = false; });
  range.addEventListener("input", () => { moved = true; setCamera(stops[Number(range.value)].dataset.camera); });
  // clic sans changer de cran : on revient au cadrage de la caméra (après un zoom ou un déplacement libre)
  range.addEventListener("click", () => { if (!moved) setCamera(stops[Number(range.value)].dataset.camera); });
}

// une course commence sur tout le parcours, puis la caméra passe sur tous les coureurs quand le joueur a
// validé ses premières cartes (sauf s'il a déjà choisi son cadrage) ; après, elle ne bouge plus toute seule.
// Un spectateur n'a pas de cartes : pour lui, quand toutes les cartes sont posées. Écran partagé : jamais tout seul.
function followStart(state) {
  if (session.watch) return;
  const race = state.race;
  const before = race.turn === 1 && (race.phase === "breakaway" ||
    (race.phase === "choose" && (race.hands.length > 0 || !state.me.teams.length)));
  if (session.cameraRace !== race.scene_id) { // une course qui commence (ou qu'on retrouve en rechargeant la page)
    session.cameraRace = race.scene_id;
    session.cameraWaits = before;
    const camera = before ? "" : "course";
    if (session.camera === camera && !session.view) return;
    session.camera = camera;
    session.view = null;
    paintCamera();
    session.version = 0;
    setTimeout(poll, 0);
  } else if (session.cameraWaits && !before) {
    session.cameraWaits = false;
    if (session.camera !== "" || session.view) return;
    setTimeout(() => setCamera("course"), 0);
  }
}

let viewTimer = null;
function setView(view) {
  const race = session.state && session.state.race;
  if (!race || (race.finished && race.podium && session.showPodium)) return; // pas de zoom sur le podium
  if (session.anim) session.anim = null; // un déplacement en cours s'arrête net
  session.view = view;
  session.camera = "";
  paintCamera();
  // aperçu : les formes déjà reçues, passées du cadrage dessiné au nouveau
  const [s, cx, cy] = race.view, [ns, ncx, ncy] = view;
  const [w, h] = race.size, k = ns / s;
  const xf = [k, w / 2 - (k * w) / 2 + (cx - ncx) * ns, h / 2 - (k * h) / 2 - (cy - ncy) * ns];
  session.previewing = true;
  paint($("map"), race.map, w, h, xf);
  paint($("map-fx"), [], w, h);
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => { session.version = 0; poll(); }, 150); // dessin net quand on s'arrête
}

function mapPoint(event) { // position de la souris en coordonnées du plateau (1000 × 430)
  const canvas = $("map"), [w, h] = session.state.race.size;
  const rect = canvas.getBoundingClientRect();
  // le dessin garde ses proportions dans sa boîte (grand écran : object-fit contain) : on retire les marges
  const k = Math.min(rect.width / w, rect.height / h);
  const left = rect.left + (rect.width - w * k) / 2, top = rect.top + (rect.height - h * k) / 2;
  return [(event.clientX - left) / k, (event.clientY - top) / k];
}

function currentView() {
  return session.view || session.state.race.view;
}

function setupZoom() {
  const layer = $("map-layer");
  new ResizeObserver(() => { placeBib(); placeEndButtons(); }).observe(layer); // le dossard et les boutons suivent le podium
  layer.addEventListener("wheel", (event) => {
    if (!session.state || !session.state.race || show3d()) return;
    event.preventDefault();
    const [px, py] = mapPoint(event), [w, h] = session.state.race.size;
    setView(zoomView(currentView(), event.deltaY < 0 ? 1.25 : 0.8, px, py, w, h));
  }, { passive: false });
  let drag = null;
  layer.addEventListener("pointerdown", (event) => {
    if (!session.state || !session.state.race || event.button !== 0 || show3d()) return;
    drag = { at: mapPoint(event), moved: false };
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const p = mapPoint(event), dx = p[0] - drag.at[0], dy = p[1] - drag.at[1];
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    drag.at = p;
    layer.classList.add("dragging");
    setView(panView(currentView(), dx, dy));
  });
  const stop = () => { drag = null; layer.classList.remove("dragging"); };
  layer.addEventListener("pointerup", stop);
  layer.addEventListener("pointercancel", stop);
  window.addEventListener("resize", () => { // nouvelle taille d'affichage : on redessine net
    if (!session.state) return;
    if (session.state.race) drawBoard(); else renderLobby(session.state);
  });
}

// ------------------------------------------------------------------ vue 3D (Three.js, board3d.js)

// la vue 3D est à l'écran : l'option est choisie, la route est arrivée, et ce n'est pas le podium
function show3d() {
  const race = session.state && session.state.race;
  if (!session.iso || !session.board3d || !race || !session.scene || session.scene.id !== race.scene_id) return false;
  if (session.board3d.sceneId !== session.scene.id) session.board3d.setScene(session.scene.data, session.scene.id);
  return !(race.finished && race.podium && session.showPodium && !session.anim);
}

// les coureurs pour la vue 3D : leur place, ou celle de l'animation ou de la relecture en cours
// `drafting` : les coureurs aspirés de l'animation en cours (la vue 3D montre l'aspiration) ;
// `tired` : ceux qui viennent de prendre une carte Fatigue
function riderList(race, positions, drafting = false, tired = null) {
  return race.riders.map((r) => {
    const at = positions[r.name];
    return { name: r.name, team: r.team, crashed: !!r.crashed && !at, p: at ? at[0] : r.position,
             lane: at ? at[1] : r.lane, draft: drafting && !!at,
             tired: !!tired && tired.has(r.name) && !at };
  });
}

let loading3d = null;
function load3d() { // Three.js (vendor/) : chargé seulement pour la vue 3D
  if (!loading3d) {
    loading3d = import("./board3d.js").then((m) => {
      const colors = { ...session.info.colors, fill: TEAM_FILL, label: LABEL_ON_FILL };
      session.board3d = m.createBoard3D($("map3d"), colors);
      session.previewBoard = m.createBoard3D($("preview3d"), colors, { wholePlace: true });
      drawBoard();
      if (session.state && session.state.lobby) renderLobby(session.state);
    }).catch((e) => {
      console.error(e);
      loading3d = null;
      session.iso = false;
      store("fr-iso", "0");
      paintIsoButton();
      endOpening();
      drawBoard(); // la 2D prend la place de la roue
      if (session.state && session.state.lobby) renderLobby(session.state);
      showError("race-error", "La vue 3D n'a pas pu se charger (navigateur sans WebGL ?) : retour au plan.");
    });
  }
  return loading3d;
}

function paintIsoButton() {
  for (const id of ["iso", "preview-iso"]) {
    $(id).classList.toggle("on", session.iso);
    $(id).textContent = (session.iso ? "✓ " : "") + "Vue 3D";
  }
}

// la roue de la page de chargement, sur le plateau tant que la 3D n'a pas dessiné sa première image (jamais la 2D)
function setLoading3d(id, on) {
  const layer = $(id).parentElement;
  let box = layer.querySelector(".loading3d");
  if (!box && !on) return;
  if (!box) {
    box = el("div", { class: "loading3d", role: "status", "aria-label": "Chargement" },
      $("opening").querySelector(".wheel").cloneNode(true));
    layer.append(box);
  }
  box.classList.toggle("hidden", !on);
}

// l'aperçu 3D du parcours choisi, dans le salon
function showPreview3d() {
  const lobby = session.state && session.state.lobby;
  if (!session.iso || !session.previewBoard || !lobby || !session.scene || session.scene.id !== lobby.scene_id) return false;
  if (session.previewBoard.sceneId !== session.scene.id) session.previewBoard.setScene(session.scene.data, session.scene.id);
  return true;
}

// Le plateau : la carte complète, ou, pendant un déplacement, la route seule avec les coureurs qui roulent par-dessus.
function drawBoard() {
  const state = session.state;
  if (!state || !state.race) return;
  const race = state.race;
  const [w, h, ph] = (session.anim ? session.anim.race : race).size;
  const podium = race.finished && race.podium && session.showPodium;
  if (session.anim || replayActive(race)) paint($("map"), (session.anim ? session.anim.race : race).map_base, w, h);
  else paint($("map"), podium ? race.podium : race.map, w, h);
  const shown3d = show3d();
  $("map3d").classList.toggle("hidden", !shown3d);
  setLoading3d("map3d", session.iso && !(podium && !session.anim) && !(shown3d && session.drawn3d.race));
  // menu simple : jamais la carte 2D (rien tant que la 3D charge), sauf pour le podium, dessiné sur elle
  $("map").style.visibility = race.simple_menu && !podium ? "hidden" : "";
  // le dossard vers l'accueil du site, à côté du podium ; dans un Tour, seulement à la dernière étape
  const bib = podium && !session.anim && !(race.tour && race.tour.stage < race.tour.stages);
  $("more-site").classList.toggle("hidden", !bib);
  if (bib) placeBib();
  placeEndButtons(podium && !session.anim);
  // relecture : le profil sans coureurs ; leurs pastilles suivent la relecture sur le calque du profil
  paint($("profile"), replayActive(race) && race.profile_base ? race.profile_base : race.profile, w, ph);
}

// Le dossard de l'arrivée va dans la place libre à droite du podium : on évite les marches, les coureurs et les textes
// (lus dans le dessin du podium), en essayant du plus grand au plus petit ; sur un téléphone, c'est au-dessus de la
// 3e marche, en petit format (sans le texte).
const BIB_TRIES = [["", 1], ["", 0.9], ["", 0.8], ["small", 1.15], ["small", 1], ["small", 0.9], ["small", 0.8], ["small", 0.7]];

function podiumBoxes(shapes) { // [gauche, haut, droite, bas], dans les unités du dessin
  const ctx = $("map").getContext("2d"), boxes = [];
  ctx.save();
  for (const s of shapes.slice(1)) { // le premier est le fond
    if (s[0] === "rect" || s[0] === "oval") boxes.push(s.slice(1, 5));
    else if (s[0] === "text") {
      const [, x, y, text, , size, bold, anchor] = s;
      ctx.font = `${bold ? "700" : "400"} ${Math.round(size * 1.33)}px "Segoe UI", sans-serif`;
      const width = ctx.measureText(text).width, left = anchor === "e" ? x - width : x - width / 2;
      boxes.push([left, y - size * 0.8, left + width, y + size * 0.8]);
    }
  }
  ctx.restore();
  return boxes;
}

function placeBib() {
  const bib = $("more-site"), race = session.state && session.state.race;
  if (bib.classList.contains("hidden") || !race || !race.podium) return;
  $("more-text").textContent = `${session.info.parcours.length} parcours, la météo, le Grand Tour\u00a0: tout est possible.`;
  const [w, h] = race.size, board = bib.parentElement.getBoundingClientRect(), map = $("map").getBoundingClientRect();
  if (!map.width || !map.height) return;
  const k = Math.min(map.width / w, map.height / h); // le dessin, centré dans sa place
  const x0 = map.left - board.left + (map.width - w * k) / 2, y0 = map.top - board.top + (map.height - h * k) / 2;
  const boxes = podiumBoxes(race.podium).map(([l, t, r, b]) => [x0 + l * k, y0 + t * k, x0 + r * k, y0 + b * k]);
  const left = map.left - board.left, top = map.top - board.top, right = left + map.width, bottom = top + map.height;
  const put = (x, y, scale) => { bib.style.left = `${x}px`; bib.style.top = `${y}px`; bib.style.setProperty("--bib", scale); };
  for (const [kind, scale] of BIB_TRIES) {
    bib.classList.toggle("small", kind === "small");
    // la place prise une fois penché (3°)
    const bw = (bib.offsetWidth + bib.offsetHeight * 0.053) * scale, bh = (bib.offsetHeight + bib.offsetWidth * 0.053) * scale;
    const gap = kind ? 4 : 12, spots = [];
    for (let x = left + map.width / 2; x + bw + gap <= right; x += 4) {
      for (let y = top + gap; y + bh + gap <= bottom; y += 4) {
        if (boxes.every(([l, t, r, b]) => x >= r + gap || x + bw + gap <= l || y >= b + gap || y + bh + gap <= t)) spots.push([x, y]);
      }
    }
    if (spots.length) { // au milieu de la place trouvée, plutôt à droite en petit format
      const xs = spots.map((s) => s[0]), ys = spots.map((s) => s[1]);
      const side = kind ? 0.8 : 0.5, mx = Math.min(...xs) * (1 - side) + Math.max(...xs) * side, my = (Math.min(...ys) + Math.max(...ys)) / 2;
      const far = ([x, y]) => Math.hypot(x - mx, y - my);
      const [x, y] = spots.reduce((a, b) => (far(b) < far(a) ? b : a));
      put(x + bw / 2, y + bh / 2, scale);
      return;
    }
  }
  const scale = 0.7; // aucune place (écran minuscule) : contre le bord droit, sous le titre
  put(right - 4 - (bib.offsetWidth * 1.06 * scale) / 2, top + map.height * 0.4, scale);
}

// À l'arrivée, sur le podium : « Revoir la course » et « Revenir au salon » sous les marches (au milieu) ; sinon
// (pendant la relecture), ils retournent dans la barre d'outils. `on` absent : on replace seulement (taille).
function placeEndButtons(on) {
  const box = $("podium-actions"), race = session.state && session.state.race;
  const buttons = [$("toggle-podium"), $("back-lobby")];
  if (on === undefined) on = !box.classList.contains("hidden");
  const home = () => {
    box.classList.add("hidden");
    const tools = document.querySelector("#race > .tools");
    if (buttons[0].parentElement !== tools) tools.append(...buttons);
  };
  if (!on || !race || !race.podium) return home();
  if (buttons[0].parentElement !== box) box.append(...buttons);
  box.classList.remove("hidden");
  const [w, h] = race.size, board = box.parentElement.getBoundingClientRect(), map = $("map").getBoundingClientRect();
  if (!map.width || !map.height) return home();
  const k = Math.min(map.width / w, map.height / h); // le dessin, centré dans sa place
  const x0 = map.left - board.left + (map.width - w * k) / 2, y0 = map.top - board.top + (map.height - h * k) / 2;
  const boxes = podiumBoxes(race.podium).map(([l, t, r, b]) => [x0 + l * k, y0 + t * k, x0 + r * k, y0 + b * k]);
  const steps = boxes.filter(([l, t, r, b]) => r - l > 20 * k && b - t > 20 * k); // les marches (pas les textes)
  const ref = steps.length ? steps : boxes;
  const cx = (Math.min(...ref.map((b) => b[0])) + Math.max(...ref.map((b) => b[2]))) / 2;
  const below = Math.max(...boxes.map((b) => b[3])); // sous les marches et le classement écrit dessous
  const bottom = map.bottom - board.top, top = below + 10;
  // pas la place sous le podium (téléphone : il prend toute la hauteur) : ils restent dans la barre d'outils
  if (top + box.offsetHeight + 4 > bottom || box.offsetWidth + 8 > map.width) return home();
  box.style.left = `${Math.max(box.offsetWidth / 2 + 4, Math.min(cx, map.right - board.left - box.offsetWidth / 2 - 4))}px`;
  box.style.top = `${top}px`;
}

// ------------------------------------------------------------------ revoir la course (à l'arrivée)
// Le serveur envoie l'historique des positions (départ, chaque mouvement, chaque aspiration) ; on le rejoue sur
// la route sans coureurs, en glissant d'une étape à l'autre, avec une barre de progression.

const REPLAY_STEP_S = 0.8; // durée d'une étape pendant la lecture

function replayActive(race) {
  return !!(race && race.finished && !session.showPodium && race.history && race.history.length > 1);
}

function replayPositions(race) {
  const history = race.history, last = history.length - 1;
  const t = Math.min(Math.max(session.replay.t, 0), last);
  const i = Math.min(Math.floor(t), Math.max(last - 1, 0)), f = ease(t - i);
  const a = history[i].pos, b = history[Math.min(i + 1, last)].pos, out = {};
  for (const name of Object.keys(a)) {
    if (!b[name]) continue;
    out[name] = [a[name][0] + (b[name][0] - a[name][0]) * f, a[name][1] + (b[name][1] - a[name][1]) * f];
  }
  return out;
}

function profileRiderShapes(race, positions) { // comme les coureurs de boardview.profile_primitives
  const c = session.info.colors;
  const { x0, x1, ys, n } = race.profile_geo;
  const sx = x1 != null && n ? (x1 - x0) / n : race.profile_geo.sx; // largeur exacte malgré les arrondis
  const xOf = (i) => x0 + i * sx;
  const yAt = (s) => {
    const i = Math.max(0, Math.min(n, Math.floor(s))), j = Math.min(n, i + 1), f = Math.max(0, Math.min(1, s - i));
    return ys[i] + (ys[j] - ys[i]) * f;
  };
  const riders = race.riders.filter((r) => positions[r.name])
    .map((r) => ({ name: r.name, team: r.team, p: positions[r.name][0], lane: positions[r.name][1] }));
  const shapes = [];
  // groupes (comme race_groups / group_labels) : la tête, le peloton (le plus gros), la lanterne rouge
  const sorted = riders.slice().sort((a, b) => b.p - a.p || a.lane - b.lane);
  const groups = [];
  for (const r of sorted) {
    const last = groups.length ? groups[groups.length - 1] : null;
    if (last && Math.round(last[last.length - 1].p) - Math.round(r.p) <= 1) last.push(r); else groups.push([r]);
  }
  const labels = [];
  if (groups.length === 1) labels.push(["PELOTON", groups[0]]);
  else if (groups.length > 1) {
    let peloton = groups.reduce((best, g) => (g.length > best.length ? g : best), groups[0]);
    if (peloton.length < 2) peloton = null;
    labels.push([peloton === groups[0] ? "TÊTE · PELOTON" : "TÊTE", groups[0]]);
    if (peloton && peloton !== groups[0]) labels.push(["PELOTON", peloton]);
    const lastGroup = groups[groups.length - 1];
    labels.push(["LANTERNE ROUGE", [lastGroup[lastGroup.length - 1]]]);
  }
  const boxes = [];
  for (const [name, members] of labels) {
    const front = members[0].p, back = members[members.length - 1].p;
    const gx0 = xOf(back), gx1 = xOf(Math.min(front + 1, n)), color = c.groups[name];
    const text = name === "LANTERNE ROUGE" ? `${name} · ${members[0].name}` : `${name} (${members.length})`;
    const half = text.length * 2.6 + 4;
    const mid = Math.min(Math.max((gx0 + gx1) / 2, half + 2), race.size[0] - half - 2);
    let y = Infinity;
    for (let p = Math.floor(Math.min(back, n)); p <= Math.min(front, n); p++) y = Math.min(y, yAt(Math.min(p + 0.5, n)));
    y -= 26;
    while (boxes.some(([bx0, bx1, by]) => Math.abs(y + 3 - by) < 14 && mid - half < bx1 && bx0 < mid + half)) y -= 11;
    y = Math.max(y, 6);
    boxes.push([mid - half, mid + half, y]);
    shapes.push(["line", gx0, y + 6, gx1, y + 6, color, 2]);
    shapes.push(["text", mid, y, text, color, 7, true, "center"]);
  }
  for (const r of riders) {
    const x = xOf(Math.min(r.p + 0.5, n)), y = yAt(Math.min(r.p + 0.5, n)) - 5 - 7 * r.lane;
    shapes.push(["oval", x - 4, y - 4, x + 4, y + 4, TEAM_FILL[r.team], "#ffffff", 1]);
  }
  return shapes;
}

function syncReplayBar(race) {
  const history = race.history, last = history.length - 1;
  const range = $("replay-range");
  range.max = String(last);
  if (document.activeElement !== range || session.replay.playing) range.value = String(session.replay.t);
  const step = Math.min(Math.round(session.replay.t), last);
  $("replay-label").textContent = `${history[step].label}   (${step + 1}/${history.length})`;
  $("replay-play").textContent = session.replay.playing ? "⏸" : "▶";
}

// fatigue : après le clic, les coureurs qui prennent une carte Fatigue s'allument en rouge quelques secondes
const FATIGUE_MS = 3500;
function maybeShowFatigue(race, previousVersion, hadRace) {
  const data = race.fatigue;
  if (!data || data.id === session.seenFatigue) return;
  session.seenFatigue = data.id;
  if (!hadRace || data.id <= previousVersion || !data.names.length) return; // pas au premier chargement
  session.fatigue = { names: new Set(data.names), start: performance.now() };
}

function maybeStartAnimation(race, previousVersion, hadRace) {
  const data = race.anim;
  if (!data || data.id === session.playedAnim) return;
  session.playedAnim = data.id;
  // pas de replay au premier chargement (ou après un rechargement) : seulement ce qui vient d'arriver
  if (!hadRace || data.id <= previousVersion || !session.animate) return;
  session.anim = { race, anim: makeAnimation(data), start: performance.now(), version: session.version };
}

let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - lastFrame < 33) return; // ~30 images par seconde
  lastFrame = now;
  const state = session.state;
  const t = now / 1000;
  if (opening() && state && !(state.lobby && session.iso)) endOpening(); // pas de vue 3D à attendre
  if (state && state.lobby && !$("lobby").classList.contains("hidden") && showPreview3d()) { // aperçu 3D du salon
    session.previewBoard.draw({ list: [], rest: [], follow: "", zones: [], t, animate: session.animate });
    if (!session.drawn3d.preview) { session.drawn3d.preview = true; setLoading3d("preview3d", false); }
    if (opening()) endOpening(); // la première image 3D est dessinée : le salon est complet
    return;
  }
  if (!state || !state.race || $("race").classList.contains("hidden") || session.previewing) return;
  const race = state.race;
  const [w, h, ph] = (session.anim ? session.anim.race : race).size;
  let mapShapes = [];
  if (session.anim) {
    const a = session.anim;
    const elapsed = (now - a.start) / 1000;
    if (elapsed >= a.anim.total) { // fin du déplacement : la carte complète revient
      session.anim = null;
      drawBoard();
    } else {
      mapShapes = riderShapes(a.race, a.anim.positions(elapsed));
    }
  }
  const moving = session.anim; // les points à prendre, barrés au passage des coureurs
  const spots = moving ? liveSpots(moving.race, moving.anim.positions((now - moving.start) / 1000)) : liveSpots(race, {});
  strikeSpots(spots);
  let profileShapes = [];
  if (!session.anim && replayActive(race)) { // revoir la course : avance la lecture et place les coureurs
    const r = session.replay;
    if (r.playing) {
      r.t += (now - r.last) / 1000 / REPLAY_STEP_S;
      if (r.t >= race.history.length - 1) { r.t = race.history.length - 1; r.playing = false; }
    }
    r.last = now;
    const positions = replayPositions(race);
    mapShapes = riderShapes(race, positions);
    if (race.profile_base) profileShapes = profileRiderShapes(race, positions); // le profil suit aussi la relecture
    syncReplayBar(race);
  }
  const podium = race.finished && race.podium && session.showPodium && !session.anim;
  const weather = session.animate && race.weather.length;
  if (show3d()) { // la vue 3D dessine route, coureurs et météo ; le calque 2D reste vide
    let positions = {}, rest = {};
    if (session.anim) positions = session.anim.anim.positions((now - session.anim.start) / 1000);
    else if (replayActive(race)) { // la caméra suit la relecture, étape par étape
      positions = replayPositions(race);
      rest = race.history[Math.min(Math.round(session.replay.t), race.history.length - 1)].pos;
    }
    const shown = session.anim ? session.anim.race : race;
    const drafting = !!session.anim && session.anim.anim.kind !== "movement";
    const fatigue = session.fatigue && now - session.fatigue.start < FATIGUE_MS ? session.fatigue.names : null;
    session.board3d.draw({ list: riderList(shown, positions, drafting, fatigue), rest: riderList(race, rest), follow: session.camera,
      current: race.rider && race.rider.name, zones: race.weather, spots, t, animate: session.animate });
    paint($("map-fx"), [], w, h);
    if (!session.drawn3d.race) { session.drawn3d.race = true; setLoading3d("map3d", false); }
    if (weather) profileShapes = profileShapes.concat(profileWeatherShapes(race, t));
    paint($("profile-fx"), profileShapes, w, ph);
    return;
  }
  if (weather && !podium) mapShapes = mapShapes.concat(mapWeatherShapes(session.anim ? session.anim.race : race, t));
  paint($("map-fx"), mapShapes, w, h);
  if (weather) profileShapes = profileShapes.concat(profileWeatherShapes(race, t));
  paint($("profile-fx"), profileShapes, w, ph);
}

// ------------------------------------------------------------------ course

function renderRace(state, previousVersion, hadRace) {
  const race = state.race;
  const log = $("log"); // mesuré avant de changer la main : elle fait varier la hauteur du journal
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
  // même état redessiné à une autre taille pendant un déplacement : il continue sur le nouveau dessin
  if (session.anim && session.anim.version === session.version) session.anim.race = race;
  $("race").classList.toggle("simple-menu", !!race.simple_menu);
  if (race.simple_menu) forceIso();
  if (!race.finished) session.showPodium = true; // après « Revoir la course » : la prochaine arrivée montre son podium
  $("subtitle").textContent = race.finished ? "Arrivée" : `Tour ${race.turn}`;
  // téléphone : la place de la main est gardée toute la course, la carte ne change donc pas de taille
  $("race").classList.toggle("no-hand", race.finished || !state.me.teams.length);
  $("turn").textContent = race.finished ? "ARRIVÉE" : `TOUR ${race.turn}`;
  $("phase-title").textContent = race.title;
  $("waiting").textContent = race.finished ? race.winner : race.waiting;

  if (previousVersion !== undefined) {
    maybeStartAnimation(race, previousVersion, hadRace);
    maybeShowFatigue(race, previousVersion, hadRace);
  }
  drawBoard();
  $("toggle-podium").classList.toggle("hidden", !race.finished);
  $("toggle-podium").textContent = session.showPodium ? "⟲ Revoir la course" : "🏆 Voir le podium";
  $("replay").classList.toggle("hidden", !replayActive(race));
  if (replayActive(race)) syncReplayBar(race);
  // dans un Tour, on revient au salon depuis l'écran des résultats (« Abandonner le Tour »)
  $("back-lobby").classList.toggle("hidden", !(race.finished && state.me.host && !race.tour));
  paintCamera();

  // cartes révélées au dernier mouvement
  const rev = $("revealed");
  rev.innerHTML = "";
  if (race.revealed.length) {
    rev.append(`CARTES DU TOUR ${race.revealed_turn}`);
    for (const r of race.revealed) {
      rev.append(el("span", { class: "chip", title: r.who }, riderTag(r.name, r.team), r.card));
    }
  } else {
    rev.append("CARTES JOUÉES : elles apparaîtront ici au premier mouvement");
  }

  // ma main
  const hand = $("hand");
  hand.innerHTML = "";
  hand.classList.remove("stacked");
  // même écran avec main cachée : une seule équipe à la fois, et seulement après « voir mes cartes »
  const secret = secretActive(state);
  const team = secret && !race.finished ? activeTeam(race) : null;
  const shown = (t) => !secret || (team != null && t === team && session.uncovered === coverKey(race, team));
  if (team != null && !shown(team)) {
    renderCover(race, team);
  } else if (race.bid && race.bid.stage === "rider") { // variante Échappée : quel coureur tente l'échappée ?
    $("hand-title").textContent = "Échappée : quel coureur la tente ? (2 cartes misées, 2 cartes Fatigue s'il part)";
    const row = el("div", { class: "bid-riders" });
    for (const r of race.bid.riders) {
      row.append(el("button", { class: "primary", onclick: () => bidRider(r.name) }, `${r.name} · ${r.kind}`));
    }
    row.append(el("button", { onclick: () => bidRider(null) }, "Ne pas participer"));
    hand.append(row);
  } else if (race.bid && race.bid.stage === "card" && race.my_turn) { // mise de l'échappée
    $("hand-title").innerHTML = "";
    $("hand-title").append(`Enchère ${race.bid.round} sur 2 pour `, riderTag(race.rider.name, race.rider.team),
      " : la carte à miser (les autres vont à la défausse)");
    for (const card of race.hand) {
      hand.append(el("button", { class: card.fatigue ? "fatigue" : "", onclick: () => playCard(card.index) },
        card.label));
    }
  } else if (race.hands.length) { // choix simultané : une main par coureur, validées ensemble
    renderHands(team != null ? { ...race, hands: race.hands.filter((h) => h.team === team) } : race);
  } else {
    $("hand-title").textContent = race.finished && DESKTOP.matches ? "Course terminée." :
      state.me.team == null ? "Tu regardes la course (spectateur)." :
      race.phase === "choose" ? "Tes cartes sont posées. En attente des autres joueurs…" :
      race.phase === "breakaway" ? "En attente des autres joueurs…" :
      "Tes mains apparaîtront au prochain tour.";
  }
  renderDecks(secret ? { ...race, decks: race.decks.filter((d) => shown(d.team)) } : race);
  $("my-riders").textContent = race.my_riders.filter((r) => shown(r.team)).map((r) =>
    `${r.name} : case ${r.position} · pioche ${r.draw} · recyclage ${r.recycle} · fatigue ${r.fatigue}`).join("   —   ");

  // bouton d'action partagé
  const action = $("action");
  action.textContent = race.finished ? (race.winner || "Course terminée") :
    (race.action || (race.phase === "breakaway" ? "Enchères de l'échappée…" : "Choix des cartes…"));
  action.disabled = !race.can_act;
  action.onclick = () => advance(race.phase);
  if (race.finished && race.tour) { // Grand Tour : l'arrivée mène à l'écran des résultats de l'étape
    action.textContent = race.tour.stage < race.tour.stages ? "Résultats de l'étape ▶" : "Résultats et classement final ▶";
    action.disabled = !state.me.teams.length;
    action.onclick = () => tourNext(race.tour.stage, "race", "race-error");
  }
  // téléphone : pas de bouton grisé sous les cartes ; celui qu'on vient de toucher reste en place jusqu'à la réponse
  action.classList.toggle("idle", action.disabled);
  renderTourInfo(race);
  renderStandings(race);
  renderLineup(state);
  showChat(!session.watch && state.players.length > 1); // seul dans le salon : personne à qui parler

  // journal
  log.innerHTML = "";
  for (const line of race.log) log.append(logLine(race, line));
  if (atBottom) log.scrollTop = log.scrollHeight;
}

// qui joue quelle couleur : le numéro de l'équipe sur sa couleur (comme 1R, 1S sur le plateau), puis le joueur
function renderLineup(state) {
  for (const box of document.querySelectorAll(".lineup")) {
    box.innerHTML = "";
    for (const t of state.race.lineup) {
      const mine = state.me.teams.includes(t.team);
      box.append(el("div", { class: "lineup-row", title: `Équipe ${t.team + 1}, ${t.color}` },
        riderTag(String(t.team + 1), t.team), el("span", { class: "lineup-who" }, t.who + (mine ? " (toi)" : "")),
        el("span", { class: "lineup-color" }, t.color)));
    }
  }
}

// une ligne du journal ; sur ordinateur, chaque coureur y est une étiquette de couleur suivie du nom du joueur
function logLine(race, line) {
  const div = el("div", { class: line.heading ? "heading" : "" });
  if (line.team != null) div.style.color = TEAM_TEXT[line.team];
  if (!DESKTOP.matches || line.heading) {
    div.append(line.text);
    return div;
  }
  const who = (team) => race.lineup[team].who;
  const riders = new Map(race.riders.map((r) => [r.name, r.team]));
  const text = line.text.replace(" (IA)", "").replace(/^Équipe (\d)/, (all, n) => `${all} (${who(n - 1)})`);
  for (const part of text.split(/(\b\d(?:[RS]|P\d)\b)/)) {
    if (riders.has(part)) div.append(riderTag(part, riders.get(part)), " ", el("b", {}, who(riders.get(part))));
    else div.append(part);
  }
  return div;
}

function renderHands(race) {
  // le choix en cours est gardé tant que les mêmes mains sont affichées (les autres joueurs font changer l'état)
  const key = race.turn + "|" + race.hands.map((h) => h.name + ":" + h.cards.map((c) => c.label).join(",")).join(";");
  if (session.picksKey !== key) { session.picksKey = key; session.picks = {}; }
  $("hand-title").textContent = race.hands.length > 1 ?
    "À toi : choisis une carte pour chacun de tes coureurs, puis valide." :
    "À toi : choisis la carte de ton coureur, puis valide.";
  const hand = $("hand");
  hand.innerHTML = ""; // renderHands est rappelée à chaque clic sur une carte
  hand.classList.add("stacked"); // une ligne par coureur
  for (const h of race.hands) {
    const row = el("div", { class: "rider-hand" });
    row.append(el("div", { class: "rider-hand-title" }, riderTag(h.name, h.team),
      ` ${h.kind === "rouleur" ? "Rouleur" : "Sprinteur"} · case ${h.position}`));
    const cards = el("div", { class: "cards" });
    for (const card of h.cards) {
      const picked = session.picks[h.name] === card.index;
      cards.append(el("button", {
        class: (card.fatigue ? "fatigue" : "") + (picked ? " picked" : ""),
        "aria-pressed": picked ? "true" : "false",
        onclick: () => { session.picks[h.name] = card.index; renderHands(race); },
      }, card.label));
    }
    row.append(cards);
    hand.append(row);
  }
  const ready = race.hands.every((h) => session.picks[h.name] !== undefined);
  hand.append(el("button", { class: "primary big validate", ...(ready ? {} : { disabled: "" }),
    onclick: () => playCards(race.hands.map((h) => h.name)) },
    ready ? "✓ Valider mes cartes" : "Choisis une carte par coureur"));
}

function renderDecks(race) {
  const body = $("deck-body");
  body.innerHTML = "";
  $("deck-tab").classList.toggle("hidden", !race.decks.length);
  const open = !!(race.decks.length && session.deckOpen);
  $("deck-panel").classList.toggle("hidden", !open);
  document.body.classList.toggle("deck-open", open);
  for (const d of race.decks) {
    const total = d.cards.reduce((n, c) => n + c.count, 0);
    const box = el("div", { class: "deck" });
    box.append(el("div", { class: "deck-title" }, riderTag(d.name, d.team),
      ` ${d.kind === "rouleur" ? "Rouleur" : "Sprinteur"}`, el("span", { class: "muted small" }, ` · ${total} cartes`)));
    const cards = el("div", { class: "deck-cards" });
    for (const c of d.cards) {
      cards.append(el("div", { class: "mini-wrap", title: `${c.count} carte${c.count > 1 ? "s" : ""} ${c.label}` },
        el("div", { class: "mini" + (c.fatigue ? " fatigue" : "") }, c.label),
        el("span", { class: "mini-count" }, "×" + c.count)));
    }
    box.append(cards);
    const mine = race.my_riders.find((r) => r.name === d.name); // téléphone, fenêtre basse : cette ligne n'est pas sous la main
    if (mine) {
      box.append(el("p", { class: "muted small phone-only deck-mine" },
        `case ${mine.position} · pioche ${mine.draw} · recyclage ${mine.recycle} · fatigue ${mine.fatigue}`));
    }
    body.append(box);
  }
}

// ------------------------------------------------------------------ chat

// Les messages arrivent à côté de l'état de la course (rooms.say) : en recevoir un ne redessine rien d'autre.
const chatVisible = () => $("chat").getClientRects().length > 0;
const chatAtBottom = (list) => list.scrollTop + list.clientHeight >= list.scrollHeight - 30;

function resetChat() {
  session.chatLast = 0;
  session.chatReady = false;
  $("chat-list").innerHTML = "";
  setChatUnread(0);
}

function setChatUnread(count) {
  session.chatUnread = count;
  $("chat-unread").textContent = count > 9 ? "9+" : String(count);
  $("chat-unread").classList.toggle("hidden", !count);
}

function showChat(on) {
  if ($("chat").classList.contains("hidden") !== on) return; // déjà comme il faut
  $("chat").classList.toggle("hidden", !on);
  $("chat-tab").classList.toggle("hidden", !on);
  if (!on && session.sheet === "chat") setSheet(null);
  if (on) $("chat-list").scrollTop = $("chat-list").scrollHeight;
}

function receiveChat(messages) {
  const list = $("chat-list");
  const atBottom = chatAtBottom(list);
  const me = session.state && session.state.me.name;
  let others = 0, mine = false;
  for (const m of messages) {
    if (m.id <= session.chatLast) continue;
    session.chatLast = m.id;
    const name = el("b", {}, m.name + " : ");
    if (m.team != null) name.style.color = TEAM_TEXT[m.team];
    list.append(el("div", {}, name, m.text));
    if (m.name === me) mine = true; else others++;
  }
  while (list.children.length > 100) list.firstChild.remove();
  // on ne ramène pas en bas quelqu'un qui relit les anciens messages, sauf s'il vient d'écrire
  if (messages.length && (atBottom || mine)) list.scrollTop = list.scrollHeight;
  if (chatVisible()) { if (session.chatUnread) setChatUnread(0); }
  else if (session.chatReady && others) setChatUnread(session.chatUnread + others); // l'historique ne compte pas
  session.chatReady = true;
}

async function sendChat(ev) {
  ev.preventDefault();
  const input = $("chat-text"), text = input.value.trim();
  if (!text) return;
  showError("chat-error", null);
  input.value = "";
  try { await api("/api/chat", { text }); poll(); } catch (e) {
    if (!input.value) input.value = text; // pas parti : on ne perd pas le message
    showError("chat-error", e);
  }
}

function openSharedScreen() {
  const url = location.origin + location.pathname + "?code=" + session.code + "&watch=1";
  window.open(url, "flamme-rouge-ecran-" + session.code);
}

function startWatching(code) {
  session.watch = true;
  session.code = code;
  document.body.classList.add("tv");
  document.title = "Flamme Rouge · écran partagé " + code;
  $("room-chip").innerHTML = "";
  $("room-chip").append("Écran partagé · partie ", el("b", {}, code));
  $("room-chip").classList.remove("hidden");
  poll();
}

// téléphone : le journal, le chat et les réglages de la vue, repliés derrière la barre du bas ; un seul panneau à la
// fois. Sur un ordinateur portable, l'onglet « Chat » met le chat à la place du journal.
const SHEETS = [["log-tab", "log"], ["chat-tab", "chat"], ["view-tab", "view"]];
function setSheet(name) {
  for (const [id, sheet] of SHEETS) {
    const open = sheet === name;
    document.body.classList.toggle(sheet + "-open", open);
    $(id).classList.toggle("on", open);
    $(id).setAttribute("aria-expanded", open ? "true" : "false");
  }
  session.sheet = name;
  if (name === "log") $("log").scrollTop = $("log").scrollHeight;
  if (name === "chat") {
    $("chat-list").scrollTop = $("chat-list").scrollHeight;
    setChatUnread(0);
    if (!PHONE.matches) $("chat-text").focus(); // sur un téléphone, le clavier cacherait les messages
  }
  if (name && session.deckOpen && PHONE.matches) setDeckOpen(false);
  if (name && session.standingsOpen && PHONE.matches) setStandingsOpen(false);
}

function setupPhone() {
  for (const [id, sheet] of SHEETS) {
    $(id).addEventListener("click", () => setSheet(session.sheet === sheet ? null : sheet));
  }
  $("map-layer").addEventListener("pointerdown", () => { if (PHONE.matches) setSheet(null); }); // toucher le plateau referme le panneau
  let timer = null; // la place de la carte a changé (cartes affichées ou non…) : on demande le dessin à sa taille
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (phoneSizeChanged()) poll();
    }, 120);
  }).observe($("map-layer"));
  PHONE.addEventListener("change", () => { // téléphone tourné : l'autre format de plateau
    setSheet(null);
    session.anim = null; // dessiné à l'ancienne largeur
    session.view = null;
    session.version = 0;
    if (session.code) poll();
  });
}

function setDeckOpen(open) {
  if (open && session.sheet && PHONE.matches) setSheet(null);
  if (open && session.standingsOpen) setStandingsOpen(false); // les deux panneaux ont la même place
  session.deckOpen = open;
  if (session.state && session.state.race) renderRace(session.state); // filtre la main cachée compris
  $("deck-tab").classList.toggle("on", open);
  $("deck-tab").setAttribute("aria-expanded", open ? "true" : "false");
  store("fr-deck", open ? "1" : "0");
}

function setStandingsOpen(open) {
  if (open && session.sheet && PHONE.matches) setSheet(null);
  if (open && session.deckOpen) setDeckOpen(false);
  session.standingsOpen = open;
  if (session.state && session.state.race) renderStandings(session.state.race);
  $("standings-tab").classList.toggle("on", open);
  $("standings-tab").setAttribute("aria-expanded", open ? "true" : "false");
}

async function playCards(names) {
  showError("race-error", null);
  const choices = {};
  for (const name of names) choices[name] = session.picks[name];
  for (const b of $("hand").querySelectorAll("button")) b.disabled = true;
  try { await api("/api/cards", { choices }); poll(); } catch (e) { showError("race-error", e); poll(); }
}

async function playCard(index) {
  showError("race-error", null);
  for (const b of $("hand").querySelectorAll("button")) b.disabled = true;
  try { await api("/api/card", { index }); poll(); } catch (e) { showError("race-error", e); poll(); }
}

async function bidRider(name) {
  showError("race-error", null);
  for (const b of $("hand").querySelectorAll("button")) b.disabled = true;
  try { await api("/api/bid_rider", { rider: name }); poll(); } catch (e) { showError("race-error", e); poll(); }
}

async function advance(phase) {
  showError("race-error", null);
  $("action").disabled = true;
  try { await api("/api/advance", { phase }); poll(); } catch (e) { showError("race-error", e); poll(); }
}

// ------------------------------------------------------------------ démarrage

async function start() {
  $("name").value = load("fr-name") || "";
  $("create").addEventListener("click", onCreate);
  $("join").addEventListener("click", onJoin);
  $("code").addEventListener("keydown", (e) => { if (e.key === "Enter") onJoin(); });
  $("copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("share").value); $("copy").textContent = "Copié !"; }
    catch (e) { $("share").select(); }
    setTimeout(() => { $("copy").textContent = "Copier"; }, 1500);
  });
  $("start").addEventListener("click", async () => {
    showError("lobby-error", null);
    try { await api("/api/start", {}); poll(); } catch (e) { showError("lobby-error", e); }
  });
  $("back-lobby").addEventListener("click", async () => {
    try { await api("/api/lobby", {}); poll(); } catch (e) { showError("race-error", e); }
  });
  $("toggle-podium").addEventListener("click", () => {
    session.showPodium = !session.showPodium;
    if (!session.showPodium) session.replay = { t: 0, playing: true, last: performance.now() }; // depuis le départ
    // la carte 2D ne suit pas la relecture, et « Tous les coureurs » ne montrerait que l'arrivée
    if (!session.showPodium && !session.iso && session.state && (phoneLayout() || session.camera === "course")) setCamera("");
    if (session.state) renderRace(session.state);
  });
  $("replay-play").addEventListener("click", () => {
    const r = session.replay, race = session.state && session.state.race;
    if (!race || !race.history) return;
    if (!r.playing && r.t >= race.history.length - 1) r.t = 0; // à la fin : on recommence
    r.playing = !r.playing;
    r.last = performance.now();
    syncReplayBar(race);
  });
  $("replay-range").addEventListener("input", (ev) => { // la barre déplacée : on se place là, la lecture s'arrête
    session.replay.t = Number(ev.target.value);
    session.replay.playing = false;
  });
  // vue 3D par défaut (on peut la couper), réglage propre à ce navigateur
  session.iso = load("fr-iso") !== "0";
  paintIsoButton();
  const setIso = (on) => {
    session.iso = on;
    store("fr-iso", on ? "1" : "0");
    paintIsoButton();
    if (on) load3d();
    drawBoard();
    if (session.state && session.state.lobby) renderLobby(session.state);
    session.version = 0; // on redemande l'état : la route 3D part avec lui
    poll();
  };
  $("iso").addEventListener("click", () => setIso(!session.iso));
  $("preview-iso").addEventListener("click", () => setIso(!session.iso));

  // animations (déplacements, météo) : réglage propre à ce navigateur
  session.animate = load("fr-animate") !== "0";
  const animToggle = $("animate");
  const paintToggle = () => {
    animToggle.classList.toggle("on", session.animate);
    animToggle.textContent = (session.animate ? "✓ " : "") + "Animations";
  };
  paintToggle();
  animToggle.addEventListener("click", () => {
    session.animate = !session.animate;
    store("fr-animate", session.animate ? "1" : "0");
    if (!session.animate && session.anim) { session.anim = null; drawBoard(); }
    paintToggle();
  });
  setupZoom();
  requestAnimationFrame(frame);
  // panneau du deck de départ (côté droit) : ouvert ou fermé, réglage propre à ce navigateur
  $("deck-tab").addEventListener("click", () => setDeckOpen(!session.deckOpen));
  $("deck-close").addEventListener("click", () => setDeckOpen(false));
  setDeckOpen(load("fr-deck") === "1" && !PHONE.matches); // sur un téléphone il couvrirait le plateau
  $("standings-tab").addEventListener("click", () => setStandingsOpen(!session.standingsOpen));
  for (const b of document.querySelectorAll(".standings-pages button")) {
    b.addEventListener("click", () => {
      session.standingsPage = b.dataset.page;
      if (session.state && session.state.race) renderStandings(session.state.race);
    });
  }
  $("standings-close").addEventListener("click", () => setStandingsOpen(false));
  setupPhone();
  DESKTOP.addEventListener("change", () => { // le journal ne s'écrit pas pareil
    if (session.state && session.state.race) renderRace(session.state);
  });
  $("chat-form").addEventListener("submit", sendChat);
  setupTuto();
  setupCamera();
  try {
    session.info = await get("/api/info", {});
  } catch (e) {
    showError("home-error", "Le serveur ne répond pas.");
    endOpening();
    return;
  }
  buildSettings();
  if (session.iso) load3d(); // après /api/info : la vue 3D prend ses couleurs
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  if (code && params.get("watch")) { startWatching(code.toUpperCase()); return; }
  for (const b of document.querySelectorAll(".shared-screen")) b.addEventListener("click", openSharedScreen);
  if (!code && params.get("secret")) { createFromSecret(params.get("secret")); return; }
  if (code) {
    $("code").value = code.toUpperCase();
    const token = load("fr-session-" + code.toUpperCase());
    if (token) { enter(code.toUpperCase(), token); return; } // retour dans la partie après un rechargement
  }
  show("home");
}

start();
