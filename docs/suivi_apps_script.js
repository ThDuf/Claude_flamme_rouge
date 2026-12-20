// Le script Google Apps Script du tableur de suivi (voir docs/en_ligne.md, « Suivi des connexions »).
// À coller dans le tableur : Extensions → Apps Script, puis Déployer (Application Web).
//
// Trois onglets, créés tout seuls :
//   - Journal (créé en premier onglet) : tous les événements, une ligne chacun, chat compris ;
//   - Parties : une ligne par course (une revanche ou une étape de Grand Tour = une nouvelle ligne), remplie au
//     départ (parcours, hôte, joueurs, équipes, extensions…) puis complétée à l'arrivée (date de fin, vainqueur) ;
//   - Chat : seulement les messages.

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
