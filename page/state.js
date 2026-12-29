// What the status page says, from what the last check wrote (status.json) and what time it is. No page and no network
// in here: the page and the tests both call `view`.

const MINUTE = 60e3, DAY = 24 * 60 * MINUTE;
/** A check older than this says nothing any more: GitHub starts them late when it is busy (.github/workflows/status.yml). */
export const OLD = 45 * MINUTE;

const list = (names) => new Intl.ListFormat("en").format(names);
/** What is shown, in order. `parts`: what is checked by itself (check.mjs has the addresses); `named`: in a sentence;
 *  `partly`: the sentence when some of the parts are down; `plan`: its name in the table of planned maintenance. */
export const SERVICES = [
  { id: "multiplayer", name: "Multiplayer", named: "multiplayer", plan: "multiplayer", about: "Online matches and rooms, by region. Playing against the computer works without it.",
    parts: { enam: "North America East", wnam: "North America West", sam: "South America", weur: "Europe West", eeur: "Europe East", apac: "Asia-Pacific", oc: "Oceania" },
    partly: (names) => `Multiplayer is not working in ${list(names)}.` },
  { id: "login", name: "Login", named: "login", plan: "login", about: "Signing in to your account.",
    parts: { email: "Email", google: "Google" }, partly: (names) => `Login with ${list(names)} is not working.` },
  { id: "profiles", name: "Player profiles", named: "player profiles", many: true, about: "Names, friends, results, and saves kept online.", parts: { profiles: "" } },
  { id: "website", name: "Website", named: "the website", about: "frontlinezero.com, and playing in the browser.", parts: { website: "" } },
  { id: "downloads", name: "Downloads", named: "downloads", many: true, about: "The files the game loads in the browser.", parts: { downloads: "" } },
];
const WORDS = { up: "Working", down: "Not working", part: "Partly working", unknown: "Not known", maintenance: "Maintenance" };
const PLANNED = { multiplayer: "Multiplayer", login: "Login", community_maps: "Custom maps" };

/** The rows of the maintenance table that aren't over and that somebody can have meant (as the game reads them). */
export const planned = (rows, now) => (Array.isArray(rows) ? rows : [])
  .map((r) => ({ from: Date.parse(r?.starts_at), to: Date.parse(r?.ends_at), services: Array.isArray(r?.services) ? r.services : [] }))
  .filter((r) => r.to > now && r.to > r.from && r.to - r.from < 31 * DAY && r.from - now < 366 * DAY)
  .sort((a, b) => a.from - b.from);

/** One state for a service, of its parts'. Working only if every part is. */
export function whole(parts) {
  if (parts.length && parts.every((p) => p === "down")) return "down";
  if (parts.includes("down")) return "part";
  return parts.length && parts.every((p) => p === "up") ? "up" : "unknown";
}

/** All the page shows. `status`: status.json, or null where it couldn't be read; `now`: ms since 1970. */
export function view(status, now) {
  const at = Date.parse(status?.at), age = now - at;
  // (a check from the future is somebody's wrong clock: nothing is known by it)
  const fresh = age <= OLD && age > -5 * MINUTE;
  const plans = planned(status?.maintenance, now).map((p) => ({ from: p.from, to: p.to, now: p.from <= now, services: p.services,
    affects: p.services.map((s) => PLANNED[s]).filter(Boolean) }));

  const rows = SERVICES.map((s) => {
    const parts = Object.entries(s.parts).map(([id, name]) => {
      const said = fresh ? status?.services?.[s.id]?.[id] : null, state = said === "up" || said === "down" ? said : "unknown";
      return { name, state, word: WORDS[state] };
    });
    const state = plans.some((p) => p.now && p.services.includes(s.plan)) ? "maintenance" : whole(parts.map((p) => p.state));
    return { service: s, id: s.id, name: s.name, about: s.about, state, word: WORDS[state], parts: parts.length > 1 && state !== "maintenance" ? parts : [] };
  });

  const those = (state) => rows.filter((r) => r.state === state), names = (all) => list(all.map((r) => r.service.named));
  const sentence = (all, one, more) => { const t = `${names(all)} ${all.length > 1 || all[0].service.many ? more : one}`; return t[0].toUpperCase() + t.slice(1); };
  const down = those("down"), part = those("part"), away = those("maintenance"), unknown = those("unknown");
  const says = [];
  if (down.length === rows.length) says.push("Nothing is working right now.");
  else if (down.length) says.push(sentence(down, "is not working.", "are not working."));
  for (const r of part) says.push(r.service.partly(r.parts.filter((p) => p.state === "down").map((p) => p.name)));
  if (away.length) says.push(sentence(away, "is down for planned maintenance.", "are down for planned maintenance."));
  if (unknown.length === rows.length) says.push("We don't know right now if everything is working.");
  else if (unknown.length) says.push(`We don't know right now about ${names(unknown)}.`);
  const problems = (Array.isArray(status?.problems) ? status.problems : []).filter((p) => typeof p?.text === "string");
  const known = `${problems.length} known problem${problems.length > 1 ? "s" : ""}`;
  if (!says.length) says.push(problems.length ? `Everything is up, with ${known}.` : "Everything is working.");
  else {
    if (those("up").length) says.push("The rest is working.");
    if (problems.length) says.push(`${known} below.`);
  }
  return {
    tone: down.length || part.length ? "down" : away.length ? "maintenance" : unknown.length ? "unknown" : "up",
    headline: says[0], more: says.slice(1).join(" "), at: Number.isFinite(at) ? at : null, fresh, rows, plans, problems,
    // (false: the plan couldn't be read this time, and what is shown is what was planned when it last could)
    planRead: fresh && status?.maintenanceRead === true, listRead: Array.isArray(status?.problems),
  };
}
