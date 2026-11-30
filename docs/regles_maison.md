# Règles maison

Ce que le jeu fait là où la règle de la boîte ne dit rien, ou fait autrement.

## Départ

- Les coureurs des joueurs sont placés **au hasard** sur la grille, aux places les plus proches de la ligne.
  Les équipes fantômes (extension Peloton) se placent toujours d'abord ; dans un Grand Tour, l'équipe qui a le
  moins de Points de Tour se place d'abord et le hasard ne choisit que l'ordre de ses deux coureurs.

## Aspiration

- Un coureur sur une case de montée ne donne ni ne reçoit d'aspiration (règle de la boîte). Pareil sur les pavés,
  le vent de travers et la case d'un coureur à terre (extensions).
- **Pack à cheval sur une montée** (la tête déjà sortie, la queue encore dedans) : seuls les coureurs sortis de la
  montée avancent d'une case ; ceux de la montée restent derrière, et le pack se coupe en deux. Si la tête du pack
  est encore dans la montée, personne n'avance.
- Si la case vide à combler est elle-même une montée, le pack n'aspire pas.

## Fatigue

- **Roue libre en descente** : un coureur qui part d'une case de descente, joue une carte de 2, 3 ou 4 (une carte
  Fatigue ou une carte Attaque qui vaut 2 compte aussi) et finit son mouvement sur une case de descente ne prend
  pas de carte Fatigue, même seul devant : il s'est laissé rouler. Le journal l'écrit (« en roue libre dans la
  descente »). Dans tous les autres cas, il prend la carte Fatigue comme d'habitude : parti du plat (même s'il
  finit en descente), avec une carte de 5 ou plus, ou s'il finit sur le plat.

## Paquets

- **Parcours très long** : sur un parcours bien plus long qu'un parcours officiel (68-69 cases de course), chaque
  coureur reçoit des séries de cartes en plus (une carte de chaque valeur de son paquet par série), pour une course
  simple ; au Grand Tour, les paquets passent d'une étape à l'autre, sans série en plus. L'Île d'Aix (96 cases) :
  2 séries, soit 25 cartes par coureur au lieu de 15. En simulation, on y joue alors autant de cartes Fatigue que sur
  un parcours officiel, et plus personne ne finit à court de cartes. Liste : `EXTRA_SERIES` dans
  `flamme_rouge/catalog.py`.

Code : `flamme_rouge/game.py` (`_place_riders`, `apply_slipstream`, `coasting`, `exhaustion_riders`).
