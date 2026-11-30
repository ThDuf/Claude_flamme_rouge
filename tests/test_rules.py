import pytest

from flamme_rouge import ROULEUR, SPRINTEUR, Card, Game, Track
from flamme_rouge.cards import exhaustion_card, starting_deck


def key(rider):
    return f"{rider.team}{'r' if rider.kind == ROULEUR else 's'}"


def make(layout, positions, teams=2):
    """Crée une partie où les coureurs listés sont placés ('0r' = rouleur de l'équipe 0).
    Les autres sont envoyés très loin derrière pour ne pas gêner."""
    g = Game(Track(layout), num_teams=teams, seed=1)
    far = -100
    for r in g.riders:
        if key(r) in positions:
            r.position = positions[key(r)]
        else:
            r.position = far
            far -= 10
    count = {}
    for r in g.riders:
        r.lane = count.get(r.position, 0)
        count[r.position] = r.lane + 1
    return g


def rider(g, k):
    return next(r for r in g.riders if key(r) == k)


def move(g, values):
    played = {r: Card(values.get(key(r), 0)) for r in g.riders}
    g.movement_phase(played)


# ------------------------------------------------------------------ paquets


def test_decks():
    rouleur = sorted(c.value for c in starting_deck(ROULEUR))
    sprinteur = sorted(c.value for c in starting_deck(SPRINTEUR))
    assert rouleur == [3] * 3 + [4] * 3 + [5] * 3 + [6] * 3 + [7] * 3
    assert sprinteur == [2] * 3 + [3] * 3 + [4] * 3 + [5] * 3 + [9] * 3


def test_draw_reshuffles_recycle_when_pile_runs_out():
    g = make("." * 10, {})
    r = rider(g, "0r")
    r.draw_pile = [Card(3), Card(4)]
    r.recycle = [Card(5), Card(6), Card(7)]
    hand = r.draw_hand(4, g.rng)
    assert len(hand) == 4
    assert len(r.draw_pile) == 1 and r.recycle == []


def test_draw_takes_what_it_can():
    g = make("." * 10, {})
    r = rider(g, "0r")
    r.draw_pile, r.recycle = [Card(3)], []
    assert r.draw_hand(4, g.rng) == [Card(3)]


# ----------------------------------------------------------- phase d'énergie


def test_energy_phase_plays_one_and_recycles_three():
    g = Game(Track("." * 30), num_teams=2, seed=3)
    played = g.energy_phase(lambda game, r, hand: hand[0])
    for r in g.riders:
        assert not played[r].exhaustion
        assert len(r.recycle) == 3 and len(r.draw_pile) == 11
        assert len(r.draw_pile) + len(r.recycle) + 1 == 15


def test_energy_phase_without_cards_plays_exhaustion_card():
    g = Game(Track("." * 30), num_teams=2, seed=3)
    r = g.riders[0]
    r.draw_pile, r.recycle = [], []
    played = g.energy_phase(lambda game, rr, hand: hand[0])
    assert played[r] == exhaustion_card()


def test_chooser_must_pick_from_hand():
    g = Game(Track("." * 30), num_teams=2, seed=3)
    with pytest.raises(ValueError):
        g.energy_phase(lambda game, r, hand: Card(99))


# ----------------------------------------------------------------- mouvement


def test_simple_move():
    g = make("." * 20, {"0r": 0})
    move(g, {"0r": 5})
    assert rider(g, "0r").position == 5


def test_cannot_end_on_full_square():
    g = make("." * 20, {"0r": 0, "1r": 6, "1s": 6})
    move(g, {"0r": 6})
    assert rider(g, "0r").position == 5


def test_can_pass_through_full_square():
    g = make("." * 20, {"0r": 0, "1r": 3, "1s": 3})
    move(g, {"0r": 7})
    assert rider(g, "0r").position == 7


def test_riders_move_front_to_back():
    # Le coureur de devant libère la case visée par celui de derrière.
    g = make("." * 20, {"0r": 0, "1r": 4, "1s": 4})
    move(g, {"1r": 3, "1s": 3, "0r": 4})
    assert rider(g, "0r").position == 4


def test_ascent_caps_movement_when_passing_through():
    g = make("...AA........", {"0r": 0})
    move(g, {"0r": 7})
    assert rider(g, "0r").position == 5


def test_ascent_caps_movement_when_starting_on_it():
    g = make("AA.........", {"0r": 0})
    move(g, {"0r": 7})
    assert rider(g, "0r").position == 5


def test_a_big_card_still_reaches_the_foot_of_a_far_climb():
    # montée à la 8e case : un 9 avance jusqu'à la case juste avant la montée (7), pas seulement de 5
    g = make("." * 8 + "AAAA" + "." * 10, {"0r": 0})
    move(g, {"0r": 9})
    assert rider(g, "0r").position == 7
    assert g._effective_value(0, 9) == 7 and g._effective_value(0, 7) == 7  # le 7 n'entre pas dans la montée
    assert g._effective_value(2, 9) == 5  # montée à la 6e case : on ne peut pas aller plus loin que 5
    assert g._effective_value(8, 9) == 5  # départ en montée : 5 au plus


def test_ascent_out_of_reach_does_not_cap():
    g = make("....A......", {"0r": 0})
    move(g, {"0r": 3})
    assert rider(g, "0r").position == 3


def test_descent_gives_minimum_five():
    g = make("D.........", {"0r": 0})
    move(g, {"0r": 2})
    assert rider(g, "0r").position == 5


def test_passing_a_descent_does_not_give_bonus():
    g = make(".D........", {"0r": 0})
    move(g, {"0r": 2})
    assert rider(g, "0r").position == 2


def test_descent_replaces_exhaustion_card_value():
    g = make("D.........", {"0r": 0})
    played = {r: Card(0) for r in g.riders}
    played[rider(g, "0r")] = exhaustion_card()
    g.movement_phase(played)
    assert rider(g, "0r").position == 5


# ----------------------------------------------------------------- aspiration


def test_slipstream_with_one_empty_square():
    g = make("." * 20, {"0r": 0, "1r": 2})
    g.apply_slipstream()
    assert rider(g, "0r").position == 1


def test_no_slipstream_with_two_empty_squares():
    g = make("." * 20, {"0r": 0, "1r": 3})
    g.apply_slipstream()
    assert rider(g, "0r").position == 0


def test_no_slipstream_when_already_adjacent():
    g = make("." * 20, {"0r": 0, "1r": 1})
    g.apply_slipstream()
    assert rider(g, "0r").position == 0


def test_slipstream_chains():
    # 0 / 2 / 4 : le plus en arrière aspire deux fois, celui du milieu une fois.
    g = make("." * 20, {"0r": 0, "1r": 2, "0s": 4})
    g.apply_slipstream()
    assert (rider(g, "0r").position, rider(g, "1r").position, rider(g, "0s").position) == (2, 3, 4)


def test_whole_pack_slipstreams_together():
    g = make("." * 20, {"0r": 0, "0s": 1, "1r": 3})
    g.apply_slipstream()
    assert (rider(g, "0r").position, rider(g, "0s").position) == (1, 2)


def test_rider_on_ascent_cannot_give_slipstream():
    g = make("...A......", {"0r": 1, "1r": 3})
    g.apply_slipstream()
    assert rider(g, "0r").position == 1


def test_rider_on_ascent_cannot_receive_slipstream():
    g = make(".A........", {"0r": 1, "1r": 3})
    g.apply_slipstream()
    assert rider(g, "0r").position == 1


def test_a_pack_astride_a_climb_splits_in_two():
    # montée en 5-6, descente en 7-9 : le pack 6-7 a sa tête en descente, sa queue en montée ; devant, 9
    g = make("....." + "AA" + "DDD" + "." * 10, {"0r": 6, "0s": 7, "1r": 9})
    g.apply_slipstream()
    assert rider(g, "0s").position == 8  # sorti de la montée : il aspire et rejoint le coureur de devant
    assert rider(g, "0r").position == 6  # encore dans la montée : il reste, le pack est coupé en deux


def test_a_pack_with_its_head_in_the_climb_does_not_move():
    g = make("....." + "AA" + "DDD" + "." * 10, {"0r": 5, "0s": 6, "1r": 8})
    g.apply_slipstream()
    assert (rider(g, "0r").position, rider(g, "0s").position) == (5, 6)


# --------------------------------------------------------------------- fatigue


def test_exhaustion_for_rider_with_empty_square_ahead():
    g = make("." * 20, {"0r": 5, "1r": 6})
    g.apply_exhaustion()
    assert rider(g, "1r").recycle == [exhaustion_card()]
    assert rider(g, "0r").recycle == []  # quelqu'un devant lui, même si le couloir est libre


def test_exhaustion_when_gap_of_two():
    g = make("." * 20, {"0r": 0, "1r": 3})
    g.apply_exhaustion()
    assert rider(g, "0r").recycle == [exhaustion_card()]


# ----------------------------------------------------------------- arrivée


def test_winner_is_furthest_past_the_line():
    g = make("." * 5, {"0r": 4, "1r": 3})
    move(g, {"0r": 3, "1r": 5})
    g.end_phase()
    assert g.finished
    assert key(g.winner) == "1r"


def test_not_finished_before_the_line():
    g = make("." * 10, {"0r": 0})
    move(g, {"0r": 5})
    g.end_phase()
    assert not g.finished and g.winner is None


# ---------------------------------------------------------- parties simulées


@pytest.mark.parametrize("teams", [2, 3, 4])
@pytest.mark.parametrize("seed", range(10))
def test_random_games_finish_and_keep_invariants(teams, seed):
    g = Game(num_teams=teams, seed=seed)
    for _ in range(300):
        if g.finished:
            break
        before = {r: r.position for r in g.riders}
        g.play_turn()
        spots = [(r.position, r.lane) for r in g.riders]
        assert len(set(spots)) == len(spots), "deux coureurs sur le même couloir"
        assert all(len(g.riders_at(r.position)) <= 2 for r in g.riders)
        assert all(r.position >= before[r] for r in g.riders), "un coureur a reculé"
    assert g.finished and g.winner is not None


def test_riders_are_placed_at_random_on_the_start_grid():
    track = Track("." * 30, start=4)

    def grid(seed):
        game = Game(track, num_teams=4, seed=seed)
        return {r.name: (r.position, r.lane) for r in game.riders}

    grids = [grid(seed) for seed in range(12)]
    assert grids[0] == grid(0)  # même graine, même grille
    assert len({tuple(sorted(g.items())) for g in grids}) > 6  # sinon, des grilles différentes
    for g in grids:  # toujours compacte : les 8 places les plus proches de la ligne, une seule fois chacune
        assert sorted(g.values()) == [(s, lane) for s in range(4) for lane in range(2)]


# ------------------------------------------------- roue libre en descente (variante maison)


def test_no_fatigue_when_coasting_downhill_with_a_small_card():
    # descente en 0-9 : avec un 3 (le minimum de 5 l'emmène en 5), seul devant, il ne prend pas de fatigue
    g = make("D" * 10 + "." * 10, {"0r": 0})
    move(g, {"0r": 3})
    assert rider(g, "0r").position == 5 and rider(g, "0r") not in g.exhaustion_riders()


def test_a_big_card_downhill_still_tires():
    g = make("D" * 10 + "." * 10, {"0r": 0})
    move(g, {"0r": 6})
    assert rider(g, "0r") in g.exhaustion_riders()


def test_a_small_card_ending_on_the_flat_still_tires():
    g = make("D" + "." * 19, {"0r": 0})
    move(g, {"0r": 2})  # le minimum de 5 vaut au départ de la descente ; il finit sur le plat
    assert g.track.kind(rider(g, "0r").position) == "." and rider(g, "0r") in g.exhaustion_riders()


def test_coasting_needs_a_descent_start():
    # plat en 0, descente en 1-10 : avec un 3, il finit en descente (case 3) mais n'était pas dans la descente
    g = make("." + "D" * 10 + "." * 10, {"0r": 0})
    move(g, {"0r": 3})
    assert g.track.kind(rider(g, "0r").position) == "D" and rider(g, "0r") in g.exhaustion_riders()


def test_an_exhaustion_card_downhill_coasts_too():
    g = make("D" * 10 + "." * 10, {"0r": 0})
    played = {r: Card(0) for r in g.riders}
    played[rider(g, "0r")] = exhaustion_card()  # vaut 2 : une petite carte
    g.movement_phase(played)
    assert rider(g, "0r").position == 5 and rider(g, "0r") not in g.exhaustion_riders()


def test_a_very_long_course_gives_two_more_series_of_cards():
    from flamme_rouge.catalog import EXTRA_SERIES

    track = Track("." * 120, start=4, extra_series=2)
    g = Game(track, num_teams=2, seed=1)
    for r in g.riders:  # 3 + 2 = 5 cartes de chaque valeur : 25 cartes
        values = sorted(c.value for c in r.draw_pile)
        assert len(values) == 25 and all(values.count(v) == 5 for v in set(values))
    # Grand Tour : les paquets passent d'une étape à l'autre, pas de séries en plus
    assert all(len(r.draw_pile) == 15 for r in Game(track, num_teams=2, seed=1, tour=True).riders)
    assert EXTRA_SERIES["Ile d'Aix"] == 2
    assert all(len(r.draw_pile) == 15 for r in Game(Track("." * 70, start=4), num_teams=2, seed=1).riders)
