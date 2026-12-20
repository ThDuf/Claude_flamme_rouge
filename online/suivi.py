"""Le suivi du site : qui crée une partie, qui la rejoint, quelles courses sont lancées et finies.

Chaque événement est :
  - écrit sur une ligne du journal du serveur (« [suivi] {...} », visible dans les journaux de Render) ;
  - gardé en mémoire (les MAX_RECENT derniers), pour la page /stats ;
  - envoyé en arrière-plan à un tableur Google Sheets si SUIVI_URL est réglée (voir docs/en_ligne.md, « Suivi des
    connexions ») : sur l'offre gratuite de Render, le disque s'efface à chaque redémarrage, le tableur garde tout.

Variables d'environnement (sur Render : Environment) :
  SUIVI_URL  l'adresse du script Google Apps Script relié au tableur (sans elle : pas d'envoi) ;
  SUIVI_SEL  un mot quelconque, gardé secret : l'adresse IP n'est jamais notée, seulement une empreinte salée
             avec ce mot (le même visiteur garde la même empreinte d'un redémarrage à l'autre) ;
  STATS_CLE  le mot de passe de la page /stats (…/stats?cle=MOT) ; sans lui, la page n'existe pas.

L'envoi au tableur ne ralentit jamais le jeu : une file et un fil d'exécution à part ; s'il échoue, l'événement
reste dans le journal et en mémoire.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import queue
import secrets
import sys
import threading
import time
import urllib.request
from collections import deque
from datetime import datetime, timezone
from typing import Optional

MAX_RECENT = 500  # événements gardés en mémoire pour /stats
MAX_QUEUE = 1000  # au-delà (tableur injoignable longtemps), les nouveaux événements ne partent plus au tableur
SEND_TIMEOUT = 10  # secondes
MAX_FIELD = 200  # longueur maximale d'un champ (un navigateur peut envoyer n'importe quoi)
try:  # les dates à l'heure de Paris (le serveur de Render est à l'heure UTC)
    from zoneinfo import ZoneInfo
    ZONE = ZoneInfo("Europe/Paris")
except Exception:  # pas de base des fuseaux sur cette machine : l'heure UTC
    ZONE = timezone.utc


def device(user_agent: str) -> str:
    """« téléphone », « tablette » ou « ordinateur », d'après le navigateur."""
    ua = (user_agent or "").lower()
    if "ipad" in ua or ("android" in ua and "mobile" not in ua) or "tablet" in ua:
        return "tablette"
    if "mobi" in ua or "iphone" in ua or "android" in ua:
        return "téléphone"
    return "ordinateur" if ua else "inconnu"


class Suivi:
    def __init__(self, url: Optional[str] = None, salt: Optional[str] = None, stats_key: Optional[str] = None,
                 send=None, clock=time.time, echo: bool = True) -> None:
        """`send(url, data)` remplace l'envoi HTTP (tests) ; `echo` : écrire aussi dans le journal du serveur."""
        self.url = url or None
        self._random_salt = not salt
        self.salt = salt or secrets.token_hex(16)  # sans SUIVI_SEL : une empreinte qui change à chaque démarrage
        self.stats_key = stats_key or None
        self.recent: deque = deque(maxlen=MAX_RECENT)
        self.lock = threading.Lock()
        self.clock = clock
        self.echo = echo
        self._send = send or self._post
        self._queue: Optional[queue.Queue] = None
        if self.url:
            self._queue = queue.Queue(MAX_QUEUE)
            threading.Thread(target=self._worker, name="suivi", daemon=True).start()

    @classmethod
    def from_env(cls) -> "Suivi":
        def env(name):  # sans les espaces ni retours à la ligne collés par erreur autour de la valeur
            return (os.environ.get(name) or "").strip() or None
        return cls(env("SUIVI_URL"), env("SUIVI_SEL"), env("STATS_CLE"))

    def visitor(self, ip: str) -> str:
        """Une empreinte courte de l'adresse IP (jamais l'adresse elle-même)."""
        if not ip:
            return ""
        return hashlib.sha256((self.salt + "|" + ip).encode("utf-8")).hexdigest()[:10]

    def note(self, event: str, client: Optional[dict] = None, **details) -> dict:
        """Note un événement ; `client` : {"ip", "agent"} de la requête (ni l'un ni l'autre n'est gardé tel quel)."""
        client = client or {}
        row = {"date": datetime.fromtimestamp(self.clock(), ZONE).strftime("%Y-%m-%d %H:%M:%S"), "evenement": event}
        for key, value in details.items():
            row[key] = value if isinstance(value, (int, bool)) or value is None else str(value)[:MAX_FIELD]
        row["appareil"] = device(client.get("agent", ""))
        row["visiteur"] = self.visitor(client.get("ip", ""))
        with self.lock:
            self.recent.append(row)
        if self.echo:
            print("[suivi]", json.dumps(row, ensure_ascii=False), file=sys.stderr, flush=True)
        if self._queue is not None:
            try:
                self._queue.put_nowait(row)
            except queue.Full:
                pass
        return row

    def last(self, count: int = 100) -> list[dict]:
        with self.lock:
            return list(self.recent)[-count:][::-1]

    def allows(self, key) -> bool:
        """Le mot de passe de /stats est-il le bon ? (toujours non si STATS_CLE n'est pas réglée)"""
        return bool(self.stats_key) and hmac.compare_digest(str(key or "").strip(), self.stats_key)

    def status(self) -> dict:
        """Ce que le suivi a reçu de Render (sans aucune valeur) : pour vérifier les réglages, via /api/info."""
        return {"tableur": bool(self.url), "stats": bool(self.stats_key), "sel": not self._random_salt}

    # ------------------------------------------------------------------ envoi au tableur

    def _worker(self) -> None:
        while True:
            row = self._queue.get()
            try:
                self._send(self.url, json.dumps(row, ensure_ascii=False).encode("utf-8"))
            except Exception as exc:  # le tableur est injoignable : tant pis, l'événement est dans le journal
                print("[suivi] envoi au tableur impossible :", repr(exc), file=sys.stderr, flush=True)
            finally:
                self._queue.task_done()

    def wait_sent(self) -> None:
        """Attend que tous les événements soient partis (tests)."""
        if self._queue is not None:
            self._queue.join()

    @staticmethod
    def _post(url: str, data: bytes) -> None:
        request = urllib.request.Request(url, data=data, method="POST",
                                         headers={"Content-Type": "application/json; charset=utf-8"})
        with urllib.request.urlopen(request, timeout=SEND_TIMEOUT) as response:
            response.read()
