# Jouer à distance

Le jeu en ligne est hébergé sur **Render** : un petit serveur Python (bibliothèque standard, rien à installer)
sert une page web et garde l'état des parties. Tout le monde joue depuis son navigateur, ordinateur ou
téléphone, à une adresse fixe, sans que ton PC soit allumé.

## Héberger sur Render (gratuit)

Le site tourne chez Render, à une adresse fixe (`https://flamme-rouge-xxxx.onrender.com`). Le fichier
`render.yaml` décrit le service ; le serveur prend le port donné par Render (variable `PORT`) et écoute alors
pour tout Internet.

1. Créer un compte sur render.com (gratuit, sans carte) en se connectant avec GitHub.
2. **New** → **Blueprint**, choisir le dépôt `Claude_flamme_rouge` et la branche à déployer, puis **Apply**.
   Render lit `render.yaml` et crée le service web `flamme-rouge` (offre Free).
3. Au bout d'une minute ou deux, l'adresse du site apparaît en haut de la page du service : c'est le lien à
   ouvrir sur le téléphone et à envoyer.
4. Chaque push sur la branche choisie redéploie le site (les parties en cours sont alors perdues).

Limites de l'offre gratuite : sans visite pendant ~15 minutes, le serveur s'endort ; la visite suivante le
réveille en ~30 secondes à 1 minute. Pendant une partie, les navigateurs interrogent le serveur deux fois par
seconde, donc il reste éveillé. S'il s'endort ou redémarre, les salons sont perdus (ils ne vivent qu'en
mémoire). Les parcours enregistrés avec l'éditeur sur ton PC ne sont pas proposés sur Render.

Pour essayer une modification sur ton PC avant de la pousser : `python -m online.server`, puis
`http://127.0.0.1:8770` (le serveur n'écoute alors que ce PC).

## Jouer sur ce PC

`python main.py` démarre le serveur sur ce PC seulement (un port libre) et ouvre la page dans le navigateur.
Les parcours enregistrés avec l'éditeur (dossier `parcours/`) y sont proposés.

**Plusieurs joueurs sur un seul écran** : dans le salon, « + Ici aussi » ajoute une équipe jouée depuis le même
appareil (« Lâcher » la rend). Les mains restent cachées : chaque équipe voit ses cartes (et son deck) seulement
après un écran « passe l'appareil ». On peut mélanger : deux équipes sur le PC, une troisième sur un téléphone
qui rejoint avec le code.

## Une partie

- **Créer une partie** : tu deviens l'hôte. Envoie le lien du salon (il contient le code à 4 lettres) ou le code.
- Chacun **prend une place** (une équipe). L'hôte choisit le parcours, le nombre d'équipes, les extensions et,
  pour chaque équipe : Joueur, IA, ou équipe fantôme Peloton / Muscle (extension Peloton).
  Une place « Joueur » restée libre au départ est jouée par l'IA.
- Pendant la course, chacun ne voit **que ses mains**. Au début du tour, tous les coureurs piochent en même
  temps : chaque joueur voit les mains de son rouleur et de son sprinteur ensemble, touche une carte dans
  chacune (on peut changer d'avis), puis **Valider mes cartes**. Tous les joueurs choisissent en même temps ;
  quand toutes les cartes sont posées, n'importe quel joueur lance le mouvement, l'aspiration et la fatigue.
  (Les enchères de la variante Échappée restent une équipe après l'autre.)
- **Deck** : l'onglet sur le bord droit de l'écran ouvre ou cache le deck de départ de tes coureurs (cartes et
  nombre d'exemplaires). Le navigateur se souvient s'il est ouvert.
- **📺 Écran partagé** (pendant la course) : ouvre une fenêtre avec le plateau seulement, sans main, sans deck et
  sans bouton de jeu, à mettre sur une télé, un vidéoprojecteur ou en partage d'écran. Son adresse
  (`…?code=CODE&watch=1`) s'ouvre sur n'importe quel appareil, sans prendre de place dans le salon.
- Vue 3D (par défaut, sur ordinateur et téléphone ; réglage de chaque navigateur ; tant qu'elle charge, une roue
  qui tourne, jamais la carte 2D) : le bouton « Vue 3D » la coupe ou la remet, une vraie scène 3D
  (Three.js) avec le relief (le sol suit l'altitude de la route la plus proche, avec des collines plus loin, et des
  montagnes quand la course a beaucoup de dénivelé ; arbres, roche et neige en altitude, spectateurs au bord de la
  route, nombreux au départ, à l'arrivée et dans les montées ; en plein jour, avec une arche à l'arrivée et une « flamme
  rouge » 10 cases avant (un décor, sans effet sur le jeu, sur tous les parcours) ; l'Île d'Aix a son décor : la mer et ses vagues, des plages avec
  parasols et barques, des rochers à huîtres, des carrelets, une forêt, un village aux volets de couleur et sa place, un petit port, un coucher de soleil sur la mer, deux phares (le faisceau tournant de l'un devient rouge derrière le panneau de verre de l'autre), un camping, un fort, des voiliers, un bac qui vient au port et repart, le fort Boyard au large, des invités de mariage
  et les mariés sous une arche fleurie à l'arrivée, qui font la fête quand un coureur passe la ligne), des coureurs qui pédalent (en danseuse en montée, en roue libre en descente), le rouleur
  et le sprinteur reconnaissables (bande claire et roues à rayons ; épaules claires, roues hautes et mains en bas du guidon), l'aspiration et les chutes visibles,
  au clic sur « Fatigue », ceux qui prennent une carte Fatigue en rouge avec un halo, et la météo animée. Clic gauche = déplacer, clic molette (ou droit) = tourner,
  molette = zoom ; les caméras peloton, tête de course et tous les coureurs suivent le groupe. La météo y
  est en 3D : nuage, pluie, éclaboussures et route mouillée ; filets de vent et manche à air
  tournée dans le sens du vent. Dans le salon, le même bouton montre en 3D le parcours choisi.
- Sur un ordinateur (fenêtre de 1000 px de large et plus, 500 px de haut au moins), le salon et la course tiennent dans la
  fenêtre, sans défiler : la main à gauche du plateau, le journal et le bouton d'action dessous ; sur un grand écran
  (1500 px et plus), ces deux-là passent à droite, et la caméra, les boutons et les cartes du tour vont sous la main. Un
  résumé de qui joue quelle couleur est au-dessus de la main sur un grand écran, à droite de la ligne du titre sinon ; le
  journal donne aussi le nom du joueur de chaque coureur. Si la fenêtre est basse, cette colonne se resserre (cartes moins
  hautes ; pioche, recyclage et fatigue passent dans l'onglet « Deck »).
  Three.js est servi par le site
  lui-même (`online/static/vendor/`) : la 3D marche aussi sans internet, en local.
- Caméra : une barre à quatre crans, peloton, tête de course, tous les coureurs (dans le cadre, avec les
  5 prochaines cases) ou tout le parcours ; chacun la sienne, ou cadrage libre : molette,
  glisser la carte. Le navigateur agrandit tout de suite ce qu'il a, puis le serveur envoie un dessin
  net de ce cadrage. Une course commence sur tout le parcours, puis la caméra passe sur tous les coureurs quand le
  joueur a validé ses premières cartes, sauf s'il a déjà choisi son cadrage (pas sur l'écran partagé). Les canvas ont
  autant de pixels qu'ils en occupent à l'écran : la carte reste nette.
- **Téléphone tenu droit** (700 px de large au plus) : l'écran de course tient dans la fenêtre, sans défiler. Le plateau
  est en haut et ne change pas de taille pendant la course, les cartes (les deux coureurs sur une ligne) et le bouton de l'étape suivante en bas, sans le profil ni les cartes du tour (le journal les donne) ; une
  barre ouvre le deck, les règles, le journal et les réglages de la vue, un panneau à la fois. Le serveur dessine alors
  une carte de 520 de large, à la hauteur de la place disponible (`phone` dans `/api/state`), donc moins réduite à
  l'écran. Sur un téléphone, le tuto a deux pages : les decks, puis les déplacements (celle-ci tient
  toujours dans l'écran). L'écran partagé ne change pas.
- Recharger la page ramène dans la partie (le navigateur garde ta place). À l'arrivée, l'hôte peut revenir au
  salon pour une revanche.

## À l'arrivée

Dans toutes les parties, un dossard un peu penché, « On remet ça ? », à droite du podium, mène à l'accueil du site dans
un nouvel onglet (dans un Grand Tour, seulement à la dernière étape). Il prend la place laissée libre par le podium,
en petit format sur un téléphone, et disparaît pendant la relecture.

## Parcours cachés

Certains parcours ne sont pas dans la liste : ils s'ouvrent avec un lien secret, `https://…/?secret=MOT`. Ce
lien crée une partie où le parcours est déjà choisi (groupe « Parcours secret ») ; les invités la rejoignent
avec son code, comme d'habitude, sans avoir besoin du lien. Les autres parties ne le voient pas et ne peuvent pas
le choisir. Après la création, l'adresse ne montre plus que le code de la partie.

Un parcours caché peut aussi avoir un second lien, celui du **menu simple** : le salon n'affiche que le nom du
parcours, sa vue 3D (d'emblée, sans toucher au réglage du navigateur) et le nombre d'équipes (2 à 6 ; à 5 ou 6,
l'extension Peloton se met toute seule), avec une petite case « météo » à côté ; ni choix du parcours, ni Grand Tour,
ni autres extensions, ni type des places (le serveur refuse aussi ces réglages). La course
reste en 3D : jamais la carte 2D (rien tant que la 3D charge), pas de bouton « Vue 3D ».

Un lien secret mène droit au salon : la partie se crée dès l'ouverture de la page, au dernier nom utilisé sur ce
navigateur (sinon « Hôte »), sans passer par l'accueil. Une page de chargement couvre tout jusqu'à ce que le salon
soit complet, vue 3D comprise (au plus 20 s une fois la partie créée).

Le fichier du parcours est dans `online/parcours_caches/` ; `HIDDEN_SECRETS` (`online/rooms.py`) associe
l'empreinte SHA-256 du mot au nom du fichier et au menu (simple ou non). Le mot lui-même n'est jamais dans le dépôt. Pour changer de mot :
`python -c "import hashlib; print(hashlib.sha256('NOUVEAU-MOT'.encode()).hexdigest())"`, puis remplacer
l'empreinte. Le fichier du parcours, lui, reste lisible par qui consulte le dépôt.

## Suivi des connexions

Le serveur note qui joue (`online/suivi.py`) : chaque **création** de partie, chaque joueur qui **rejoint**,
chaque **course lancée**, chaque **course finie** et chaque message du **chat**, avec la date, le nom choisi, le code de la partie, le
parcours, les joueurs, le vainqueur, le type d'appareil (téléphone, tablette, ordinateur) et une empreinte
anonyme du visiteur. L'adresse IP n'est jamais gardée : seulement son empreinte salée, qui permet de compter les
visiteurs différents sans savoir qui ils sont.

Les événements vont à trois endroits :
- le journal du serveur (Render → le service → **Logs**), une ligne `[suivi] {...}` chacun ;
- la page **/stats** (`https://…onrender.com/stats?cle=MOT`) : les parties ouvertes et les 200 derniers
  événements depuis le dernier démarrage ; sans le bon mot, la page répond « Introuvable » ;
- un **tableur Google Sheets**, qui garde tout l'historique (sur l'offre gratuite de Render, la mémoire et le
  disque s'effacent à chaque redémarrage).

### Brancher le tableur (une fois)

1. Créer un tableur Google Sheets vide (par exemple « Suivi Flamme Rouge »).
2. Dans le tableur : **Extensions** → **Apps Script**. Remplacer le code par celui de `docs/suivi_apps_script.js`
   (le voici), puis enregistrer. Il range les événements dans trois onglets, créés tout seuls : **Journal**
   (tout, une ligne par événement), **Parties** (une ligne par course : départ, joueurs, extensions… puis
   arrivée et vainqueur) et **Chat** (les messages) :

   ```javascript
   const JOURNAL = ["date", "evenement", "nom", "partie", "course", "parcours", "hote", "joueurs", "equipes",
                    "extensions", "vainqueur", "lien_secret", "menu_simple", "message", "appareil", "visiteur"];
   const PARTIES = ["lancée le", "partie", "course", "parcours", "hôte", "joueurs", "équipes", "extensions",
                    "lien secret", "menu simple", "finie le", "vainqueur"];
   const CHAT = ["date", "partie", "parcours", "nom", "message", "appareil", "visiteur"];

   // un onglet par son nom, créé s'il manque (Journal en premier) ; les anciens onglets restent tels quels
   function onglet(tableur, nom, colonnes, premier) {
     let feuille = tableur.getSheetByName(nom);
     if (!feuille) feuille = premier ? tableur.insertSheet(nom, 0) : tableur.insertSheet(nom);
     if (feuille.getLastRow() === 0) {
       feuille.appendRow(colonnes);
       feuille.setFrozenRows(1);
     }
     return feuille;
   }

   function valeurs(ligne, colonnes) {
     return colonnes.map((c) => (c in ligne ? ligne[c] : ""));
   }

   function doPost(e) {
     const ligne = JSON.parse(e.postData.contents);
     const verrou = LockService.getScriptLock(); // deux événements en même temps : l'un après l'autre
     verrou.waitLock(20000);
     try {
       const tableur = SpreadsheetApp.getActiveSpreadsheet();
       onglet(tableur, "Journal", JOURNAL, true).appendRow(valeurs(ligne, JOURNAL));
       if (ligne.evenement === "chat") onglet(tableur, "Chat", CHAT).appendRow(valeurs(ligne, CHAT));
       if (ligne.evenement === "course lancée" || ligne.evenement === "course finie") partie(tableur, ligne);
     } finally {
       verrou.releaseLock();
     }
     return ContentService.createTextOutput("ok");
   }

   // l'onglet Parties : une ligne au départ, complétée à l'arrivée (même partie, même numéro de course)
   function partie(tableur, ligne) {
     const feuille = onglet(tableur, "Parties", PARTIES);
     const depart = valeurs(ligne, ["date", "partie", "course", "parcours", "hote", "joueurs", "equipes", "extensions",
                                    "lien_secret", "menu_simple"]);
     if (ligne.evenement === "course lancée") {
       feuille.appendRow(depart.concat(["", ""]));
       return;
     }
     const n = feuille.getLastRow();
     const cles = n > 1 ? feuille.getRange(2, 2, n - 1, 2).getValues() : []; // colonnes partie et course
     for (let i = cles.length - 1; i >= 0; i--) {
       if (String(cles[i][0]) === String(ligne.partie) && String(cles[i][1]) === String(ligne.course)) {
         feuille.getRange(i + 2, 11, 1, 2).setValues([valeurs(ligne, ["date", "vainqueur"])]);
         return;
       }
     }
     depart[0] = ""; // le départ n'a pas été noté (serveur redémarré entre-temps ?) : une ligne quand même
     feuille.appendRow(depart.concat(valeurs(ligne, ["date", "vainqueur"])));
   }

   // Vérifications :
   //   - ouvrir l'URL /exec dans le navigateur : cette version répond le texte ci-dessous (l'ancienne : une erreur
   //     « Script function not found: doGet ») ;
   //   - dans l'éditeur, choisir la fonction « essai » puis Exécuter : une ligne d'essai arrive dans les onglets.
   function doGet() {
     return ContentService.createTextOutput("Suivi Flamme Rouge : version avec les onglets Journal, Parties et Chat");
   }

   function essai() {
     doPost({ postData: { contents: JSON.stringify({ date: "essai", evenement: "chat", nom: "essai", partie: "TEST",
                                                     message: "ligne d'essai, à effacer" }) } });
   }
   ```

3. **Déployer** → **Nouveau déploiement** → type **Application Web** ; « Exécuter en tant que » : **Moi** ;
   « Qui a accès » : **Tout le monde**. Autoriser l'accès au tableur, puis copier l'**URL de l'application Web**
   (elle finit par `/exec`).
4. Sur Render : le service → **Environment** → ajouter trois variables, puis enregistrer (le site redémarre) :
   - `SUIVI_URL` : l'URL copiée à l'étape 3 ;
   - `SUIVI_SEL` : un mot quelconque, long, gardé secret (le sel de l'empreinte des visiteurs) ;
   - `STATS_CLE` : le mot de passe de la page /stats.

Ces trois valeurs ne vont jamais dans le dépôt. L'URL du script permet seulement d'ajouter des lignes au
tableur, pas de le lire ; si elle fuit, refaire un déploiement du script (nouvelle URL) et changer `SUIVI_URL`.
Sans `SUIVI_URL`, rien ne part au tableur ; sans `STATS_CLE`, la page /stats n'existe pas. L'envoi se fait en
arrière-plan : si Google ne répond pas, le jeu continue et l'événement reste dans le journal.

## Sécurité

- Le serveur tourne chez Render, pas sur ton PC : ton adresse IP n'est pas montrée et aucun port n'est ouvert
  sur ta box.
- Il ne sert que les pages du jeu et de l'éditeur (`online/static`) et l'API du jeu : aucun accès au reste du dépôt ;
  sur Render, l'éditeur n'écrit aucun fichier.
- Toute personne qui a le lien peut ouvrir la page ; pour entrer dans une partie, il faut son code.
- Le suivi (voir « Suivi des connexions ») ne garde jamais l'adresse IP, seulement une empreinte salée.

- Animations (bouton « Animations », réglage de chaque navigateur) : les coureurs roulent pendant le mouvement
  (l'un après l'autre, du premier au dernier) et l'aspiration ; pluie, vent et soleil animés sur la carte et le
  profil (extension Météo). Elles ne se rejouent pas quand on recharge la page.

- Variante Échappée (extension Peloton, parcours avec une tuile Échappée) : l'hôte la coche dans le salon. Avant
  le départ, chaque équipe à son tour choisit un coureur (ou passe) et mise deux cartes ; l'IA enchérit seule,
  les équipes fantômes ne participent pas.

## Grand Tour

Dans le salon, l'hôte choisit **Grand Tour** au lieu de **Course unique**, puis compose le Tour : « Ajouter ce
parcours au Tour » ajoute le parcours affiché, ▲ ▼ changent l'ordre, ✕ enlève une étape, « 6 officielles » met
les six cartes étape du jeu. Il faut au moins 3 étapes (21 au plus) ; un jour de repos peut suivre une étape.

Pendant une étape, un bandeau rappelle l'étape, les maillots et le haut du général. À l'arrivée, n'importe quel
joueur ouvre les **résultats de l'étape** (arrivée, jetons, général, maillots, Points de Tour, sprint, montagne),
puis lance l'étape suivante. Pendant une étape, l'onglet **Tour** (bord droit, ou barre du bas sur un téléphone) ouvre
les résultats en cours, en trois pages : l'étape (arrivées, jetons, étapes passées), les coureurs (temps avant l'étape,
sprint, montagne ; un titre de colonne change le classement) et les équipes (Points de Tour). En vert, ce qui est gagné
dans l'étape. Après la dernière étape : bonus des classements et classement final du Tour. L'hôte
peut abandonner le Tour depuis l'écran des résultats (retour au salon).

## Éditeur de parcours

Lien « ✎ Éditeur de parcours » sur l'accueil et dans le salon (adresse `/editeur`). On construit directement sur la
carte ; tout tient dans la fenêtre, sur ordinateur comme sur téléphone.

- **La boîte**, en bas : les 21 tuiles avec leurs deux faces, plate au-dessus et montagne au-dessous (et « ＋ Peloton »).
  Toucher une face pose la tuile au ⊕ ; à la souris, la survoler montre d'abord le résultat. Une tuile déjà posée a un
  cadre doré : toucher son autre face la retourne sur place. « Tuiles illimitées » (menu ⋯) lève la limite de la boîte.
- **La carte** : toucher une tuile la choisit (la suivante se pose juste après) ; la glisser la déplace, la glisser sur
  la boîte la range. Une barre permet aussi de la déplacer, retourner, remplacer ou enlever. Glisser l'herbe et zoomer
  bougent la carte ; les tuiles qui se chevauchent sont en rouge. **3D** montre le parcours comme dans le jeu.
- **Le profil** suit chaque essai ; il donne les cols, et toucher le profil choisit la tuile.
- **Au hasard** : une étape de plaine, vallonnée ou de montagne avec toute la boîte, ou la suite du parcours commencé.
- **Jouer** ouvre une partie sur ce parcours, **aussi sur le site en ligne** : seul ce salon le connaît, rien n'est écrit
  sur le serveur.
- **Garder et partager** (menu ⋯) : un lien qui contient tout le parcours, un fichier `.json` à télécharger ou importer.
  Le navigateur garde aussi un brouillon du parcours en cours. « Enregistrer dans Mes parcours » n'existe que sur ton
  PC (`python main.py`) : le fichier va dans `parcours/` (recharger la page d'un salon déjà ouvert).
- **Clavier** : ← → choisir, Maj+← → déplacer, R retourner, Suppr, Ctrl+Z, Ctrl+Y, 0 tout voir, Échap.

## Technique

- `online/rooms.py` : salons, places, déroulement (sans réseau, testé dans `tests/test_online.py`).
- `online/server.py` : serveur HTTP ; le navigateur demande l'état environ deux fois par seconde
  (`/api/state?since=<version>` ne renvoie rien si rien n'a changé).
- Chat de la course : `POST /api/chat` ajoute un message au salon (100 gardés, 200 caractères au plus) ; il part avec
  `/api/state?chat=<dernier reçu>`, sans changer `version`, donc sans redessiner la course. Sous le journal sur un grand
  écran, derrière l'onglet « Chat » (avec le nombre de non lus) sur un portable ou un téléphone ; caché si on est seul.
- `online/static/` : les pages du jeu et de l'éditeur ; `draw.js` dessine les formes de `boardview.py` sur des
  `<canvas>`.
- Éditeur : `editor.js` tient le parcours et `trace.js` le dessine sans attendre le serveur (même géométrie que
  `geometry.py` : changer les deux ensemble) ; `online/editor_api.py` applique les règles, `flamme_rouge/generator.py`
  compose les parcours au hasard.
- Animations : le serveur envoie la route sans les coureurs, la géométrie de la route en pixels (bords droit et
  gauche de chaque case : `road_geometry`) et celle du profil (`profile_geometry`), les zones météo et le dernier
  déplacement. `app.js` fait glisser les coureurs et anime la météo sur un calque
  transparent, à ~30 images par seconde.
- Les réponses sont compressées (gzip) ; les fichiers du site sont revérifiés à chaque visite (`ETag`) : le navigateur ne
  retélécharge que ce qui a changé.
- 30 salons au plus. Quand le serveur est plein, le salon que plus aucune page n'interroge depuis 10 minutes laisse sa
  place (`rooms._forget_gone`).
- Le serveur refuse de démarrer si le port est déjà pris (sous Windows, deux serveurs pourraient sinon écouter le
  même port sans erreur).
