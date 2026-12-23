"""Éditeur de parcours dans le navigateur : ce que le serveur calcule pour lui (sans état).

La page garde le parcours en cours (liste de tuiles) et le dessine elle-même (online/static/trace.js) ; elle l'envoie à
chaque modification et le serveur répond avec les règles : erreurs, avertissements, cols. Il compose aussi des
parcours au hasard, donne la route en 3D et crée une partie sur le parcours en cours.
Enregistrer dans le dossier `parcours/` n'est possible que sur un serveur local (python main.py).
"""
from __future__ import annotations

import json
import os
import re

from flamme_rouge.boardview import climbs
from flamme_rouge.catalog import choice_from_tiles
from flamme_rouge.generator import STYLES, generate
from flamme_rouge.official import OFFICIAL_TILES, PELOTON_TILES
from flamme_rouge.scene import build_scene
from flamme_rouge.tiles import (
    ERROR, FILE_VERSION, KIND_FINISH, KIND_SHARP, KIND_SOFT, KIND_START, KIND_STRAIGHT, Tile, example_plan, has_errors,
    plan_from_json, plan_to_json, plan_to_track, validate,
)

from .rooms import Lobby, OnlineError, Player, Room

MAX_TILES = 80
NAME_MAX = 40
KIND_GROUPS = [(KIND_START, "Départ"), (KIND_FINISH, "Arrivée"), (KIND_STRAIGHT, "Lignes droites"),
               (KIND_SOFT, "Virages doux"), (KIND_SHARP, "Virages serrés")]
GROUP_EDITOR = "Créé dans l'éditeur"
DEFAULT_NAME = "Mon parcours"


def tile_json(tile: Tile) -> dict:
    item = {"kind": tile.kind, "direction": tile.direction, "cells": tile.cells}
    if tile.letter:
        item["letter"] = tile.letter
    return item


def parse_tiles(items) -> list[Tile]:
    """Les tuiles envoyées par la page (même format que les fichiers .json)."""
    if not isinstance(items, list):
        raise OnlineError("Parcours illisible.")
    if len(items) > MAX_TILES:
        raise OnlineError(f"Au plus {MAX_TILES} tuiles.")
    try:
        return plan_from_json(json.dumps({"version": FILE_VERSION, "tiles": items}))
    except ValueError as exc:
        raise OnlineError(str(exc)) from exc


def playable_tiles(items) -> list[Tile]:
    tiles = parse_tiles(items)
    problems = [i.text for i in validate(tiles) if i.level == ERROR]
    if problems:
        raise OnlineError("Ce parcours a des erreurs : " + " ".join(problems))
    return tiles


def catalog() -> dict:
    """Les tuiles de la boîte, rangées par type : chacune avec ses deux faces (b et B), puis celles de Peloton."""
    groups = []
    for kind, label in KIND_GROUPS:
        letters = sorted(c for c, t in OFFICIAL_TILES.items() if c.islower() and t.kind == kind)
        groups.append({"kind": kind, "label": label, "tiles": [[c, c.upper()] for c in letters]})
    groups.append({"kind": "peloton", "label": "Extension Peloton", "tiles": [[n] for n in PELOTON_TILES]})
    faces = {c: {**tile_json(t), "label": t.label} for c, t in {**OFFICIAL_TILES, **PELOTON_TILES}.items()}
    return {"groups": groups, "faces": faces}


def check(items) -> dict:
    """Ce que les règles disent du parcours en cours : messages, jouable ou non, nom des tuiles, cols."""
    tiles = parse_tiles(items)
    issues = validate(tiles)
    playable = not has_errors(issues)
    return {
        "issues": [{"level": "error" if i.level == ERROR else "warning", "text": i.text, "tile": i.tile} for i in issues],
        "playable": playable,
        "labels": [t.label for t in tiles],
        "climbs": [list(c) for c in climbs(plan_to_track(tiles))] if playable else [],
    }


def openable(lobby: Lobby) -> list[dict]:
    """Les parcours qu'on peut ouvrir dans l'éditeur, avec leurs tuiles (la page en dessine la vignette)."""
    out = [{"label": "Parcours d'exemple", "group": "Exemple", "tiles": [tile_json(t) for t in example_plan()]}]
    out += [{"label": c.label, "group": c.group, "tiles": [tile_json(t) for t in c.tiles]}
            for c in lobby.choices() if c.tiles]
    return out


def random_plan(style, items=None) -> dict:
    """Un parcours au hasard ; avec `items`, la suite du parcours commencé, avec le reste de la boîte."""
    if style not in STYLES:
        raise OnlineError("Style de parcours inconnu.")
    tiles = generate(style, parse_tiles(items or []))
    if tiles is None:
        raise OnlineError("Impossible de continuer ce parcours sans que la route se recoupe : enlève quelques tuiles.")
    return {"tiles": [tile_json(t) for t in tiles]}


def scene(name, items) -> dict:
    """La route du parcours pour la vue 3D (board3d.js)."""
    return build_scene(plan_to_track(playable_tiles(items)), track_name(name))


def play(lobby: Lobby, player_name, name, items) -> tuple[Room, Player]:
    """Une nouvelle partie sur ce parcours, que seul ce salon voit : rien n'est écrit sur le serveur."""
    label = track_name(name)
    choice = choice_from_tiles(f"editeur:{label}", label, GROUP_EDITOR, playable_tiles(items))
    return lobby.create(player_name, own=choice)


def track_name(name) -> str:
    return " ".join(str(name or "").split())[:NAME_MAX] or DEFAULT_NAME


def clean_file_name(name) -> str:
    """Un nom de fichier sûr : lettres, chiffres, espaces, tirets ; pas de chemin."""
    name = re.sub(r"[^\w \-'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]", "", str(name or ""), flags=re.UNICODE)
    name = " ".join(name.split())[:NAME_MAX].strip(" .")
    if not name:
        raise OnlineError("Choisis un nom pour le parcours.")
    return name


def save(lobby: Lobby, name, items) -> dict:
    """Enregistre le parcours dans `parcours/` (serveur local seulement) ; il apparaît dans « Mes parcours »."""
    tiles = playable_tiles(items)
    name = clean_file_name(name)
    folder = lobby.parcours_dir
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, name + ".json")
    existed = os.path.exists(path)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(plan_to_json(tiles))
    lobby.refresh_choices()
    return {"saved": name, "replaced": existed, "key": f"mine:{name}"}
