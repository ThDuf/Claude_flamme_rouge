"""Parcours au hasard avec les tuiles de la boîte : un parcours entier, ou la suite d'un parcours commencé.

On pose les tuiles une à une, au hasard selon le style voulu, en revenant en arrière quand la route se recouperait.
Parmi plusieurs essais, on garde le plus compact et le mieux vallonné (pas de descente avant d'avoir grimpé).
"""
from __future__ import annotations

import math
import random
import time
from typing import Optional, Sequence

from .official import OFFICIAL_TILES
from .tiles import (
    CELL_TO_TERRAIN, KIND_FINISH, KIND_SHARP, KIND_SOFT, KIND_START, KIND_STRAIGHT, OFFICIAL_MAX, Tile, has_errors,
    validate,
)
from .track import ASCENT, DESCENT

STYLES = {"plat": 0.12, "vallonne": 0.5, "montagne": 0.92}  # chance de poser la face montagne d'une tuile
GAP = 2.2  # écart voulu entre deux bouts de route (entre centres de cases) : plus que le minimum jouable
NEIGHBOURS = 3  # les cases aussi proches le long de la route ne comptent pas
MAX_STEPS = 600  # tuiles essayées avant d'abandonner un essai
MAX_TRIES = 40
TIME_BUDGET = 0.4  # secondes : le serveur en ligne est petit
SHAPE = 1.7  # largeur / hauteur d'une carte agréable à l'écran

Pose = tuple[float, float, float]


def _lay(tile: Tile, pose: Pose) -> tuple[list[tuple[float, float]], Pose]:
    """Les centres des cases d'une tuile posée au bout de la route, et le nouveau bout."""
    centers = []
    x, y, h = pose
    for angle in tile.angles:
        turn = math.radians(angle)
        chord = 2 * math.sin(turn / 2) / turn if turn else 1.0
        nx, ny = x + chord * math.cos(h + turn / 2), y + chord * math.sin(h + turn / 2)
        centers.append(((x + nx) / 2, (y + ny) / 2))
        x, y, h = nx, ny, h + turn
    return centers, (x, y, h)


def _climb(tile: Tile) -> int:
    kinds = [CELL_TO_TERRAIN[c] for c in tile.cells]
    return kinds.count(ASCENT) - kinds.count(DESCENT)


def _free(road: list, centers: list) -> bool:
    n = len(road)
    for k, (x, y) in enumerate(centers):
        for px, py in road[:max(0, n + k - NEIGHBOURS)]:
            if (px - x) ** 2 + (py - y) ** 2 < GAP * GAP:
                return False
    return True


def _remaining(tiles: Sequence[Tile], rng: random.Random) -> list[str]:
    """Les tuiles encore dans la boîte (lettres minuscules), sans dépasser son contenu par type de tuile."""
    used = {t.letter.lower() for t in tiles if t.letter}
    out = []
    for kind in (KIND_STRAIGHT, KIND_SOFT, KIND_SHARP):
        letters = [c for c, t in OFFICIAL_TILES.items() if c.islower() and t.kind == kind and c not in used]
        rng.shuffle(letters)
        out += letters[:max(0, OFFICIAL_MAX[kind] - sum(t.kind == kind for t in tiles))]
    return out


def _attempt(head: list[Tile], box: list[str], finish: Tile, mountain: float, rng: random.Random,
             deadline: float) -> Optional[tuple[float, list[Tile]]]:
    """Un essai : (note, parcours), la plus petite note étant la meilleure ; None si on n'a pas trouvé."""
    road: list = []
    pose: Pose = (0.0, 0.0, 0.0)
    height = 0
    for tile in head:
        centers, pose = _lay(tile, pose)
        road += centers
        height += _climb(tile)
    steps = 0

    def extend(tiles: list, road: list, pose: Pose, height: int, box: list) -> Optional[tuple[list, list]]:
        nonlocal steps
        if not box:
            centers, _ = _lay(finish, pose)
            return (tiles + [finish], road + centers) if _free(road, centers) else None
        options = []
        for letter in box:
            face = OFFICIAL_TILES[letter.upper() if rng.random() < mountain else letter]
            weight = 1.0
            if _climb(face) < 0:  # une descente vient après une montée
                weight = 3.0 if height + _climb(face) >= 0 else 0.08
            options.append((rng.random() ** (1 / weight), letter, face))
        for _, letter, face in sorted(options, key=lambda o: -o[0]):
            steps += 1
            if steps > MAX_STEPS or time.monotonic() > deadline:
                return None
            centers, end = _lay(face, pose)
            if _free(road, centers):
                rest = [c for c in box if c != letter]
                done = extend(tiles + [face], road + centers, end, height + _climb(face), rest)
                if done:
                    return done
        return None

    found = extend(head, road, pose, height, box)
    if found is None:
        return None
    tiles, road = found
    xs, ys = [p[0] for p in road], [p[1] for p in road]
    size = max((max(xs) - min(xs)) / SHAPE, max(ys) - min(ys))
    altitude = lowest = 0
    for tile in tiles:
        altitude += _climb(tile)
        lowest = min(lowest, altitude)
    return size - lowest * 1.5, tiles


def generate(style: str = "vallonne", head: Sequence[Tile] = (), rng: Optional[random.Random] = None,
             budget: float = TIME_BUDGET) -> Optional[list[Tile]]:
    """Un parcours sans croisement avec toutes les tuiles de la boîte. `head` : le début déjà posé (gardé tel quel ;
    son arrivée, s'il en a une, reste à la fin). None si rien ne convient."""
    if style not in STYLES:
        raise ValueError(f"Style de parcours inconnu : {style!r}")
    rng = rng or random.Random()
    mountain = STYLES[style]

    def face(letter: str) -> Tile:
        return OFFICIAL_TILES[letter.upper() if rng.random() < mountain else letter]

    head = list(head)
    finish = head.pop() if head and head[-1].kind == KIND_FINISH else face("u")
    if not head or head[0].kind != KIND_START:
        head.insert(0, face("a"))
    if any(t.kind in (KIND_START, KIND_FINISH) for t in head[1:]):
        return None
    deadline = time.monotonic() + budget
    best = None
    for _ in range(MAX_TRIES):
        found = _attempt(head, _remaining(head, rng), finish, mountain, rng, deadline)
        if found and (best is None or found[0] < best[0]) and not has_errors(validate(found[1])):
            best = found
        if time.monotonic() > deadline:
            break
    return best[1] if best else None
