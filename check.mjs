// Asks every service once whether it is there, and puts the page together with the answers: out/ (page/ and
// status.json). GitHub runs it every ten minutes (.github/workflows/status.yml); `npm run check` does it here.
// Public addresses only, and no secret: SUPABASE_KEY is the publishable key that the game's website gives every browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { planned } from "./page/state.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = "https://www.frontlinezero.com", FILES = "https://cdn.frontlinezero.com", ACCOUNTS = "https://auth.frontlinezero.com";
const GAME_SERVER = "https://frontline-zero-relay.blue-firefly-757e.workers.dev";
const SUPABASE_KEY = "sb_publishable_oyymaVKIDjIak7IVR4DW0w_1yT4Fmtv", asPlayer = { apikey: SUPABASE_KEY };

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const region = (id) => [{ url: `${GAME_SERVER}/ping?region=${id}`, good: (r, text) => r.ok && text === "pong" }];
const settings = (way) => ({ url: `${ACCOUNTS}/auth/v1/settings`, headers: asPlayer, good: (r, text) => json(text)?.external?.[way] === true });
/** What is asked, for each part of each service (page/state.js has their names). A part works if all its answers are good. */
export const ASKS = {
  // (answered by the region's list of rooms: a match is never touched, and an idle one wakes for a few seconds)
  multiplayer: Object.fromEntries(["enam", "wnam", "sam", "weur", "eeur", "apac", "oc"].map((id) => [id, region(id)])),
  login: {
    email: [settings("email")],
    google: [settings("google"), { url: "https://accounts.google.com/.well-known/openid-configuration", good: (r, text) => !!json(text)?.authorization_endpoint }],
  },
  // (the planned maintenance lies in the same database as the profiles, and anybody may read it: one question for both)
  profiles: { profiles: [{ url: `${ACCOUNTS}/rest/v1/maintenance?select=starts_at,ends_at,services&order=starts_at&limit=9`, headers: asPlayer, keep: "plan", good: (r, text) => r.ok && Array.isArray(json(text)) }] },
  website: { website: [{ url: `${SITE}/`, good: (r, text) => r.ok && text.includes("Frontline Zero") }] },
  // the store behind the cache: it answers for a file it hasn't got, and that answer is never kept. (A real file comes
  // from the cache and would look well while the store is down.)
  downloads: { downloads: [{ url: `${FILES}/status-check`, good: (r) => r.status === 404 || r.ok }] },
};
/** A place that has nothing to do with ours: does the internet work from here at all? */
const ELSEWHERE = { url: "https://www.gstatic.com/generate_204", good: (r) => r.status === 204 };

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** One question: "up", "down", "unknown" (it didn't want to be asked: our question is wrong, or it takes us for a robot),
 *  or "silent" (no answer at all: its fault or ours). Three tries, so that a hiccup is not an outage. */
export async function ask({ url, headers, good, keep }, { fetch = globalThis.fetch, pause = 10_000, kept = {} } = {}) {
  let state;
  for (let n = 0; n < 3; n++) {
    if (n) await wait(pause);
    try {
      const r = await fetch(url, { headers: { "user-agent": "frontline-zero-status", ...headers }, signal: AbortSignal.timeout(15_000) }), text = await r.text();
      if (good(r, text)) { if (keep) kept[keep] = json(text); return "up"; }
      state = [400, 401, 403, 407, 429].includes(r.status) ? "unknown" : "down";
    } catch { state = "silent"; }
  }
  return state;
}

/** Everything asked at once: { services: { multiplayer: { enam: "up" … } … }, plan: the maintenance table's rows or null }. */
export async function check(options = {}) {
  const kept = {}, o = { ...options, kept };
  // (every part is there from the start, in its place)
  const services = Object.fromEntries(Object.entries(ASKS).map(([id, parts]) => [id, Object.fromEntries(Object.keys(parts).map((p) => [p, "unknown"]))]));
  await Promise.all(Object.entries(ASKS).flatMap(([id, parts]) => Object.entries(parts).map(async ([part, asks]) => {
    const said = await Promise.all(asks.map((a) => ask(a, o)));
    services[id][part] = ["down", "silent", "unknown"].find((s) => said.includes(s)) ?? "up";
  })));
  // no answer: down, if the internet works from here; if it doesn't, the check failed and nothing is known
  const silent = Object.values(services).some((p) => Object.values(p).includes("silent"));
  const instead = silent && await ask(ELSEWHERE, o) === "up" ? "down" : "unknown";
  for (const parts of Object.values(services)) for (const p of Object.keys(parts)) if (parts[p] === "silent") parts[p] = instead;
  return { services, plan: kept.plan ?? null };
}

/** problems.txt: a line each, with its day in front or not. */
export const problems = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
  const [, since, said] = /^(\d{4}-\d\d-\d\d)[\s:,-]+(.+)$/.exec(l) ?? [null, null, l];
  return { text: said, since: since && !Number.isNaN(Date.parse(since)) ? since : null };
});

/** A row of the plan as the page needs it, and nothing else that may ever be in the table. */
const row = ({ starts_at, ends_at, services }) => ({ starts_at, ends_at, services });
/** What the page is given. `before`: what it was given the last time. A plan that can't be read is the one read last:
 *  the database may be down for that very maintenance. */
export function outcome({ services, plan }, before, text, now) {
  const rows = plan ?? before?.maintenance;
  return { at: new Date(now).toISOString(), services, maintenance: (Array.isArray(rows) ? rows : []).filter((r) => planned([r], now).length).map(row),
    maintenanceRead: !!plan, problems: problems(text) };
}

/** The page's files into `out`. */
export function pages(out) { fs.rmSync(out, { recursive: true, force: true }); fs.cpSync(path.join(here, "page"), out, { recursive: true }); }

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const out = path.join(here, "out"), found = await check();
  // (nothing is kept anywhere: what the page said the last time stands on the page)
  const before = found.plan ? null : await fetch("https://status.frontlinezero.com/status.json", { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => null);
  const status = outcome(found, before, fs.readFileSync(path.join(here, "problems.txt"), "utf8"), Date.now());
  pages(out);
  fs.writeFileSync(path.join(out, "status.json"), JSON.stringify(status, null, 1) + "\n");
  console.log(JSON.stringify(status));
}
