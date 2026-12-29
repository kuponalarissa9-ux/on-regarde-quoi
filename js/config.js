/* ============================================================================
 « On regarde quoi ? » — CONFIGURATION
 ----------------------------------------------------------------------------
 ★★★  CLÉ TMDB : C'EST ICI, ET UNIQUEMENT ICI  ★★★
 Le moment venu, coller la clé API TMDB (v3) de Larissa entre les guillemets
 de la ligne TMDB_API_KEY ci-dessous, puis pousser le dossier sur GitHub.
 Aucun autre fichier n'a besoin d'être touché. Tout le reste de
 l'application lit la clé depuis cette seule constante.
 Tant que la clé est vide, l'application s'ouvre normalement : la partie
 « Vraie vie » (coin des collectionneurs, ma collection) fonctionne, et le
 catalogue affiche un message clair indiquant que la clé manque.
 ========================================================================== */
const CONFIG = {
  /* ▼▼▼ COLLER LA CLÉ TMDB ICI ▼▼▼ */
  TMDB_API_KEY: "cf687c932778f6eec71e6e96a2a445e6",
  /* ▲▲▲ COLLER LA CLÉ TMDB ICI ▲▲▲ */
  TMDB_BASE: "https://api.themoviedb.org/3",
  TMDB_IMG: "https://image.tmdb.org/t/p/",
  // Pays proposé par défaut (le sélecteur de pays reste modifiable partout).
  DEFAULT_COUNTRY: "FR",
  // Langue d'interface proposée par défaut ("fr" ou "en").
  DEFAULT_LANG: "fr"
};
