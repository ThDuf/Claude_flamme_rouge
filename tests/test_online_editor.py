"""Éditeur de parcours dans le navigateur : catalogue, règles, hasard, partie directe, enregistrement local."""
import json
import os

import pytest

from online.rooms import Lobby, OnlineError
from online.server import Api


def call(api, path, method="POST", **body):
    query = {k: str(v) for k, v in body.items()} if method == "GET" else {}
    return api.handle(method, path, query, {} if method == "GET" else body)


def example(api):
    return call(api, "/api/editor/open", "GET")["parcours"][0]["tiles"]


def test_catalog_is_the_box_with_two_faces_per_tile():
    cat = call(Api(), "/api/editor/tiles", "GET")
    groups = {g["kind"]: g["tiles"] for g in cat["groups"]}
    assert {k: len(v) for k, v in groups.items()} == {
        "start": 1, "finish": 1, "straight": 7, "soft": 6, "sharp": 6, "peloton": 9}
    assert ["b", "B"] in groups["straight"] and ["2"] in groups["peloton"]
    for group in cat["groups"]:
        for faces in group["tiles"]:
            assert all(cat["faces"][c]["letter"] == c and cat["faces"][c]["label"] for c in faces)


def test_check_gives_issues_labels_and_climbs():
    api = Api()
    tiles = example(api)
    ok = call(api, "/api/editor/check", tiles=tiles)
    assert ok["playable"] and len(ok["climbs"]) == 2 and len(ok["labels"]) == len(tiles)
    broken = call(api, "/api/editor/check", tiles=tiles[:-1])  # sans l'arrivée
    assert not broken["playable"] and broken["climbs"] == []
    assert any(i["level"] == "error" for i in broken["issues"])
    assert not call(api, "/api/editor/check", tiles=[])["playable"]
    sharp = {"kind": "sharp", "direction": "L", "cells": "ff"}
    loop = call(api, "/api/editor/check", tiles=[tiles[0]] + [sharp] * 5 + [tiles[-1]])
    assert any(i["level"] == "error" and i["tile"] is not None for i in loop["issues"])
    for bad in ([{"kind": "inconnu"}], "pas une liste", tiles * 9):
        with pytest.raises(OnlineError):
            call(api, "/api/editor/check", tiles=bad)


def test_open_lists_tracks_with_their_tiles():
    listed = call(Api(), "/api/editor/open", "GET")["parcours"]
    assert listed[0]["group"] == "Exemple"
    assert {"Parcours officiels", "Extension Peloton", "Circuits de base"} <= {p["group"] for p in listed}
    assert all(p["tiles"] for p in listed)


def test_random_tracks_and_completion():
    api = Api()
    tiles = call(api, "/api/editor/random", style="montagne")["tiles"]
    assert len(tiles) == 21 and call(api, "/api/editor/check", tiles=tiles)["issues"] == []
    longer = call(api, "/api/editor/random", style="plat", tiles=tiles[:5])["tiles"]
    assert longer[:5] == tiles[:5] and len(longer) == 21
    with pytest.raises(OnlineError):
        call(api, "/api/editor/random", style="lunaire")
    with pytest.raises(OnlineError):
        call(api, "/api/editor/random", style="plat", tiles=[tiles[-1], tiles[0]])  # l'arrivée avant le départ


def test_scene_for_the_3d_view():
    api = Api()
    tiles = example(api)
    scene = call(api, "/api/editor/scene", tiles=tiles, name="")
    assert scene["name"] == "Mon parcours" and scene["n"] == 59 and len(scene["squares"]) > 60
    with pytest.raises(OnlineError):
        call(api, "/api/editor/scene", tiles=tiles[:-1], name="x")


def test_play_opens_a_room_on_the_track_even_online(tmp_path):
    api = Api(Lobby(str(tmp_path)))  # site en ligne
    tiles = example(api)
    host = call(api, "/api/editor/play", player="Alice", name="  Tour du   lac ", tiles=tiles)
    lobby = call(api, "/api/state", "GET", code=host["code"], token=host["token"])["lobby"]
    assert lobby["parcours_label"] == "Tour du lac" and not lobby["simple_menu"]
    assert [p["group"] for p in lobby["hidden_parcours"]] == ["Créé dans l'éditeur"]
    call(api, "/api/start", code=host["code"], token=host["token"])
    assert "race" in call(api, "/api/state", "GET", code=host["code"], token=host["token"])
    # les autres salons ne le voient pas, et rien n'est écrit sur le serveur
    other = call(api, "/api/create", name="Bob")
    assert not call(api, "/api/state", "GET", code=other["code"], token=other["token"])["lobby"]["hidden_parcours"]
    assert not os.listdir(tmp_path)
    with pytest.raises(OnlineError):
        call(api, "/api/editor/play", player="Alice", name="Cassé", tiles=tiles[:-1])
    with pytest.raises(OnlineError):
        call(api, "/api/editor/play", player="", name="x", tiles=tiles)


def test_saving_is_for_the_local_server_only(tmp_path):
    hosted = Api(Lobby(str(tmp_path)))
    with pytest.raises(OnlineError):
        call(hosted, "/api/editor/save", name="Mon tour", tiles=example(hosted))
    assert not os.listdir(tmp_path)


def test_saved_track_appears_in_open_rooms(tmp_path):
    api = Api(Lobby(str(tmp_path)), local=True)
    host = call(api, "/api/create", name="Alice")  # salon déjà ouvert avant l'enregistrement
    tiles = example(api)
    with pytest.raises(OnlineError):  # un parcours injouable ne s'enregistre pas
        call(api, "/api/editor/save", name="Cassé", tiles=tiles[:-1])
    with pytest.raises(OnlineError):
        call(api, "/api/editor/save", name="../", tiles=tiles)
    saved = call(api, "/api/editor/save", name="../Mon/ parcours", tiles=tiles)
    assert saved["saved"] == "Mon parcours" and not saved["replaced"]
    assert os.listdir(tmp_path) == ["Mon parcours.json"]  # pas de chemin : le fichier reste dans le dossier
    with open(tmp_path / "Mon parcours.json", encoding="utf-8") as handle:
        assert len(json.load(handle)["tiles"]) == len(tiles)
    assert call(api, "/api/editor/save", name="Mon parcours", tiles=tiles)["replaced"]
    keys = [p["key"] for p in call(api, "/api/info", "GET")["parcours"]]
    assert saved["key"] in keys
    call(api, "/api/settings", code=host["code"], token=host["token"], parcours=saved["key"])
    lobby = call(api, "/api/state", "GET", code=host["code"], token=host["token"])["lobby"]
    assert lobby["parcours_label"] == "Mon parcours"
