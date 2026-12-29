/* « On regarde quoi ? » — Couche d'accès TMDB.
   RÈGLE PRODUIT (Larissa) : include_adult=false sur CHAQUE appel qui accepte
   ce paramètre. Aucun contenu pornographique ou érotique adulte ne peut donc
   entrer dans le catalogue, la recherche ni les recommandations. */

const TMDB = {
  lang: "fr-FR",          // mis à jour par l'application ("fr-FR" / "en-US")
  get key() { return (CONFIG.TMDB_API_KEY || "").trim(); },
  get ready() { return this.key.length > 0; },

  async call(path, params = {}) {
    if (!this.ready) throw new Error("NO_KEY");
    const url = new URL(CONFIG.TMDB_BASE + path);
    url.searchParams.set("api_key", this.key);
    url.searchParams.set("language", this.lang);
    // Exclusion adulte systématique, par construction :
    url.searchParams.set("include_adult", "false");
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    }
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error("TMDB_" + res.status);
    return res.json();
  },

  img(path, size = "w500") {
    return path ? CONFIG.TMDB_IMG + size + path : "";
  },

  /* ---- Catalogue ---- */
  trending() { return this.call("/trending/all/week"); },
  discoverMovie(p) { return this.call("/discover/movie", p); },
  discoverTV(p) { return this.call("/discover/tv", p); },
  topRatedMovie(p = {}) { return this.call("/movie/top_rated", p); },
  nowPlaying(p = {}) { return this.call("/movie/now_playing", p); },
  onTheAir(p = {}) { return this.call("/tv/on_the_air", p); },
  searchMulti(q, page = 1) { return this.call("/search/multi", { query: q, page }); },

  /* ---- Fiche titre ---- */
  details(type, id) {
    return this.call("/" + type + "/" + id, { append_to_response: "videos,watch/providers,recommendations,similar" });
  },
  similar(type, id) { return this.call("/" + type + "/" + id + "/similar"); },
  recommendations(type, id) { return this.call("/" + type + "/" + id + "/recommendations"); },

  /* ---- Fournisseurs (plateformes) : résolution par NOM, jamais par id deviné ---- */
  async providerList(region, type = "movie") {
    const d = await this.call("/watch/providers/" + type, { watch_region: region });
    return d.results || [];
  },
  async resolveProviders(region, wantedNames) {
    // wantedNames : tableau de motifs (minuscules) à chercher dans les noms TMDB.
    const [movies, tvs] = await Promise.all([
      this.providerList(region, "movie").catch(() => []),
      this.providerList(region, "tv").catch(() => [])
    ]);
    const all = new Map();
    [...movies, ...tvs].forEach(p => all.set(p.provider_id, p));
    const found = [];
    for (const motif of wantedNames) {
      for (const p of all.values()) {
        if (p.provider_name.toLowerCase().includes(motif)) { found.push(p); break; }
      }
    }
    return found; // [{provider_id, provider_name, logo_path}]
  },

  /* ---- Mots-clés (cinéma chrétien, etc.) : résolution dynamique ---- */
  async keywordIds(query) {
    const d = await this.call("/search/keyword", { query });
    return (d.results || []).slice(0, 4).map(k => k.id);
  }
};

/* Genres TMDB (identifiants stables de l'API). Le genre « érotique » n'existe
   pas dans cette liste et n'est jamais proposé. */
const GENRES_MOVIE = [
  [28, "Action"], [12, "Aventure"], [16, "Animation"], [35, "Comédie"],
  [80, "Policier"], [99, "Documentaire"], [18, "Drame"], [10751, "Famille"],
  [14, "Fantastique"], [36, "Histoire"], [27, "Horreur"], [10402, "Musique"],
  [9648, "Mystère"], [10749, "Romance"], [878, "Science-fiction"],
  [53, "Thriller"], [10752, "Guerre"], [37, "Western"]
];
const GENRES_TV = [
  [10759, "Action et aventure"], [16, "Animation"], [35, "Comédie"],
  [80, "Policier"], [99, "Documentaire"], [18, "Drame"], [10751, "Famille"],
  [10762, "Jeunesse"], [9648, "Mystère"], [10764, "Télé-réalité"],
  [10765, "Science-fiction et fantastique"], [10766, "Feuilleton"],
  [10768, "Guerre et politique"], [37, "Western"]
];
