// Récupère les matchs du jour + les effectifs (nationalités) sur football-data.org
// et écrit data.json. Lancé par GitHub Actions (voir .github/workflows/update.yml).
import { readFile, writeFile } from "node:fs/promises";

const TOKEN = process.env.FOOTBALL_DATA_TOKEN;
if (!TOKEN) { console.error("Secret FOOTBALL_DATA_TOKEN manquant"); process.exit(1); }

// Compétitions suivies (codes football-data.org, offre gratuite)
const COMPS = (process.env.COMPETITIONS || "FL1,PD,SA,BL1,PL,CL,DED,PPL,ELC").split(",");
const API = "https://api.football-data.org/v4";
const SQUAD_MAX_AGE = 7 * 24 * 3600 * 1000; // effectifs rafraîchis chaque semaine
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(API + path, { headers: { "X-Auth-Token": TOKEN } });
    if (r.status === 429) { await sleep(61000); continue; } // limite : 10 requêtes/minute
    if (!r.ok) throw new Error(`${r.status} sur ${path} : ${await r.text()}`);
    return r.json();
  }
  throw new Error("Trop de requêtes refusées : " + path);
}

const paris = d => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
const today = paris(new Date());
const in7 = paris(new Date(Date.now() + 7 * 864e5));

const readJson = async (f, fb) => { try { return JSON.parse(await readFile(f, "utf8")); } catch { return fb; } };
const squads = await readJson("squads.json", {});
const extras = await readJson("extras.json", {});

const { matches = [] } = await get(`/matches?competitions=${COMPS.join(",")}&dateFrom=${today}&dateTo=${in7}`);
const todays = matches.filter(m => paris(new Date(m.utcDate)) === today);
const upcoming = matches.filter(m => paris(new Date(m.utcDate)) > today && !["POSTPONED", "CANCELLED"].includes(m.status));
console.log(`${todays.length} match(s) le ${today}, ${upcoming.length} dans les 7 jours`);

// Effectifs : seulement ceux absents ou trop vieux (économise les requêtes)
const teamIds = [...new Set([...todays, ...upcoming].flatMap(m => [m.homeTeam.id, m.awayTeam.id]))];
for (const id of teamIds) {
  const c = squads[id];
  if (c && Date.now() - c.at < SQUAD_MAX_AGE) continue;
  await sleep(6500);
  try {
    const t = await get(`/teams/${id}`);
    squads[id] = { at: Date.now(), name: t.name, squad: (t.squad || []).map(p => ({ n: p.name, nat: p.nationality, pos: p.position })) };
    console.log("Effectif mis à jour :", t.name);
  } catch (e) { console.warn(e.message); }
}

const players = (team, side) => (squads[team.id]?.squad || []).map(p => {
  const nat = [p.nat, ...(extras[p.n] || [])].filter(Boolean);
  return { n: p.n, side, pos: p.pos, nat: [...new Set(nat)] };
});

const shape = m => ({
  id: m.id,
  comp: m.competition?.name,
  kickoff: m.utcDate,
  status: m.status,
  minute: m.minute ?? null,
  home: m.homeTeam.shortName || m.homeTeam.name,
  away: m.awayTeam.shortName || m.awayTeam.name,
  score: [m.score?.fullTime?.home, m.score?.fullTime?.away],
  players: [...players(m.homeTeam, "h"), ...players(m.awayTeam, "a")]
});

// ---- Compléments TheSportsDB : coupes, Europa League, Golfe, Botola… ----
// maroc.json = joueurs suivis : [{ n: nom, team: club, id: id du club sur TheSportsDB }]
// Pour chaque club : prochain et dernier match, hors championnats déjà couverts
// par football-data.org. La clé gratuite est lente : on garde un cache (tsdb-cache.json)
// et on ne réinterroge un club que toutes les 3 h, sauf s'il joue aujourd'hui.
const TSDB = "https://www.thesportsdb.com/api/v1/json/" + (process.env.TSDB_KEY || "123");
const COVERED = new Set(["English Premier League", "Spanish La Liga", "Italian Serie A", "German Bundesliga", "French Ligue 1", "UEFA Champions League", "Dutch Eredivisie", "Portuguese Primeira Liga", "English League Championship"]);
const LIVE = { "1H": "IN_PLAY", "2H": "IN_PLAY", "ET": "IN_PLAY", "P": "IN_PLAY", "LIVE": "IN_PLAY", "HT": "PAUSED", "BT": "PAUSED" };
const tsStatus = e => {
  const s = (e.strStatus || "").toUpperCase();
  if (["FT", "AET", "PEN", "MATCH FINISHED", "AWARDED"].includes(s)) return "FINISHED";
  if (["PST", "POSTPONED"].includes(s)) return "POSTPONED";
  if (["CANC", "ABD"].includes(s)) return "CANCELLED";
  return LIVE[s] || "TIMED";
};
const tsKick = e => e.strTimestamp ? (/Z$|[+-]\d\d:?\d\d$/.test(e.strTimestamp) ? e.strTimestamp : e.strTimestamp + "Z") : `${e.dateEvent}T${e.strTime || "00:00:00"}Z`;
const num = v => (v === null || v === undefined || v === "") ? null : Number(v);

async function tsdbGet(path) {
  for (let essai = 0; essai < 3; essai++) {
    await sleep(essai ? 45000 : 9000); // la clé gratuite refuse vite : rythme lent, longue pause si refus
    try {
      const r = await fetch(TSDB + path);
      const t = await r.text();
      if (!t.startsWith("{")) continue; // refus « trop de requêtes »
      const j = JSON.parse(t);
      return j.events || j.results || [];
    } catch (e) { console.warn("TheSportsDB", path, e.message); }
  }
  return null;
}

const extraToday = [], extraUpcoming = [];
try {
  const tracked = await readJson("maroc.json", []);
  const cache = await readJson("tsdb-cache.json", {});
  const byTeam = {};
  for (const p of tracked) if (p.id) (byTeam[p.id] ||= []).push(p);
  const t0 = Date.now(), BUDGET = 9 * 60 * 1000; // au plus 9 min par passage
  for (const id of Object.keys(byTeam)) {
    const c = cache[id];
    const playsToday = c && c.events.some(e => paris(new Date(tsKick(e))) === today);
    const fresh = c && Date.now() - c.at < 3 * 3600 * 1000;
    if (fresh && !playsToday) continue;
    if (Date.now() - t0 > BUDGET) break;
    const next = await tsdbGet(`/eventsnext.php?id=${id}`);
    const last = await tsdbGet(`/eventslast.php?id=${id}`);
    if (next === null && last === null) continue;
    cache[id] = { at: Date.now(), events: [...(next || []), ...(last || [])] };
  }
  await writeFile("tsdb-cache.json", JSON.stringify(cache));

  const seen = new Set();
  for (const [id, c] of Object.entries(cache)) {
    if (!byTeam[id]) continue;
    for (const e of c.events) {
      if (e.strSport && e.strSport !== "Soccer") continue;
      if (COVERED.has(e.strLeague) || seen.has(e.idEvent)) continue;
      const kickoff = tsKick(e), day = paris(new Date(kickoff));
      if (day < today || day > in7) continue;
      seen.add(e.idEvent);
      const side = (t, s) => (byTeam[t] || []).map(p => ({ n: p.n, side: s, pos: null, nat: p.nat || ["Morocco"] }));
      const m = {
        id: "tsdb-" + e.idEvent,
        comp: e.strLeague,
        kickoff,
        status: tsStatus(e),
        minute: null,
        home: e.strHomeTeam,
        away: e.strAwayTeam,
        score: [num(e.intHomeScore), num(e.intAwayScore)],
        players: [...side(e.idHomeTeam, "h"), ...side(e.idAwayTeam, "a")]
      };
      (day === today ? extraToday : extraUpcoming).push(m);
    }
  }
  console.log(`TheSportsDB : ${extraToday.length} match(s) en plus aujourd'hui, ${extraUpcoming.length} dans les 7 jours`);
} catch (e) { console.warn("TheSportsDB ignoré :", e.message); }

const data = {
  updated: new Date().toISOString(),
  date: today,
  matches: [...todays.map(shape), ...extraToday],
  upcoming: [...upcoming.map(shape), ...extraUpcoming]
};

await writeFile("data.json", JSON.stringify(data));
await writeFile("squads.json", JSON.stringify(squads));
console.log("data.json écrit");
