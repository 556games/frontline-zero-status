// Shows what the last check wrote (status.json), in the words of state.js, and looks again every minute.
import { view } from "./state.js";
const $ = (id) => document.getElementById(id);
/** An element with what is in it; text goes in as text. */
const el = (tag, cls, ...inside) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); return e; };
const clock = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const ago = (ms) => { const m = Math.max(0, Math.floor(ms / 60e3)), h = Math.floor(m / 60);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`; };

let status = null, ahead = 0;  // (ahead: the server's clock against this computer's, which may be wrong)
function show() {
  const now = Date.now() + ahead, v = view(status, now), when = v.at === null ? "Not checked" : `Checked ${ago(now - v.at)}`;
  $("headline").textContent = v.headline; $("headline").className = v.tone;
  $("more").textContent = v.more;
  $("stamp").textContent = v.at === null ? "The last check couldn't be read." : `Last check: ${clock.format(v.at)}${v.fresh ? "" : ". That is too long ago to go by."}`;
  $("services").replaceChildren(...v.rows.map((r) => {
    const row = el("article", `service ${r.state}`, el("h3", "", r.name), el("p", "note", r.about), el("div", "state", el("b", "", r.word), el("small", "", when)));
    if (r.parts.length) row.append(el("ul", "parts", ...r.parts.map((p) => el("li", p.state, el("span", "", p.name), el("b", "", p.word)))));
    return row;
  }));
  const plans = v.plans.map((p) => el("div", "item", el("b", "", clock.formatRange(p.from, p.to)), el("small", "", `${p.now ? "Going on now. " : ""}Affected: ${p.affects.join(", ") || "online services"}`)));
  if (!v.planRead) plans.push(el("p", "note", plans.length ? "The plan couldn't be read at the last check: this is what it said before." : "Not known: the plan couldn't be read at the last check."));
  $("plans").replaceChildren(...(plans.length ? plans : [el("p", "note", "Nothing is planned.")]));
  $("problems").replaceChildren(...(v.problems.length ? v.problems.map((p) => el("div", "item", el("b", "", p.text), ...(p.since ? [el("small", "", `Since ${day.format(new Date(p.since))}`)] : [])))
    : [el("p", "note", v.listRead ? "None that we know of." : "The list couldn't be read.")]));
}
async function load() {
  try {
    const r = await fetch("status.json", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw 0;
    const said = await r.json(), date = Date.parse(r.headers.get("date"));
    status = said;
    if (Number.isFinite(date)) ahead = date - Date.now();
  } catch { /* what was read before stays, and grows old */ }
  show();
}
load();
setInterval(() => { if (!document.hidden) load(); }, 60_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
