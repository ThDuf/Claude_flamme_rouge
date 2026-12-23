"""Parcours au hasard : toujours jouables, avec les tuiles de la boîte."""
import random

import pytest

from flamme_rouge.generator import STYLES, generate
from flamme_rouge.official import official_tile
from flamme_rouge.tiles import KIND_FINISH, OFFICIAL_TOTAL, plan_to_track, validate


@pytest.mark.parametrize("style", list(STYLES))
@pytest.mark.parametrize("seed", range(4))
def test_random_tracks_use_the_whole_box_without_any_warning(style, seed):
    tiles = generate(style, rng=random.Random(seed))
    assert len(tiles) == OFFICIAL_TOTAL and validate(tiles) == []
    assert {t.letter.lower() for t in tiles} == set("abcdefghijklmnopqrstu")


def test_style_changes_the_climbs():
    def climbs(style):
        return sum(plan_to_track(generate(style, rng=random.Random(s))).layout.count("A") for s in range(4))

    assert climbs("plat") < climbs("vallonne") < climbs("montagne")
    with pytest.raises(ValueError):
        generate("lunaire")


def test_completing_keeps_what_is_already_there():
    head = [official_tile(c) for c in "abLe"]
    tiles = generate("vallonne", head + [official_tile("U")], random.Random(1))
    assert tiles[:4] == head and tiles[-1].letter == "U" and len(tiles) == OFFICIAL_TOTAL and validate(tiles) == []
    # sans départ ni arrivée : ils sont ajoutés
    tiles = generate("plat", [official_tile("c")], random.Random(1))
    assert tiles[1].letter == "c" and tiles[-1].kind == KIND_FINISH and len(tiles) == OFFICIAL_TOTAL


def test_impossible_heads_give_nothing():
    loop = [official_tile("a")] + [official_tile(c) for c in "egiJ"]  # la route se recoupe déjà
    assert generate("plat", loop, random.Random(1), budget=0.1) is None
    assert generate("plat", [official_tile(c) for c in "abua"], random.Random(1), budget=0.1) is None
