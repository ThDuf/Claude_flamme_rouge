"""Serveur web des parties à distance (bibliothèque standard seulement).

    PORT=10000 python -m online.server # sur Render : écoute sur le port donné, pour tout Internet
    python -m online.server            # pour essayer sur ce PC avant de déployer : http://127.0.0.1:8770

Les navigateurs demandent l'état du salon environ deux fois par seconde (`/api/state?since=version` : rien
n'est renvoyé si rien n'a changé). Voir docs/en_ligne.md.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import json
import mimetypes
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Optional
from urllib.parse import parse_qs, urlparse

if __package__ in (None, ""):  # lancé comme un script : le dossier du jeu doit être importable
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from online import editor_api  # noqa: E402
from online.suivi import Suivi  # noqa: E402
from online.rooms import (  # noqa: E402
    SEAT_KINDS, TEAM_COLORS, Lobby, OnlineError, Player, Room, parse_iso, parse_phone, parse_view,
)
from flamme_rouge.controller import FINISHED  # noqa: E402
from flamme_rouge.extensions import EXTENSIONS  # noqa: E402
from flamme_rouge import palette as pal  # noqa: E402
from flamme_rouge.boardview import (  # noqa: E402
    CYCLIST_FRAME, CYCLIST_HEIGHT, CYCLIST_SKIN, CYCLIST_WHEEL, FX_RAIN, FX_SUN, FX_WIND, GROUP_COLORS,
)
from flamme_rouge.weather import CROSSWIND, HEADWIND, RAIN, SUNNY, TAILWIND  # noqa: E402

# couleurs des animations du navigateur (les mêmes que celles du dessin du serveur, boardview.py)
FX_COLORS = {
    "rain": FX_RAIN, "sun": FX_SUN, "wind": {k: v for k, v in FX_WIND.items()},
    "grass": pal.GRASS, "road": pal.TERRAIN_FILL["."], "card": pal.CARD, "shadow": pal.SHADOW,
    "rider_outline": pal.RIDER_OUTLINE, "current_ring": pal.CURRENT_RING, "groups": GROUP_COLORS,
    "cyclist": {"wheel": CYCLIST_WHEEL, "frame": CYCLIST_FRAME, "skin": CYCLIST_SKIN, "height": CYCLIST_HEIGHT},
    "effects": {"rain": RAIN, "tailwind": TAILWIND, "headwind": HEADWIND,
                                                    "crosswind": CROSSWIND, "sunny": SUNNY},
}

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
STATIC_FILES = {"/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/style.css": "style.css",
                "/draw.js": "draw.js", "/board3d.js": "board3d.js", "/lieux.js": "lieux.js", "/formes.js": "formes.js", 
                "/editeur": "editor.html", "/editor.js": "editor.js", "/editor.css": "editor.css", "/trace.js": "trace.js",
                "/logo.svg": "logo.svg", "/logo.png": "logo.png"}
# Three.js (vue 3D), copié tel quel depuis le paquet npm « three » : le numéro de version est dans le chemin, donc
# le navigateur peut le garder en cache (un changement de version change l'adresse)
STATIC_FILES.update({f"/img/{name}": f"img/{name}" for name in ("tuto-rouleur.jpg", "tuto-sprinteur.jpg")})  # tuto des règles
THREE_DIR = "vendor/three-0.170.0"
STATIC_FILES.update({f"/{THREE_DIR}/{name}": f"{THREE_DIR}/{name}" for name in (
    "three.module.min.js", "addons/controls/OrbitControls.js", "addons/renderers/CSS2DRenderer.js", "LICENSE.txt")})
MAX_BODY = 16 * 1024
GZIP_MIN = 1400  # en dessous (un paquet réseau), compresser ne fait rien gagner
SOCKET_TIMEOUT = 30  # secondes : une connexion muette ne garde pas un fil d'exécution pour toujours
DEFAULT_PORT = 8770


def compact(value):
    """Arrondit les nombres à virgule (formes du plateau) pour alléger ce qui part sur le réseau."""
    if isinstance(value, float):
        return round(value, 1)
    if isinstance(value, (list, tuple)):
        return [compact(v) for v in value]
    if isinstance(value, dict):
        return {k: compact(v) for k, v in value.items()}
    return value


class Api:
    """Les actions du site, indépendantes du protocole HTTP (testées directement)."""

    def __init__(self, lobby: Optional[Lobby] = None, local: bool = False, suivi: Optional[Suivi] = None):
        """`local` : serveur sur ce PC seulement (python main.py) ; l'éditeur peut alors enregistrer des fichiers.
        `suivi` : le suivi des connexions (online/suivi.py) ; par défaut, en mémoire seulement."""
        self.lobby = lobby or Lobby()
        self.local = local
        self.suivi = suivi or Suivi(echo=False)
        self._finished: set = set()  # courses dont l'arrivée est déjà notée : (code, numéro de course)

    def handle(self, method: str, path: str, query: dict, body: dict, client: Optional[dict] = None) -> dict:
        """`client` : {"ip", "agent"} de la requête, pour le suivi."""
        if path.startswith("/api/editor/"):
            return self._editor(method, path[len("/api/editor/"):], body, client)
        if method == "GET" and path == "/api/info":
            return {"parcours": self.lobby.parcours_list(), "local": self.local, "teams": TEAM_COLORS,
                    "extensions": [{"key": k, "label": v[0], "description": v[1]} for k, v in EXTENSIONS.items()],
                    "seat_kinds": SEAT_KINDS, "colors": FX_COLORS, "suivi": self.suivi.status()}
        if method == "POST" and path == "/api/create":
            room, player = self.lobby.create(body.get("name"), body.get("secret"))
            self.suivi.note("création", client, nom=player.name, partie=room.code, parcours=room.choice().label,
                            lien_secret=bool(room.hidden), menu_simple=room.simple_menu)
            return {"code": room.code, "token": player.token}
        room = self.lobby.room(body.get("code") or query.get("code"))
        with room.lock:
            if method == "POST" and path == "/api/join":
                joined = room.join(body.get("name"))
                self.suivi.note("rejoint", client, nom=joined.name, partie=room.code, parcours=room.choice().label)
                return {"code": room.code, "token": joined.token}
            if method == "GET" and path == "/api/state" and query.get("watch"):
                # écran partagé : la course vue par un spectateur (ni main ni deck), sans jeton
                player = Player("", "Écran partagé")
            else:
                player = room.player(str(body.get("token") or query.get("token") or ""))
            if method == "GET" and path == "/api/state":
                room.seen = time.monotonic()
                since = int(query.get("since") or 0)
                camera = str(query.get("camera") or "")
                view = parse_view(query.get("view"))
                iso = parse_iso(query.get("iso"))
                scene = query.get("scene")  # la scène 3D que le navigateur a déjà ("-" : aucune ; absent : pas de 3D)
                scene = str(scene)[:200] if scene is not None else None
                # le chat part à part, même si la course n'a pas changé ; l'écran partagé ne le demande pas
                fresh = room.chat_since(int(query.get("chat") or 0)) if "chat" in query and player.token else []
                chat = {"chat": fresh} if fresh else {}
                if since == room.version:
                    return {"same": True, "version": room.version, **chat}
                state = room.state(player, camera, view, iso, scene, parse_phone(query.get("phone")))
                where = "race" if "race" in state else "lobby" if "lobby" in state else None
                road = state[where].pop("scene", None) if where else None
                state = compact(state)
                if road is not None:  # au millième : compact() arrondit au dixième, trop grossier pour les virages
                    state[where]["scene"] = road
                return {**state, **chat}
            if method != "POST":
                raise OnlineError("Action inconnue.")
            if path == "/api/seat":
                team = body.get("team")
                room.take_seat(player, None if team is None else int(team), also=bool(body.get("also")),
                               drop=bool(body.get("drop")))
            elif path == "/api/settings":
                room.configure(player, body.get("parcours"), body.get("teams"), body.get("extensions"),
                               body.get("seats"), body.get("breakaway"), body.get("mode"), body.get("tour_stages"),
                               body.get("rest_after"))
            elif path == "/api/bid_rider":
                name = body.get("rider")
                room.bid_rider(player, None if name is None else str(name))
            elif path == "/api/start":
                room.start(player)
                self.suivi.note("course lancée", client, nom=player.name, partie=room.code, **self._race(room))
            elif path == "/api/card":
                room.play_card(player, int(body.get("index", -1)))
            elif path == "/api/cards":
                room.play_cards(player, body.get("choices"))
            elif path == "/api/advance":
                room.advance(player, str(body.get("phase") or ""))
            elif path == "/api/tour_next":
                room.tour_next(player, int(body.get("stage") or 0), str(body.get("screen") or ""))
            elif path == "/api/chat":
                room.say(player, body.get("text"))
                self.suivi.note("chat", client, nom=player.name, partie=room.code, parcours=room.choice().label,
                                message=room.chat[-1]["text"])
            elif path == "/api/lobby":
                room.back_to_lobby(player)
            else:
                raise OnlineError("Action inconnue.")
            self._note_finish(room, client)
            return {"ok": True, "version": room.version}

    def _race(self, room: Room) -> dict:
        """Ce que le suivi retient d'une course : parcours, équipes, joueurs."""
        tour = room.tour is not None
        humans = sorted({p.name for p in room.players.values() if p.teams})
        host = room.players.get(room.host)
        return {"course": room.scene_id,  # numéro de la course dans ce salon (revanches, étapes d'un Tour)
                "parcours": (f"Grand Tour ({len(room.tour_stages)} étapes)" if tour else room.choice().label),
                "hote": host.name if host else "", "equipes": room.teams, "joueurs": ", ".join(humans),
                "extensions": ", ".join(sorted(room.extensions)), "lien_secret": bool(room.hidden),
                "menu_simple": room.simple_menu}

    def _note_finish(self, room: Room, client: Optional[dict]) -> None:
        """Note une fois l'arrivée de chaque course (une étape, pour un Grand Tour)."""
        if room.ctl is None or room.ctl.phase != FINISHED or room.game is None:
            return
        key = (room.code, room.scene_id)
        if key in self._finished:
            return
        self._finished.add(key)
        winner = room.game.winner
        self.suivi.note("course finie", client, partie=room.code, **self._race(room),
                        vainqueur=f"{winner.name} — {room.team_label(winner.team)}" if winner else "")

    def _editor(self, method: str, route: str, body: dict, client: Optional[dict]) -> dict:
        """Éditeur de parcours (page /editeur) : voir online/editor_api.py."""
        if method == "GET" and route == "tiles":
            return editor_api.catalog()
        if method == "GET" and route == "open":
            return {"parcours": editor_api.openable(self.lobby), "local": self.local}
        if method == "POST" and route == "check":
            return editor_api.check(body.get("tiles"))
        if method == "POST" and route == "random":
            return editor_api.random_plan(body.get("style"), body.get("tiles"))
        if method == "POST" and route == "scene":
            return editor_api.scene(body.get("name"), body.get("tiles"))
        if method == "POST" and route == "play":
            room, player = editor_api.play(self.lobby, body.get("player"), body.get("name"), body.get("tiles"))
            self.suivi.note("création", client, nom=player.name, partie=room.code, parcours=room.choice().label,
                            lien_secret=False, menu_simple=False)
            return {"code": room.code, "token": player.token}
        if method == "POST" and route == "save":
            if not self.local:
                raise OnlineError("Sur le site en ligne, télécharge le fichier : l'enregistrement se fait sur ton PC.")
            return editor_api.save(self.lobby, body.get("name"), body.get("tiles"))
        raise OnlineError("Action inconnue.")


def stats_page(api: Api) -> str:
    """La page /stats : les parties ouvertes en ce moment et les derniers événements (depuis le dernier démarrage
    du serveur ; tout l'historique est dans le tableur)."""
    esc = html.escape
    rooms = []
    for room in list(api.lobby.rooms.values()):
        if room.game is None:
            phase = "salon"
        elif room.ctl is not None and room.ctl.phase == FINISHED:
            phase = "arrivée"
        else:
            phase = "en course"
        names = ", ".join(p.name + (" (hôte)" if p.token == room.host else "") for p in list(room.players.values()))
        idle = int((time.monotonic() - room.touched) // 60)
        rooms.append(f"<tr><td>{esc(room.code)}</td><td>{esc(room.choice().label)}</td><td>{phase}</td>"
                     f"<td>{esc(names)}</td><td>il y a {idle} min</td></tr>")
    columns = ["date", "evenement", "nom", "partie", "parcours", "joueurs", "vainqueur", "message", "appareil",
               "visiteur"]
    events = "".join("<tr>" + "".join(f"<td>{esc(str(row.get(c, '')))}</td>" for c in columns) + "</tr>"
                     for row in api.suivi.last(200))
    sheet = "envoyé au tableur" if api.suivi.url else "pas de tableur (SUIVI_URL n'est pas réglée)"
    return f"""<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Suivi Flamme Rouge</title>
<style>body{{font:14px system-ui,sans-serif;margin:16px;background:#0f172a;color:#e2e8f0}}
h1{{font-size:20px}}h2{{font-size:16px;margin-top:24px}}.wrap{{overflow-x:auto}}
table{{border-collapse:collapse;min-width:100%}}td,th{{border-bottom:1px solid #334155;padding:6px 8px;text-align:left;
white-space:nowrap}}th{{color:#94a3b8;font-weight:600}}.muted{{color:#94a3b8}}</style></head><body>
<h1>Suivi Flamme Rouge</h1><p class="muted">Depuis le dernier démarrage du serveur · {sheet}</p>
<h2>Parties ouvertes ({len(rooms)})</h2><div class="wrap"><table>
<tr><th>Code</th><th>Parcours</th><th>Où</th><th>Joueurs</th><th>Dernière action</th></tr>{"".join(rooms)}</table></div>
<h2>Derniers événements</h2><div class="wrap"><table>
<tr>{"".join(f"<th>{c}</th>" for c in columns)}</tr>{events}</table></div></body></html>"""


class StaticFiles:
    """Les fichiers du site, gardés en mémoire avec leur version compressée et leur empreinte ; relus si le fichier a
    changé sur le disque (on modifie le site pendant que le serveur tourne)."""

    def __init__(self) -> None:
        self._files: dict = {}  # nom -> (date et taille du fichier, contenu, contenu compressé ou None, empreinte)

    def get(self, name: str, content_type: str) -> tuple[bytes, Optional[bytes], str]:
        path = os.path.join(STATIC_DIR, name)
        info = os.stat(path)
        stamp = (info.st_mtime_ns, info.st_size)
        known = self._files.get(name)
        if known is None or known[0] != stamp:
            with open(path, "rb") as handle:
                data = handle.read()
            packed = gzip.compress(data, 9) if not content_type.startswith("image/") else None
            # W/ : la même empreinte pour la version compressée et l'autre
            known = (stamp, data, packed, f'W/"{hashlib.sha256(data).hexdigest()[:16]}"')
            self._files[name] = known
        return known[1:]


def make_handler(api: Api):
    files = StaticFiles()

    class Handler(BaseHTTPRequestHandler):
        server_version = "FlammeRouge/1.0"
        timeout = SOCKET_TIMEOUT

        def log_message(self, fmt, *args):  # journal discret : seulement les erreurs
            pass

        def _gzip_ok(self) -> bool:
            """Le navigateur accepte-t-il une réponse compressée ?"""
            for item in (self.headers.get("Accept-Encoding") or "").lower().split(","):
                name, _, options = item.partition(";")
                if name.strip() == "gzip":
                    return options.replace(" ", "") not in ("q=0", "q=0.0", "q=0.00", "q=0.000")
            return False

        def _send(self, status: int, data: bytes, content_type: str, cache: str = "no-store", packed: bool = False,
                  etag: str = "") -> None:
            """`packed` : `data` est déjà compressé (gzip)."""
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache)
            self.send_header("Vary", "Accept-Encoding")
            if packed:
                self.send_header("Content-Encoding", "gzip")
            if etag:
                self.send_header("ETag", etag)
            self.send_header("X-Content-Type-Options", "nosniff")
            try:
                self.end_headers()
                self.wfile.write(data)
            except ConnectionError:  # la page a été fermée avant la réponse : rien à signaler
                self.close_connection = True

        def _json(self, status: int, payload: dict) -> None:
            data = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            packed = len(data) > GZIP_MIN and self._gzip_ok()
            self._send(status, gzip.compress(data, 5) if packed else data, "application/json; charset=utf-8",
                       packed=packed)

        def _static(self, name: str) -> None:
            """Un fichier du site. Three.js (numéro de version dans son adresse) reste en cache ; pour les autres, le
            navigateur demande à chaque fois s'ils ont changé (« 304 » : rien à retélécharger)."""
            kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
            data, packed, etag = files.get(name, kind)
            cache = "public, max-age=31536000, immutable" if name.startswith(THREE_DIR) else "no-cache"
            if etag in (self.headers.get("If-None-Match") or ""):
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", cache)
                self.send_header("Vary", "Accept-Encoding")
                self.end_headers()
                return
            use = packed is not None and self._gzip_ok()
            text = kind.startswith("text/") or kind.endswith("javascript")
            self._send(200, packed if use else data, kind + ("; charset=utf-8" if text else ""), cache, use, etag)

        def _api(self, method: str) -> None:
            url = urlparse(self.path)
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            body = {}
            if method == "POST":
                try:
                    length = int(self.headers.get("Content-Length") or 0)
                except ValueError:
                    length = -1
                if length < 0:
                    return self._json(400, {"error": "Requête illisible."})
                if length > MAX_BODY:
                    return self._json(413, {"error": "Requête trop grosse."})
                try:
                    body = json.loads(self.rfile.read(length) or b"{}")
                    if not isinstance(body, dict):
                        raise ValueError
                except ValueError:
                    return self._json(400, {"error": "Requête illisible."})
            try:
                self._json(200, api.handle(method, url.path, query, body, self._client()))
            except OnlineError as exc:
                self._json(400, {"error": str(exc)})
            except (ValueError, TypeError):
                self._json(400, {"error": "Requête invalide."})
            except Exception as exc:  # une erreur du jeu ne doit pas faire tomber le serveur
                print("Erreur :", repr(exc), file=sys.stderr)
                self._json(500, {"error": "Erreur du serveur."})

        def _client(self) -> dict:
            """L'adresse du visiteur (derrière Render, la première de X-Forwarded-For) et son navigateur."""
            forwarded = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
            return {"ip": forwarded or self.client_address[0], "agent": self.headers.get("User-Agent") or ""}

        def do_GET(self) -> None:  # noqa: N802
            url = urlparse(self.path)
            path = url.path
            if path.startswith("/api/"):
                return self._api("GET")
            if path == "/stats":  # le suivi, avec le mot de passe STATS_CLE (sinon : comme une page inconnue)
                key = parse_qs(url.query).get("cle", [""])[0]
                if not api.suivi.allows(key):
                    return self._send(404, b"Introuvable", "text/plain; charset=utf-8")
                return self._send(200, stats_page(api).encode("utf-8"), "text/html; charset=utf-8")
            name = STATIC_FILES.get(path)
            if name is None:
                return self._send(404, b"Introuvable", "text/plain; charset=utf-8")
            self._static(name)

        def do_POST(self) -> None:  # noqa: N802
            if urlparse(self.path).path.startswith("/api/"):
                return self._api("POST")
            self._send(404, b"Introuvable", "text/plain; charset=utf-8")

    return Handler


class GameServer(ThreadingHTTPServer):
    # Sous Windows, « réutiliser l'adresse » laisse deux serveurs écouter le même port sans erreur (l'ancien
    # continue de répondre) : on refuse plutôt de démarrer si le port est déjà pris.
    allow_reuse_address = os.name != "nt"


def start_server(host: str = "127.0.0.1", port: int = DEFAULT_PORT) -> GameServer:
    """Le serveur prêt à écouter (port 0 : un port libre, voir `server_address`). Quitte si le port est pris."""
    try:
        api = Api(local=host in ("127.0.0.1", "localhost", "::1"), suivi=Suivi.from_env())
        httpd = GameServer((host, port), make_handler(api))
    except OSError:
        print(f"Le port {port} est déjà utilisé : un serveur Flamme Rouge tourne sans doute déjà "
              f"(ferme sa fenêtre), ou choisis-en un autre avec --port.")
        sys.exit(1)
    httpd.daemon_threads = True
    return httpd


def serve(host: str = "127.0.0.1", port: int = DEFAULT_PORT) -> None:
    httpd = start_server(host, port)
    shown = "127.0.0.1" if host in ("127.0.0.1", "0.0.0.0") else host
    print(f"Flamme Rouge en ligne : http://{shown}:{port}  (Ctrl+C pour arrêter)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("Serveur arrêté.")
    finally:
        httpd.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Serveur des parties à distance de Flamme Rouge")
    parser.add_argument("--port", type=int, default=None, help="pour un essai sur ce PC (défaut : 8770)")
    args = parser.parse_args()
    # Render fournit le port dans PORT et joint le serveur de l'extérieur du conteneur.
    hosted_port = os.environ.get("PORT")
    if hosted_port and args.port is None:
        serve("0.0.0.0", int(hosted_port))
    else:  # essai sur ce PC : seulement lui
        serve("127.0.0.1", args.port or DEFAULT_PORT)


if __name__ == "__main__":
    main()
