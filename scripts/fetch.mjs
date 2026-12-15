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

const data = {
  updated: new Date().toISOString(),
  date: today,
  matches: todays.map(shape),
  upcoming: upcoming.map(shape)
};

await writeFile("data.json", JSON.stringify(data));
await writeFile("squads.json", JSON.stringify(squads));
console.log("data.json écrit");
