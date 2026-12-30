/* « On regarde quoi ? » — Application.
   Principes : décider en moins d'une minute, disponibilité claire dès la
   carte, très peu de touchers entre l'ouverture et le lancement.
   Aucun goût n'est présélectionné. Aucun contenu adulte (voir tmdb.js). */

"use strict";

/* ================= État (local, sur l'appareil) ================= */
const LS_KEY = "orq_state_v1";
const defaultState = () => ({
  lang: CONFIG.DEFAULT_LANG,
  country: CONFIG.DEFAULT_COUNTRY,
  family: false,
  tastes: { genres: [], countries: [] },       // rien de coché par défaut
  platforms: [],                               // mes abonnements (noms canoniques)
  myList: [],                                  // [{key,type,id,title,poster,year}]
  seen: {},                                    // key -> {rating, review}
  collection: [],                              // [{name,type,value}]
  lifeCountry: "France",
  lifeRubric: "salles_extraordinaires"
});
let S;
try { S = Object.assign(defaultState(), JSON.parse(localStorage.getItem(LS_KEY) || "{}")); }
catch (e) { S = defaultState(); }
const save = () => localStorage.setItem(LS_KEY, JSON.stringify(S));
const t = (k) => (I18N[S.lang] && I18N[S.lang][k]) || I18N.fr[k] || k;
const rubricLabel = (k) => (I18N[S.lang].rubrics || I18N.fr.rubrics)[k] || k;

/* ================= Petits outils ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const keyOf = (type, id) => type + ":" + id;
const yearOf = (it) => (it.release_date || it.first_air_date || "").slice(0, 4);
const titleOf = (it) => it.title || it.name || "";
const shuffle = (a) => a.map(x => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);

/* ================= Pays du catalogue ================= */
const COUNTRIES = [
  ["FR", "France"], ["CD", "RDC"], ["BE", "Belgique"], ["CH", "Suisse"], ["CA", "Canada"],
  ["US", "États-Unis"], ["GB", "Royaume-Uni"], ["DE", "Allemagne"], ["ES", "Espagne"],
  ["IT", "Italie"], ["IN", "Inde"], ["JP", "Japon"], ["KR", "Corée du Sud"],
  ["NG", "Nigeria"], ["ZA", "Afrique du Sud"], ["MA", "Maroc"], ["SN", "Sénégal"],
  ["EG", "Égypte"], ["MX", "Mexique"], ["BR", "Brésil"], ["AR", "Argentine"],
  ["TR", "Turquie"], ["AU", "Australie"]
];

/* ================= Plateformes : liens directs =================
   Lien direct vers la page du titre quand la plateforme le permet,
   sinon recherche du titre DANS la plateforme. */
const PLATFORMS = [
  { name: "Netflix", motif: "netflix", url: (q) => "https://www.netflix.com/search?q=" + q },
  { name: "Prime Video", motif: "prime video", url: (q) => "https://www.primevideo.com/search/ref=atv_nb_sr?phrase=" + q },
  { name: "Disney+", motif: "disney", url: (q) => "https://www.disneyplus.com/search?q=" + q },
  { name: "Apple TV+", motif: "apple tv", url: (q) => "https://tv.apple.com/search?term=" + q },
  { name: "Canal+", motif: "canal", url: (q) => "https://www.canalplus.com/recherche?q=" + q },
  { name: "Arte", motif: "arte", url: (q) => "https://www.arte.tv/fr/search/?q=" + q },
  { name: "YouTube", motif: "youtube", url: (q) => "https://www.youtube.com/results?search_query=" + q }
];
const platformFor = (providerName) => {
  const n = (providerName || "").toLowerCase();
  return PLATFORMS.find(p => n.includes(p.motif)) || null;
};
const watchUrl = (providerName, title, fallback) => {
  const p = platformFor(providerName);
  return p ? p.url(encodeURIComponent(title)) : (fallback || "#");
};

/* ================= Disponibilité sur les cartes (file douce + cache) ================= */
const provCache = new Map();
try { Object.entries(JSON.parse(localStorage.getItem("orq_prov_v1") || "{}")).forEach(([k, v]) => provCache.set(k, v)); } catch (e) {}
const provQueue = [];
let provRunning = 0;
function persistProvCache() {
  const obj = {}; let n = 0;
  for (const [k, v] of provCache) { if (n++ > 400) break; obj[k] = v; }
  try { localStorage.setItem("orq_prov_v1", JSON.stringify(obj)); } catch (e) {}
}
function availability(type, id) {
  const ck = keyOf(type, id) + "@" + S.country;
  if (provCache.has(ck)) return Promise.resolve(provCache.get(ck));
  return new Promise((resolve) => {
    provQueue.push({ type, id, ck, resolve });
    pumpProv();
  });
}
async function pumpProv() {
  if (provRunning >= 3 || !provQueue.length) return;
  const job = provQueue.shift(); provRunning++;
  try {
    const d = await TMDB.call("/" + job.type + "/" + job.id + "/watch/providers");
    const r = (d.results || {})[S.country] || {};
    const kind = (r.flatrate && r.flatrate.length) ? "sub" : (r.free && r.free.length) ? "free" : (r.rent && r.rent.length) ? "rent" : (r.buy && r.buy.length) ? "rent" : "none";
    provCache.set(job.ck, kind); persistProvCache(); job.resolve(kind);
  } catch (e) { job.resolve(null); }
  provRunning--; pumpProv();
}
function badgeHTML(kind) {
  if (!kind || kind === "none") return kind === "none" ? `<span class="badge none">—</span>` : "";
  const label = { sub: t("included"), free: t("free"), rent: t("rent") }[kind];
  return `<span class="badge ${kind}">${esc(label)}</span>`;
}
async function fillBadge(el, type, id) {
  const kind = await availability(type, id);
  if (kind) el.innerHTML = badgeHTML(kind);
}

/* ================= Cartes titres ================= */
function cardHTML(it, type) {
  const title = titleOf(it);
  const poster = it.poster_path
    ? `<img class="poster" loading="lazy" src="${TMDB.img(it.poster_path, "w342")}" alt="${esc(title)}">`
    : `<div class="poster-fallback">${esc(title)}</div>`;
  const origin = (it.origin_country && it.origin_country[0]) || "";
  return `<button class="card" type="button" data-detail="${type}:${it.id}">
    ${poster}
    <div class="c-title">${esc(title)}</div>
    <div class="c-meta">${esc(yearOf(it))}${origin ? " · " + esc(origin) : ""}${it.vote_average ? " · ★ " + it.vote_average.toFixed(1) : ""}</div>
    <span class="badge-slot" data-badge="${type}:${it.id}"></span>
  </button>`;
}
function bindCards(root) {
  $$("[data-detail]", root).forEach(b => b.addEventListener("click", () => {
    const [type, id] = b.dataset.detail.split(":");
    openDetail(type, Number(id));
  }));
  $$("[data-badge]", root).forEach(slot => {
    const [type, id] = slot.dataset.badge.split(":");
    fillBadge(slot, type, Number(id));
  });
}
function rowHTML(id, title, why, items, type) {
  if (!items || !items.length) return "";
  return `<div class="row" id="row-${id}" data-cat="${esc(id)}">
    <div class="row-head" role="button" tabindex="0" title="${esc(title)}"><h3>${esc(title)}</h3>${why ? `<span class="why">${esc(why)}</span>` : ""}<span class="row-go" aria-hidden="true">›</span></div>
    <div class="row-scroll">${items.map(it => cardHTML(it, it.media_type || type)).join("")}</div>
  </div>`;
}
/* Correction 7 : un clic sur le titre d'une catégorie ouvre la liste
   complète des titres de cette catégorie pour le pays actif. */
function bindRowHeads(root) {
  $$(".row[data-cat] .row-head", root).forEach(h => {
    const open = () => openCategory(h.parentElement.dataset.cat);
    h.addEventListener("click", open);
    h.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  });
}

/* ================= Filtres communs ================= */
function familyParams(type) {
  if (!S.family) return {};
  return type === "movie"
    ? { certification_country: "FR", "certification.lte": "12" }
    : { without_genres: "27" }; // pas d'horreur en mode famille (TV)
}
const QUALITY = { "vote_count.gte": 30, sort_by: "popularity.desc" };

/* ================= Accueil =================
   Structure de la première page (correction 6) : 1) Tendances,
   2) Propositions pour la personne, 3) Plateformes connues dans l'ordre
   Netflix, Prime Video, Disney+, YouTube ; les autres rangées suivent,
   sans jamais s'intercaler. */
const KNOWN_PLATFORMS = ["Netflix", "Prime Video", "Disney+", "YouTube"];
const HOME_BUILDERS = {};   // id de rangée -> { title, builder, type } (pour la vue catégorie)
async function loadHome() {
  const wrap = $("#homeRows");
  $("#keyMissing").hidden = TMDB.ready;
  if (!TMDB.ready) { wrap.innerHTML = ""; return; }
  wrap.innerHTML = `<p class="status">${esc(t("loading"))}</p>`;
  const rows = [];
  const push = (id, title, why, builder, type) => {
    HOME_BUILDERS[id] = { title, builder, type };
    rows.push(builder().then(items => ({ id, title, why, items, type })).catch(() => null));
  };

  push("trending", t("row_trending"), t("trending_why"), buildTrending, "movie");
  push("foryou", t("row_foryou"), "", buildForYou, "movie");
  for (const name of KNOWN_PLATFORMS) {
    push("plat-" + name, t("row_on") + " " + name, "", () => buildPlatformRow(name), "movie");
  }
  push("new", t("row_new"), "", buildNew, "movie");
  push("mine", t("row_mine"), "", buildMine, "movie");
  push("novelas", t("row_novelas"), "", buildNovelas, "tv");
  push("india", t("row_india"), "", buildIndia, "movie");
  push("africa", t("row_africa"), "", buildAfrica, "movie");
  push("reality", t("row_reality"), "", () => TMDB.discoverTV({ with_genres: 10764, ...QUALITY, ...familyParams("tv") }).then(d => d.results || []), "tv");
  push("docs", t("row_docs"), "", () => TMDB.discoverMovie({ with_genres: 99, ...QUALITY, ...familyParams("movie") }).then(d => d.results || []), "movie");
  push("classics", t("row_classics"), "", () => TMDB.discoverMovie({ "vote_average.gte": 7.5, "vote_count.gte": 800, sort_by: "vote_average.desc", ...familyParams("movie") }).then(d => d.results || []), "movie");

  const done = await Promise.all(rows);
  wrap.innerHTML = done.filter(Boolean).map(r => rowHTML(r.id, r.title, r.why, r.items, r.type)).join("") || `<p class="status">${esc(t("error_load"))}</p>`;
  bindCards(wrap);
  bindRowHeads(wrap);
  const fyHead = $("#row-foryou .row-head");
  if (fyHead) {
    const s = document.createElement("span");
    s.className = "why";
    const hasTastes = S.tastes.genres.length || S.tastes.countries.length || Object.values(S.seen).some(v => (v.rating || 0) >= 4);
    s.textContent = hasTastes ? t("because_tastes") : t("because_world");
    fyHead.appendChild(s);
  }
}

/* ================= Tendances : un titre fort par continent =================
   Dans le pays actif : on part des tendances mondiales de la semaine, on ne
   garde que les titres DISPONIBLES dans le pays sélectionné, puis on compose
   la rangée pour que chaque continent (Afrique, Europe, Asie, Amériques,
   Océanie) soit représenté par son titre tendance le plus fort, avant de
   compléter par les autres tendances du pays. Si un continent n'a aucun
   titre tendance disponible dans le pays, on complète avec le meilleur
   titre disponible de ce continent pour ce pays (découverte par pays
   d'origine, disponibilité vérifiée par TMDB pour la région). */
const CONTINENT_COUNTRIES = {
  africa: ["DZ", "AO", "BJ", "BW", "BF", "BI", "CM", "CV", "CF", "TD", "KM", "CG", "CD", "CI", "DJ", "EG", "GQ", "ER", "SZ", "ET", "GA", "GM", "GH", "GN", "GW", "KE", "LS", "LR", "LY", "MG", "MW", "ML", "MR", "MU", "MA", "MZ", "NA", "NE", "NG", "RW", "ST", "SN", "SC", "SL", "SO", "SS", "SD", "TZ", "TG", "TN", "UG", "ZM", "ZW", "ZA", "RE", "EH"],
  europe: ["FR", "GB", "DE", "ES", "IT", "PT", "NL", "BE", "CH", "AT", "IE", "DK", "SE", "NO", "FI", "IS", "PL", "CZ", "SK", "HU", "RO", "BG", "HR", "RS", "BA", "ME", "MK", "AL", "GR", "UA", "BY", "LT", "LV", "EE", "SI", "MT", "LU", "MC", "AD", "RU", "CY"],
  asia: ["JP", "KR", "CN", "HK", "TW", "IN", "PK", "BD", "LK", "NP", "TH", "VN", "ID", "MY", "SG", "PH", "MM", "KH", "LA", "MN", "KZ", "UZ", "IR", "IQ", "SA", "AE", "QA", "KW", "OM", "YE", "JO", "LB", "IL", "PS", "TR", "AM", "AZ", "GE", "AF", "BT", "BN", "MV", "TL"],
  americas: ["US", "CA", "MX", "GT", "CU", "DO", "HT", "JM", "BR", "AR", "CL", "CO", "PE", "VE", "EC", "BO", "PY", "UY", "PA", "CR", "NI", "HN", "SV", "BZ", "BS", "TT", "GY", "SR"],
  oceania: ["AU", "NZ", "FJ", "PG", "SB", "VU", "NC", "PF", "WS", "TO", "KI", "FM", "MH", "PW", "GU", "MP", "AS"]
};
const CONTINENT_ORDER = ["africa", "europe", "asia", "americas", "oceania"];
const COUNTRY_CONTINENT = {};
for (const [cont, list] of Object.entries(CONTINENT_COUNTRIES)) list.forEach(code => { COUNTRY_CONTINENT[code] = cont; });
const continentOf = (code) => COUNTRY_CONTINENT[code] || null;

async function bestAvailableFromContinent(cont) {
  const base = {
    with_origin_country: CONTINENT_COUNTRIES[cont].join("|"),
    watch_region: S.country, "with_watch_monetization_types": "flatrate|free|rent|buy",
    "vote_count.gte": 50, sort_by: "popularity.desc"
  };
  const [m, tv] = await Promise.all([
    TMDB.discoverMovie({ ...base, ...familyParams("movie") }).catch(() => ({ results: [] })),
    TMDB.discoverTV({ ...base, ...familyParams("tv") }).catch(() => ({ results: [] }))
  ]);
  const all = [...(m.results || []).map(x => ({ ...x, media_type: "movie" })), ...(tv.results || []).map(x => ({ ...x, media_type: "tv" }))];
  all.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  return all[0] || null;
}
async function buildTrending() {
  const pages = await Promise.all([1, 2].map(p => TMDB.call("/trending/all/week", { page: p }).catch(() => ({ results: [] }))));
  const seen = new Set();
  let cand = [];
  pages.forEach(d => (d.results || []).forEach(x => {
    if ((x.media_type === "movie" || x.media_type === "tv") && !seen.has(x.id)) { seen.add(x.id); cand.push(x); }
  }));
  cand = cand.slice(0, 40);
  // Disponibilité réelle dans le pays actif (même machinerie que les badges).
  const checked = await Promise.all(cand.map(async x => ({ x, kind: await availability(x.media_type, x.id).catch(() => null) })));
  const avail = checked.filter(c => c.kind && c.kind !== "none").map(c => c.x);
  const contOf = (x) => continentOf((x.origin_country && x.origin_country[0]) || "");
  const byCont = new Map();
  for (const x of avail) { const c = contOf(x); if (c && !byCont.has(c)) byCont.set(c, x); }
  const picked = CONTINENT_ORDER.filter(c => byCont.has(c)).map(c => byCont.get(c));
  const rest = avail.filter(x => !picked.includes(x));
  const row = [...picked, ...rest].slice(0, 15);
  // Continents sans titre tendance disponible : compléter au mieux pour ce pays.
  for (const c of CONTINENT_ORDER) {
    if (!byCont.has(c)) {
      const fill = await bestAvailableFromContinent(c).catch(() => null);
      if (fill && !row.some(x => x.id === fill.id)) row.push(fill);
    }
  }
  return row;
}

/* ================= Vue catégorie (correction 7) ================= */
let currentCat = null;
async function openCategory(id) {
  const def = HOME_BUILDERS[id];
  if (!def) return;
  currentCat = id;
  showView("category");
  const status = $("#catStatus"), grid = $("#catResults");
  $("#catTitle").textContent = def.title;
  status.textContent = t("loading");
  grid.innerHTML = "";
  try {
    let items = await def.builder();
    if (id === "foryou") {
      // Les propositions cliquées suivent aussi le pays actif.
      const chk = await Promise.all(items.map(async x => ({ x, kind: await availability(x.media_type || def.type, x.id).catch(() => null) })));
      items = chk.filter(c => c.kind !== "none").map(c => c.x);
    }
    const countryName = (COUNTRIES.find(c => c[0] === S.country) || [])[1] || S.country;
    status.textContent = items.length ? `${def.title} — ${t("availability_in")} ${countryName}` : t("no_results");
    grid.innerHTML = items.map(it => cardHTML(it, it.media_type || def.type)).join("");
    bindCards(grid);
  } catch (e) { status.textContent = t("error_load"); }
}

async function buildForYou() {
  const parts = [];
  // 1) Recommandations TMDB à partir des titres vus et bien notés (fonction 5)
  const loved = Object.entries(S.seen).filter(([, v]) => (v.rating || 0) >= 4).slice(0, 3);
  for (const [k] of loved) {
    const [type, id] = k.split(":");
    const d = await TMDB.recommendations(type, Number(id)).catch(() => null);
    if (d && d.results) parts.push(...d.results.map(x => ({ ...x, media_type: type })));
  }
  // 2) Goûts déclarés : genres et pays choisis par l'utilisatrice
  if (S.tastes.genres.length) {
    const d = await TMDB.discoverMovie({ with_genres: S.tastes.genres.join("|"), ...QUALITY, ...familyParams("movie") }).catch(() => null);
    if (d) parts.push(...(d.results || []));
  }
  if (S.tastes.countries.length) {
    const d = await TMDB.discoverMovie({ with_origin_country: S.tastes.countries[0], ...QUALITY, ...familyParams("movie") }).catch(() => null);
    if (d) parts.push(...(d.results || []));
  }
  // 3) À défaut : le meilleur du cinéma mondial, tous continents (seuils de qualité)
  if (!parts.length) {
    const d = await TMDB.discoverMovie({ "vote_average.gte": 7.4, "vote_count.gte": 500, sort_by: "popularity.desc", ...familyParams("movie") }).catch(() => null);
    if (d) parts.push(...(d.results || []));
  }
  const seenKeys = new Set(S.myList.map(x => x.key));
  const uniq = new Map();
  parts.forEach(x => { const k = keyOf(x.media_type || "movie", x.id); if (!seenKeys.has(k)) uniq.set(k, x); });
  return [...uniq.values()].slice(0, 20);
}

async function buildNew() {
  const [m, tv] = await Promise.all([
    TMDB.nowPlaying().catch(() => ({ results: [] })),
    TMDB.onTheAir().catch(() => ({ results: [] }))
  ]);
  const all = [
    ...(m.results || []).map(x => ({ ...x, media_type: "movie", _d: x.release_date || "" })),
    ...(tv.results || []).map(x => ({ ...x, media_type: "tv", _d: x.first_air_date || "" }))
  ];
  return all.sort((a, b) => b._d.localeCompare(a._d)).slice(0, 20);
}

async function myProviderIds() {
  if (!S.platforms.length) return null;
  const found = await TMDB.resolveProviders(S.country, S.platforms.map(n => (PLATFORMS.find(p => p.name === n) || {}).motif || n.toLowerCase()));
  return found.map(p => p.provider_id);
}
async function buildMine() {
  const ids = await myProviderIds().catch(() => null);
  if (!ids || !ids.length) return [];
  const base = { with_watch_providers: ids.join("|"), watch_region: S.country, ...QUALITY };
  const [m, tv] = await Promise.all([
    TMDB.discoverMovie({ ...base, ...familyParams("movie") }).catch(() => ({ results: [] })),
    TMDB.discoverTV({ ...base, ...familyParams("tv") }).catch(() => ({ results: [] }))
  ]);
  return [...(m.results || []).map(x => ({ ...x, media_type: "movie" })), ...(tv.results || []).map(x => ({ ...x, media_type: "tv" }))].slice(0, 20);
}
async function buildPlatformRow(name) {
  if (name === "YouTube") return buildYouTube();
  const found = await TMDB.resolveProviders(S.country, [(PLATFORMS.find(p => p.name === name) || {}).motif || name.toLowerCase()]).catch(() => []);
  if (!found.length) return [];
  const base = { with_watch_providers: found[0].provider_id, watch_region: S.country, ...QUALITY };
  const [m, tv] = await Promise.all([
    TMDB.discoverMovie({ ...base, ...familyParams("movie") }).catch(() => ({ results: [] })),
    TMDB.discoverTV({ ...base, ...familyParams("tv") }).catch(() => ({ results: [] }))
  ]);
  return [...(m.results || []).map(x => ({ ...x, media_type: "movie" })), ...(tv.results || []).map(x => ({ ...x, media_type: "tv" }))]
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 20);
}
/* YouTube : contenus complets légaux. Si TMDB connaît un fournisseur
   YouTube pour le pays, on l'utilise ; sinon, repli sur de grands titres
   très bien notés, dont chaque fiche renvoie vers YouTube. */
async function buildYouTube() {
  const found = await TMDB.resolveProviders(S.country, ["youtube"]).catch(() => []);
  if (found.length) {
    // Plancher renforcé pour cette rangée : titres bien notés et connus.
    const base = { with_watch_providers: found.map(p => p.provider_id).join("|"), watch_region: S.country, ...QUALITY, "vote_average.gte": 6.8, "vote_count.gte": 300 };
    const [m, tv] = await Promise.all([
      TMDB.discoverMovie({ ...base, ...familyParams("movie") }).catch(() => ({ results: [] })),
      TMDB.discoverTV({ ...base, ...familyParams("tv") }).catch(() => ({ results: [] }))
    ]);
    // Les films complets d'abord (c'est l'esprit de la rangée), les séries complètent.
    const byPop = (a, b) => (b.popularity || 0) - (a.popularity || 0);
    const movies = (m.results || []).map(x => ({ ...x, media_type: "movie" })).sort(byPop);
    const series = (tv.results || []).map(x => ({ ...x, media_type: "tv" })).sort(byPop);
    const items = [...movies, ...series];
    if (items.length >= 4) return items.slice(0, 20);
  }
  const d = await TMDB.discoverMovie({ "vote_average.gte": 7.6, "vote_count.gte": 1000, sort_by: "popularity.desc", ...familyParams("movie") }).catch(() => ({ results: [] }));
  return (d.results || []).slice(0, 20);
}
async function buildNovelas() {
  const langs = ["es", "pt", "tr"];
  const all = [];
  for (const l of langs) {
    const d = await TMDB.discoverTV({ with_original_language: l, with_genres: 18, ...QUALITY, ...familyParams("tv") }).catch(() => ({ results: [] }));
    all.push(...(d.results || []).map(x => ({ ...x, media_type: "tv" })));
  }
  return all.slice(0, 24);
}
async function buildIndia() {
  const all = [];
  for (const l of ["hi", "te", "ta", "ml", "bn"]) {
    const d = await TMDB.discoverMovie({ with_original_language: l, with_origin_country: "IN", ...QUALITY, ...familyParams("movie") }).catch(() => ({ results: [] }));
    all.push(...(d.results || []));
  }
  return all.slice(0, 24);
}
async function buildAfrica() {
  const all = [];
  for (const c of ["NG", "SN", "EG", "ZA", "MA", "CD", "CM", "CI"]) {
    const d = await TMDB.discoverMovie({ with_origin_country: c, "vote_count.gte": 3, sort_by: "popularity.desc", ...familyParams("movie") }).catch(() => ({ results: [] }));
    all.push(...(d.results || []));
  }
  return all.slice(0, 24);
}

/* ================= Recherche =================
   Recherche TMDB en direct : titres français ET originaux, par mots,
   tolérante aux fautes (rapprochement local en second passage). */
async function doSearch(q) {
  const status = $("#searchStatus"), grid = $("#searchResults");
  if (!TMDB.ready) { status.textContent = t("key_missing_title"); return; }
  status.textContent = t("searching"); grid.innerHTML = "";
  try {
    let d = await TMDB.searchMulti(q);
    let items = (d.results || []).filter(x => x.media_type === "movie" || x.media_type === "tv");
    if (!items.length) {
      // Second passage : recherche sur le premier mot significatif (fautes, titres longs)
      const word = q.trim().split(/\s+/).sort((a, b) => b.length - a.length)[0];
      if (word && word !== q.trim()) {
        d = await TMDB.searchMulti(word);
        items = (d.results || []).filter(x => x.media_type === "movie" || x.media_type === "tv");
      }
    }
    status.textContent = items.length ? "" : t("no_results");
    grid.innerHTML = items.map(it => cardHTML(it, it.media_type)).join("");
    bindCards(grid);
  } catch (e) { status.textContent = t("error_load"); }
}

/* ================= Explorer ================= */
const CINEMAS = [
  { code: "FR", fr: "France", en: "France" }, { code: "US", fr: "États-Unis", en: "United States" },
  { code: "GB", fr: "Royaume-Uni", en: "United Kingdom" }, { code: "IN", fr: "Inde", en: "India" },
  { code: "KR", fr: "Corée du Sud", en: "South Korea" }, { code: "JP", fr: "Japon", en: "Japan" },
  { code: "NG", fr: "Nigeria · Nollywood", en: "Nigeria · Nollywood" }, { code: "SN", fr: "Sénégal", en: "Senegal" },
  { code: "EG", fr: "Égypte", en: "Egypt" }, { code: "ZA", fr: "Afrique du Sud", en: "South Africa" },
  { code: "MA", fr: "Maroc", en: "Morocco" }, { code: "CD", fr: "RDC", en: "DR Congo" },
  { code: "MX", fr: "Mexique · novelas", en: "Mexico · novelas" }, { code: "BR", fr: "Brésil", en: "Brazil" },
  { code: "AR", fr: "Argentine", en: "Argentina" }, { code: "CO", fr: "Colombie", en: "Colombia" },
  { code: "ES", fr: "Espagne", en: "Spain" }, { code: "TR", fr: "Turquie · dizis", en: "Turkey · dizis" },
  { code: "IR", fr: "Iran", en: "Iran" }, { code: "LB", fr: "Liban", en: "Lebanon" },
  { code: "CN", fr: "Chine", en: "China" }, { code: "TH", fr: "Thaïlande", en: "Thailand" },
  { code: "ID", fr: "Indonésie", en: "Indonesia" }, { code: "PH", fr: "Philippines", en: "Philippines" },
  { code: "IT", fr: "Italie", en: "Italy" }, { code: "DE", fr: "Allemagne", en: "Germany" },
  { code: "AU", fr: "Australie et Océanie", en: "Australia and Oceania" }, { code: "CA", fr: "Canada", en: "Canada" }
];
async function exploreCinema(code) {
  const status = $("#exploreStatus"), grid = $("#exploreResults");
  if (!TMDB.ready) { status.textContent = t("key_missing_title"); return; }
  status.textContent = t("loading"); grid.innerHTML = "";
  try {
    const [m, tv] = await Promise.all([
      TMDB.discoverMovie({ with_origin_country: code, "vote_count.gte": 10, sort_by: "popularity.desc", ...familyParams("movie") }),
      TMDB.discoverTV({ with_origin_country: code, "vote_count.gte": 10, sort_by: "popularity.desc", ...familyParams("tv") })
    ]);
    const items = [...(m.results || []).map(x => ({ ...x, media_type: "movie" })), ...(tv.results || []).map(x => ({ ...x, media_type: "tv" }))];
    status.textContent = items.length ? "" : t("no_results");
    grid.innerHTML = items.map(it => cardHTML(it, it.media_type)).join("");
    bindCards(grid);
  } catch (e) { status.textContent = t("error_load"); }
}
async function exploreGenre(kind, id) {
  const status = $("#exploreStatus"), grid = $("#exploreResults");
  if (!TMDB.ready) { status.textContent = t("key_missing_title"); return; }
  status.textContent = t("loading"); grid.innerHTML = "";
  try {
    let items = [];
    if (kind === "reality") items = (await TMDB.discoverTV({ with_genres: 10764, ...QUALITY, ...familyParams("tv") })).results || [];
    else {
      const [m, tv] = await Promise.all([
        TMDB.discoverMovie({ with_genres: id, ...QUALITY, ...familyParams("movie") }),
        TMDB.discoverTV({ with_genres: id, ...QUALITY, ...familyParams("tv") }).catch(() => ({ results: [] }))
      ]);
      items = [...(m.results || []).map(x => ({ ...x, media_type: "movie" })), ...(tv.results || []).map(x => ({ ...x, media_type: "tv" }))];
    }
    status.textContent = items.length ? "" : t("no_results");
    grid.innerHTML = items.map(it => cardHTML(it, it.media_type || "movie")).join("");
    bindCards(grid);
  } catch (e) { status.textContent = t("error_load"); }
}

/* ================= Fiche titre ================= */
let lastView = "home";
async function openDetail(type, id) {
  // Un clic sur une carte ouvre la fiche : refermer d'abord la fenêtre
  // « Surprends-moi » si elle est ouverte, sinon elle masque la fiche.
  const sm = $("#surpriseModal");
  if (sm) sm.hidden = true;
  showView("detail");
  const body = $("#detailBody");
  body.innerHTML = `<p class="status">${esc(t("loading"))}</p>`;
  if (!TMDB.ready) { body.innerHTML = `<p class="status">${esc(t("key_missing_title"))}</p>`; return; }
  try {
    const d = await TMDB.details(type, id);
    const title = titleOf(d);
    const k = keyOf(type, id);
    const inList = S.myList.some(x => x.key === k);
    const seenRec = S.seen[k] || {};
    const runtime = type === "movie"
      ? (d.runtime ? d.runtime + " " + t("min") : "")
      : (d.number_of_seasons ? d.number_of_seasons + " " + (d.number_of_seasons > 1 ? t("seasons") : t("season")) + (d.number_of_episodes ? " · " + d.number_of_episodes + " " + t("episodes") : "") : "");
    const genres = (d.genres || []).map(g => g.name).join(", ");
    const origin = (d.origin_country || (d.production_countries || []).map(c => c.iso_3166_1)).join(", ");
    const trailer = ((d.videos || {}).results || []).find(v => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
    const wp = ((d["watch/providers"] || {}).results || {})[S.country] || {};
    const provGroup = (label, list) => !list || !list.length ? "" :
      `<div class="provider-group"><div class="pg-label">${esc(label)}</div><div class="provider-row">${list.map(p =>
        `<a class="provider-btn" target="_blank" rel="noopener" href="${esc(watchUrl(p.provider_name, title, wp.link))}"><img src="${TMDB.img(p.logo_path, "w92")}" alt="">${esc(p.provider_name)}</a>`).join("")}</div></div>`;
    const ytLink = "https://www.youtube.com/results?search_query=" + encodeURIComponent(title + " film complet");
    const similar = ((d.similar || {}).results || []).slice(0, 12);
    const stars = [1, 2, 3, 4, 5].map(n => `<span data-star="${n}" class="${(seenRec.rating || 0) >= n ? "on" : ""}">★</span>`).join("");

    body.innerHTML = `
      ${d.backdrop_path ? `<div class="detail-hero"><img class="detail-backdrop" src="${TMDB.img(d.backdrop_path, "w780")}" alt=""></div>` : ""}
      <div class="detail-main">
        ${d.poster_path ? `<img class="detail-poster" src="${TMDB.img(d.poster_path, "w342")}" alt="${esc(title)}">` : ""}
        <div>
          <h2>${esc(title)}</h2>
          <div class="detail-meta">
            ${d.original_title && d.original_title !== title ? esc(d.original_title) + "<br>" : ""}
            ${esc(yearOf(d))}${runtime ? " · " + esc(runtime) : ""}<br>
            ${esc(genres)}<br>
            ${origin ? t("origin") + " : " + esc(origin) + "<br>" : ""}
            ${d.vote_average ? "★ " + d.vote_average.toFixed(1) + " / 10" : ""}
          </div>
        </div>
      </div>
      <div class="detail-actions">
        <button class="btn-gold" id="dList" type="button">${inList ? esc(t("in_list")) : esc(t("add_list"))}</button>
        <button class="btn-ghost" id="dSeen" type="button">${seenRec.rating || seenRec.review ? esc(t("seen")) : esc(t("mark_seen"))}</button>
        ${trailer ? `<a class="btn-ghost" style="text-decoration:none;display:inline-flex;align-items:center" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${esc(trailer.key)}">▶ ${esc(t("trailer"))}</a>` : ""}
      </div>
      ${d.overview ? `<p class="overview">${esc(d.overview)}</p>` : ""}
      <h3>${esc(t("watch_on"))} — ${esc(t("availability_in"))} ${(COUNTRIES.find(c => c[0] === S.country) || [])[1] || S.country}</h3>
      <div class="providers">
        ${provGroup(t("included"), wp.flatrate)}
        ${provGroup(t("free"), wp.free)}
        ${provGroup(t("rent"), wp.rent)}
        ${provGroup(t("buy"), wp.buy)}
        ${(!wp.flatrate && !wp.free && !wp.rent && !wp.buy) ? `<p class="help">${esc(t("not_available"))}</p>` : ""}
        <div class="provider-group"><div class="pg-label">YouTube</div><div class="provider-row">
          <a class="provider-btn" target="_blank" rel="noopener" href="${ytLink}">YouTube</a>
        </div></div>
      </div>
      <h3>${esc(t("your_rating"))}</h3>
      <div class="rate-box">
        <div class="stars" id="dStars">${stars}</div>
        <textarea id="dReview" placeholder="${esc(t("review_ph"))}">${esc(seenRec.review || "")}</textarea>
        <button class="btn-gold" id="dSaveRate" type="button">${esc(t("save"))}</button>
      </div>
      ${similar.length ? `<div class="row"><div class="row-head"><h3>${esc(t("similar"))}</h3></div><div class="row-scroll">${similar.map(it => cardHTML(it, type)).join("")}</div></div>` : ""}
    `;
    bindCards(body);
    $("#dList").addEventListener("click", () => {
      const i = S.myList.findIndex(x => x.key === k);
      if (i >= 0) S.myList.splice(i, 1);
      else S.myList.push({ key: k, type, id, title, poster: d.poster_path, year: yearOf(d), lastSeason: type === "tv" ? (d.number_of_seasons || 0) : 0 });
      save(); openDetail(type, id);
    });
    $("#dSeen").addEventListener("click", () => { $("#dStars").scrollIntoView({ behavior: "smooth", block: "center" }); });
    $$("#dStars [data-star]").forEach(s => s.addEventListener("click", () => {
      const n = Number(s.dataset.star);
      S.seen[k] = { ...(S.seen[k] || {}), rating: n };
      save();
      $$("#dStars [data-star]").forEach(x => x.classList.toggle("on", Number(x.dataset.star) <= n));
    }));
    $("#dSaveRate").addEventListener("click", () => {
      S.seen[k] = { ...(S.seen[k] || {}), review: $("#dReview").value.trim() };
      save();
    });
  } catch (e) { body.innerHTML = `<p class="status">${esc(t("error_load"))}</p>`; }
}

/* ================= Surprends-moi =================
   Objectif : le niveau des recommandations des plateformes. Trois garde-fous :
   1) Genres par humeur SÉPARÉS films / séries : les identifiants TMDB
      diffèrent (Aventure film = 12, mais Action-aventure série = 10759 ;
      Fantastique film = 14, mais SF-fantastique série = 10765). L'ancien
      code appliquait les identifiants films aux séries : pour « S'évader »
      ne restait que le Western (37), d'où des titres datés et obscurs.
   2) Plancher de qualité strict (note ET nombre de votes), assoupli par
      paliers seulement si le bassin compte moins de 3 titres.
   3) Classement par notoriété réelle (score combinant popularité, nombre
      de votes et note) et fenêtre tournante dans les meilleurs :
      « Trois autres » renouvelle sans jamais baisser en qualité
      (l'ancien code tirait 3 titres AU HASARD dans la première page). */
const MOODS_MOVIE = {
  fun: [35, 16, 10402],        // Comédie, Animation, Musique
  cry: [18, 10749],            // Drame, Romance
  thrill: [53, 27, 9648, 80],  // Thriller, Horreur, Mystère, Policier
  think: [99, 36, 18],         // Documentaire, Histoire, Drame
  escape: [12, 14, 878, 28],   // Aventure, Fantastique, Science-fiction, Action
  family: [10751, 16]          // Famille, Animation
};
const MOODS_TV = {
  fun: [35, 16],               // Comédie, Animation
  cry: [18, 10766],            // Drame, Feuilleton
  thrill: [80, 9648],          // Policier, Mystère
  think: [99, 10768],          // Documentaire, Guerre et politique
  escape: [10759, 10765],      // Action-aventure, SF et fantastique
  family: [10751, 16, 10762]   // Famille, Animation, Jeunesse
};
/* Exclusions séries par humeur : « Être ému » sans les policiers, dont le
   genre Drame (18), trop générique, noierait sinon la sélection. */
const MOODS_TV_WITHOUT = { cry: "80" };
const MOOD_KEYS = Object.keys(MOODS_MOVIE);
const TIMES = [["30", 30], ["60", 60], ["120", 120], ["series", 0]];
let surpriseSel = { mood: "fun", time: "60" };
let surpriseOffset = 0;
const SURPRISE_TIERS = [
  { "vote_average.gte": 7.2, "vote_count.gte": 400 },
  { "vote_average.gte": 7.0, "vote_count.gte": 200 },
  { "vote_average.gte": 6.6, "vote_count.gte": 100 }
];
/* Score de notoriété : la popularité TMDB seule met en tête des dessins
   animés et des séries datées à forte rotation. En la combinant au nombre
   de votes (l'acclamation réelle) et à la note, on obtient l'ordre que
   donnerait une plateforme : pour « S'évader » en séries, Game of Thrones,
   Stranger Things, The Walking Dead… (vérifié le 30 déc. 2026). */
const surpriseScore = (x) =>
  2 * Math.log10((x.popularity || 0) + 1) + 3 * Math.log10((x.vote_count || 0) + 1) + (x.vote_average || 0);
async function surprisePool(type, extra) {
  // Ne pas détacher la méthode de TMDB : elle utilise this.call en interne.
  const discover = (p) => type === "tv" ? TMDB.discoverTV(p) : TMDB.discoverMovie(p);
  const fam = familyParams(type);
  for (const tier of SURPRISE_TIERS) {
    const pages = await Promise.all([1, 2, 3].map(p => {
      const params = { ...extra, ...fam, ...tier, sort_by: "popularity.desc", page: p };
      const wg = [extra.without_genres, fam.without_genres].filter(Boolean).join(",");
      if (wg) params.without_genres = wg; else delete params.without_genres;
      return discover(params).catch(() => ({ results: [] }));
    }));
    const byId = new Map();
    pages.forEach(d => (d.results || []).forEach(x => byId.set(x.id, x)));
    const items = [...byId.values()]
      .filter(x => (x.vote_average || 0) >= tier["vote_average.gte"] && (x.vote_count || 0) >= tier["vote_count.gte"])
      .sort((a, b) => surpriseScore(b) - surpriseScore(a));
    if (items.length >= 3) return items;
  }
  return [];
}
async function runSurprise() {
  const grid = $("#surpriseResults");
  if (!TMDB.ready) { grid.innerHTML = `<p class="status">${esc(t("key_missing_title"))}</p>`; return; }
  grid.innerHTML = `<p class="status">${esc(t("loading"))}</p>`;
  try {
    let pool, type;
    if (surpriseSel.time === "series") {
      type = "tv";
      const extra = { with_genres: (MOODS_TV[surpriseSel.mood] || MOODS_TV.fun).join("|") };
      if (MOODS_TV_WITHOUT[surpriseSel.mood]) extra.without_genres = MOODS_TV_WITHOUT[surpriseSel.mood];
      pool = await surprisePool("tv", extra);
    } else {
      type = "movie";
      const genres = (MOODS_MOVIE[surpriseSel.mood] || MOODS_MOVIE.fun).join("|");
      const mins = Number(surpriseSel.time);
      pool = await surprisePool("movie", { with_genres: genres, "with_runtime.lte": mins + 25, "with_runtime.gte": Math.max(40, mins - 35) });
      if (pool.length < 3) pool = await surprisePool("movie", { with_genres: genres });
    }
    pool = pool.map(x => ({ ...x, media_type: type }));
    if (surpriseOffset >= pool.length) surpriseOffset = 0;
    const picks = pool.slice(surpriseOffset, surpriseOffset + 3);
    surpriseOffset += picks.length;
    grid.innerHTML = picks.map(it => cardHTML(it, it.media_type)).join("") || `<p class="status">${esc(t("no_results"))}</p>`;
    bindCards(grid);
    $("#surpriseAgain").hidden = !picks.length;
  } catch (e) { grid.innerHTML = `<p class="status">${esc(t("error_load"))}</p>`; }
}

/* ================= Vraie vie (coin des collectionneurs) ================= */
let LIFE = null;
const LIFE_COUNTRY_EN = { "France": "France", "États-Unis": "United States", "Royaume-Uni": "United Kingdom", "Inde": "India", "Japon": "Japan" };
async function loadLife() {
  if (!LIFE) {
    const res = await fetch("data/coin-collectionneurs.json");
    LIFE = await res.json();
  }
  renderLife();
}
function weekEvent() {
  // Événement de la semaine : choix déterministe (semaine ISO) parmi les
  // événements RÉELS du fichier, toutes rubriques pays confondues.
  const all = [];
  for (const [pays, rubs] of Object.entries(LIFE)) (rubs.evenements_cinema || []).forEach(e => all.push({ pays, ...e }));
  const now = new Date();
  const week = Math.floor((now - new Date(now.getFullYear(), 0, 1)) / 6048e5);
  return all[week % all.length];
}
/* Correction 5 : présentation « Vraie vie » plus vivante — icône et
   étiquette par rubrique, événement de la semaine en vraie une, chiffres
   clés en tête. Le contenu (166 entrées, rubriques, liens) ne change pas. */
const RUBRIC_META = {
  affiches_originales: "🖼️", accessoires_costumes: "🎭", salles_extraordinaires: "🎬",
  adresses_associees: "📍", evenements_cinema: "🎟️", lieux_tournage: "🎥",
  musees_expositions: "🏛️", ventes_encheres: "🔨"
};
function lifeEntryHTML(e, rubric) {
  return `<div class="life-entry">
    <div class="le-head">
      <span class="le-icon" aria-hidden="true">${RUBRIC_META[rubric] || "✦"}</span>
      <div class="le-titles">
        <span class="le-rubric">${esc(rubricLabel(rubric))}</span>
        <h4>${esc(e.nom)}</h4>
      </div>
    </div>
    <span class="ville">📍 ${esc(e.ville || "")}</span>
    <p>${esc(e.description || "")}</p>
    <div class="links">
      ${e.reservation ? `<a class="provider-btn" target="_blank" rel="noopener" href="${esc(e.reservation)}">🎟️ ${esc(t("life_book"))}</a>` : ""}
      ${e.source ? `<a class="provider-btn" target="_blank" rel="noopener" href="${esc(e.source)}">${esc(t("life_source"))}</a>` : ""}
    </div>
  </div>`;
}
function renderLife() {
  if (!LIFE) return;
  // Chiffres clés en tête de page
  const totalEntries = Object.values(LIFE).reduce((n, r) => n + Object.values(r).reduce((m, a) => m + a.length, 0), 0);
  $("#lifeStats").innerHTML = [
    [totalEntries, t("life_stat_places")],
    [Object.keys(LIFE).length, t("life_stat_countries")],
    [Object.keys(LIFE[S.lifeCountry] || {}).length, t("life_stat_rubrics")]
  ].map(([n, label]) => `<div class="stat"><b>${n}</b><span>${esc(label)}</span></div>`).join("");
  // Événement de la semaine, présenté comme une vraie une
  const ev = weekEvent();
  $("#weekEvent").innerHTML = `
    <div class="wk-cover"><span class="wk-badge">★ ${esc(t("life_spotlight"))}</span><span class="wk-emoji" aria-hidden="true">🎬</span></div>
    <div class="wk-body">
      <div class="wk-label">${esc(t("life_week"))} · ${esc(S.lang === "en" ? (LIFE_COUNTRY_EN[ev.pays] || ev.pays) : ev.pays)}</div>
      <h3>${esc(ev.nom)}</h3><span class="ville">📍 ${esc(ev.ville || "")}</span><p>${esc(ev.description || "")}</p>
      ${ev.source ? `<div class="links"><a class="provider-btn" target="_blank" rel="noopener" href="${esc(ev.source)}">${esc(t("life_source"))}</a></div>` : ""}
    </div>`;
  $("#lifeCountries").innerHTML = Object.keys(LIFE).map(p =>
    `<button type="button" class="chip ${p === S.lifeCountry ? "active" : ""}" data-lcountry="${esc(p)}">${esc(S.lang === "en" ? (LIFE_COUNTRY_EN[p] || p) : p)}</button>`).join("");
  $$("#lifeCountries [data-lcountry]").forEach(b => b.addEventListener("click", () => { S.lifeCountry = b.dataset.lcountry; save(); renderLife(); }));
  const rubrics = Object.keys(LIFE[S.lifeCountry] || {});
  $("#lifeRubrics").innerHTML = rubrics.map(r =>
    `<button type="button" class="chip ${r === S.lifeRubric ? "active" : ""}" data-lrubric="${esc(r)}">${esc(rubricLabel(r))} · ${(LIFE[S.lifeCountry][r] || []).length}</button>`).join("");
  $$("#lifeRubrics [data-lrubric]").forEach(b => b.addEventListener("click", () => { S.lifeRubric = b.dataset.lrubric; save(); renderLife(); }));
  const entries = (LIFE[S.lifeCountry] || {})[S.lifeRubric] || [];
  $("#lifeEntries").innerHTML = entries.map(e => lifeEntryHTML(e, S.lifeRubric)).join("");
  const alerts = (LIFE[S.lifeCountry] || {}).ventes_encheres || [];
  $("#lifeAlerts").innerHTML = alerts.map(e => lifeEntryHTML(e, "ventes_encheres")).join("");
  renderCollection();
}
function renderCollection() {
  const wrap = $("#myCollection");
  if (!S.collection.length) { wrap.innerHTML = `<p class="help">${esc(t("life_empty"))}</p>`; return; }
  const total = S.collection.reduce((s, x) => s + (Number(x.value) || 0), 0);
  wrap.innerHTML = S.collection.map((x, i) => `<div class="col-item"><span>${esc(x.name)}${x.type ? " · " + esc(x.type) : ""}</span><span class="val">${(Number(x.value) || 0).toLocaleString()} €</span><button type="button" class="chip" data-delcol="${i}">✕</button></div>`).join("")
    + `<p class="col-total">${esc(t("life_total"))} : ${total.toLocaleString()} €</p>`;
  $$("#myCollection [data-delcol]").forEach(b => b.addEventListener("click", () => { S.collection.splice(Number(b.dataset.delcol), 1); save(); renderCollection(); }));
}

/* ================= Ma liste / Mes goûts ================= */
function renderList() {
  const grid = $("#listGrid");
  grid.innerHTML = S.myList.map(x => cardHTML({ id: x.id, title: x.title, name: x.title, poster_path: x.poster, release_date: x.year, first_air_date: x.year }, x.type)).join("");
  $("#listEmpty").textContent = S.myList.length ? "" : t("list_empty");
  bindCards(grid);
  renderTasteChips();
  checkNewSeasons();
}
async function checkNewSeasons() {
  const box = $("#newSeasons");
  box.innerHTML = "";
  if (!TMDB.ready) return;
  const notes = [];
  for (const x of S.myList.filter(x => x.type === "tv")) {
    try {
      const d = await TMDB.details("tv", x.id);
      const cur = d.number_of_seasons || 0;
      if (x.lastSeason && cur > x.lastSeason) notes.push(`${x.title} : ${t("season")} ${cur}`);
      x.lastSeason = cur;
    } catch (e) {}
  }
  save();
  if (notes.length) box.innerHTML = `<div class="season-note"><strong>${esc(t("new_seasons"))}</strong><br>${notes.map(esc).join("<br>")}</div>`;
}
function renderTasteChips() {
  $("#platformChips").innerHTML = PLATFORMS.filter(p => p.name !== "YouTube").map(p =>
    `<button type="button" class="chip ${S.platforms.includes(p.name) ? "active" : ""}" data-plat="${esc(p.name)}">${esc(p.name)}</button>`).join("")
    + `<button type="button" class="chip ${S.platforms.includes("YouTube") ? "active" : ""}" data-plat="YouTube">YouTube</button>`;
  $$("#platformChips [data-plat]").forEach(b => b.addEventListener("click", () => {
    const n = b.dataset.plat;
    S.platforms = S.platforms.includes(n) ? S.platforms.filter(x => x !== n) : [...S.platforms, n];
    save(); renderTasteChips();
  }));
  $("#tasteGenres").innerHTML = GENRES_MOVIE.map(([id, name]) =>
    `<button type="button" class="chip ${S.tastes.genres.includes(id) ? "active" : ""}" data-tgenre="${id}">${esc(name)}</button>`).join("");
  $$("#tasteGenres [data-tgenre]").forEach(b => b.addEventListener("click", () => {
    const id = Number(b.dataset.tgenre);
    S.tastes.genres = S.tastes.genres.includes(id) ? S.tastes.genres.filter(x => x !== id) : [...S.tastes.genres, id];
    save(); renderTasteChips();
  }));
  $("#tasteCountries").innerHTML = CINEMAS.map(c =>
    `<button type="button" class="chip ${S.tastes.countries.includes(c.code) ? "active" : ""}" data-tcountry="${c.code}">${esc(S.lang === "en" ? c.en : c.fr)}</button>`).join("");
  $$("#tasteCountries [data-tcountry]").forEach(b => b.addEventListener("click", () => {
    const code = b.dataset.tcountry;
    S.tastes.countries = S.tastes.countries.includes(code) ? S.tastes.countries.filter(x => x !== code) : [...S.tastes.countries, code];
    save(); renderTasteChips();
  }));
}

/* ================= Explorer : construction des puces ================= */
function renderExplore() {
  $("#countryChips").innerHTML = CINEMAS.map(c =>
    `<button type="button" class="chip" data-cinema="${c.code}">${esc(S.lang === "en" ? c.en : c.fr)}</button>`).join("");
  $$("#countryChips [data-cinema]").forEach(b => b.addEventListener("click", () => exploreCinema(b.dataset.cinema)));
  const specials = [
    `<button type="button" class="chip" data-genre-special="reality">${esc(t("genre_reality"))}</button>`
  ];
  $("#genreChips").innerHTML = specials.join("") + GENRES_MOVIE.map(([id, name]) =>
    `<button type="button" class="chip" data-genre="${id}">${esc(name)}</button>`).join("");
  $$("#genreChips [data-genre]").forEach(b => b.addEventListener("click", () => exploreGenre("genre", Number(b.dataset.genre))));
  $$("#genreChips [data-genre-special]").forEach(b => b.addEventListener("click", () => exploreGenre(b.dataset.genreSpecial, 0)));
}

/* ================= Surprends-moi : construction ================= */
function renderSurprise() {
  $("#moodChips").innerHTML = MOOD_KEYS.map(k =>
    `<button type="button" class="chip ${surpriseSel.mood === k ? "active" : ""}" data-mood="${k}">${esc(t("mood_" + k))}</button>`).join("");
  $$("#moodChips [data-mood]").forEach(b => b.addEventListener("click", () => { surpriseSel.mood = b.dataset.mood; surpriseOffset = 0; renderSurprise(); }));
  $("#timeChips").innerHTML = TIMES.map(([k]) =>
    `<button type="button" class="chip ${surpriseSel.time === k ? "active" : ""}" data-time="${k}">${esc(t("time_" + k))}</button>`).join("");
  $$("#timeChips [data-time]").forEach(b => b.addEventListener("click", () => { surpriseSel.time = b.dataset.time; surpriseOffset = 0; renderSurprise(); }));
}

/* ================= Langue ================= */
function applyLang() {
  document.documentElement.lang = S.lang;
  TMDB.lang = S.lang === "en" ? "en-US" : "fr-FR";
  $$("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-ph]").forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langSelect").value = S.lang;
}

/* ================= Navigation ================= */
function showView(name) {
  if (name !== "detail") lastView = name;
  ["home", "search", "category", "explore", "life", "list", "detail", "share"].forEach(v => { $("#view-" + v).hidden = v !== name; });
  $$(".tabbar [data-nav]").forEach(b => b.classList.toggle("active", b.dataset.nav === name));
  window.scrollTo({ top: 0 });
  if (name === "home") loadHome();
  if (name === "life") loadLife();
  if (name === "list") renderList();
  if (name === "explore") renderExplore();
}

/* ================= Initialisation ================= */
function init() {
  const cs = $("#countrySelect");
  cs.innerHTML = COUNTRIES.map(([code, name]) => `<option value="${code}">${esc(name)}</option>`).join("");
  cs.value = S.country;
  cs.addEventListener("change", () => {
    S.country = cs.value; save(); loadHome();
    // Correction 7 : si une catégorie est ouverte, sa liste suit le nouveau pays.
    if (currentCat && !$("#view-category").hidden) openCategory(currentCat);
  });
  $("#langSelect").addEventListener("change", (e) => {
    S.lang = e.target.value; save(); applyLang();
    showView($("#view-detail").hidden ? (lastView || "home") : "detail");
    if (LIFE) renderLife();
  });
  $("#familyToggle").checked = S.family;
  $("#familyNote").hidden = !S.family;
  $("#familyToggle").addEventListener("change", (e) => {
    S.family = e.target.checked; save();
    $("#familyNote").hidden = !S.family;
    loadHome();
  });
  $$(".tabbar [data-nav]").forEach(b => b.addEventListener("click", () => showView(b.dataset.nav)));
  $("#btnBack").addEventListener("click", () => showView(lastView || "home"));
  $("#btnCatBack").addEventListener("click", () => showView("home"));
  // Correction 4 : la recherche vit en haut de page ; elle affiche ses résultats.
  $("#searchForm").addEventListener("submit", (e) => { e.preventDefault(); showView("search"); doSearch($("#searchInput").value.trim()); });
  $("#btnSurprise").addEventListener("click", () => { $("#surpriseModal").hidden = false; renderSurprise(); });
  $("#surpriseClose").addEventListener("click", () => { $("#surpriseModal").hidden = true; });
  $("#surpriseGo").addEventListener("click", runSurprise);
  $("#surpriseAgain").addEventListener("click", runSurprise);
  $("#collectionForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#colName").value.trim(); if (!name) return;
    S.collection.push({ name, type: $("#colType").value.trim(), value: Number($("#colValue").value) || 0 });
    save(); e.target.reset(); renderCollection();
  });
  $("#btnShare").addEventListener("click", async () => {
    const data = { title: "On regarde quoi ?", text: t("share_text"), url: location.href };
    if (navigator.share) { try { await navigator.share(data); } catch (e) {} }
    else { try { await navigator.clipboard.writeText(location.href); $("#shareStatus").textContent = t("copied"); } catch (e) {} }
  });
  $("#btnCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href); $("#shareStatus").textContent = t("copied"); } catch (e) {}
  });
  applyLang();
  showView("home");
}
document.addEventListener("DOMContentLoaded", init);
