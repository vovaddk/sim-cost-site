"use strict";
const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "negative" });      // "negative": no "-0.00"
const none = v => v === null || v === undefined;
const money = v => none(v) ? "—" : fmt.format(v);
const signed = v => none(v) ? "—" : (v >= .005 ? "+" : "") + fmt.format(v);
const cash = (v, plus) => none(v) ? "—" : (v <= -.005 ? "−" : plus && v >= .005 ? "+" : "") + "₪" + fmt.format(Math.abs(v));      // shekels; money() is for amounts in any currency
const pp = v => none(v) ? "—" : (v > 0 ? "+" : "") + v.toFixed(1).replace("-", "−");
const pct = v => none(v) ? "—" : v.toFixed(1).replace("-", "−") + "%";
const count = v => none(v) ? "—" : v.toLocaleString("en-US");
const plural = (n, one, many = one + "s") => `${count(n)} ${n === 1 ? one : many}`;
const SEV = { critical: "Critical", high: "High priority", medium: "Medium priority", low: "Low priority", info: "For information" };
const SEV_RANK = Object.fromEntries(Object.keys(SEV).map((k, i) => [k, i]));
const STAT = { ok: "Done", warning: "Warning", error: "Error", skipped: "Skipped", running: "Running", pending: "Pending" };
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v; else if (k === "text") e.textContent = v; else e.setAttribute(k, v);
  }
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
};
const whole = v => (v < 0 ? "−" : "") + "₪" + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 });      // for sentences; the exact amount is in the figures
const amt = (v, plus) => { const [a, b] = cash(v, plus).split("."); return el("span", { class: "num" }, a, b ? el("i", { text: "." + b }) : null); };      // the agorot are lighter
const deltaSpan = (v, fmtFn, goodWhenUp = true) => {
  if (none(v)) return el("span", { class: "muted", text: "—" });
  const up = v > 0, cls = v === 0 ? "" : (up === goodWhenUp ? "pos" : "neg");
  return el("span", { class: cls, text: (v > 0 ? "▲ " : v < 0 ? "▼ " : "") + fmtFn(v) });
};
// "3 item(s)" from the checks reads as "3 items"
const words = t => typeof t === "string" ? t.replace(/(?<![\d.,])1 ([^()\d]{1,40}?)\(s\)/g, "1 $1").replaceAll("(s)", "s") : t;
const button = (cls, text, on) => { const b = el("button", { type: "button", class: cls, text }); b.addEventListener("click", on); return b; };

const SITE = window.simcostSite || null;               // the published copy (site.py): no server, only for reading
const DIRECTOR = location.pathname === "/director" || (!!SITE && new URLSearchParams(location.search).has("director"));   // the same page: only the summary, nothing to click through
let STATE = null, currentTab = "overview";
const FILTERS = ["supplier", "customer", "product"];
const chosen = { supplier: "", customer: "", product: "" };
const monthName = p => { const d = new Date(p + "-01T00:00"); return isNaN(d) ? p : d.toLocaleDateString("en-US", { month: "long", year: "numeric" }); };
const upper = s => s.charAt(0).toUpperCase() + s.slice(1);
const supName = n => n === "all" ? "All suppliers" : n;
const when = iso => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }) : "—"; };
const PAGES = { overview: "Overview", check: "Invoice checks", suppliers: "Suppliers", customers: "Customers", products: "Products", agents: "Agents" };
if (DIRECTOR) {
  document.title = "SIM cost · Director summary"; $("title").textContent = "Director summary";
  $("nav").hidden = $("by-all").hidden = true; for (const a of document.querySelectorAll("[data-tab]")) a.hidden = true;
  $("to-director").querySelector("span").textContent = "Full dashboard"; $("to-director").href = "./";
}
const REC = { "Approve": "green", "Approve with dispute": "yellow", "Hold": "red", "No invoice": "red" };
const REC_RANK = { "Hold": 0, "No invoice": 1, "Approve with dispute": 2, "Approve": 3 };
const GROUP = { math: "Sums on the invoice", price: "Prices", quantity: "Quantities", reconciliation: "SIMs and client billing", data: "Missing data" };
const recBadge = r => el("span", { class: `tag ${REC[r] || ""}`, text: r });
const initials = n => supName(n).replace(/-/g, " ").replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
const face = name => el("span", { class: "face" + (name === "(no customer)" ? " grey" : ""), "aria-hidden": "true" }, initials(name));
const nameCell = (name, sub, on, extra) => el("div", { class: "name" }, face(name), el("div", {}, on ? button("link", supName(name), on) : supName(name), extra ? " " : null, extra, sub ? el("div", { class: "facts" }, sub) : null));
const followUp = (period, name) => "/follow-up/" + encodeURIComponent(period) + "/" + encodeURIComponent(name);
const followLink = (x, cls = "more") => x && x.follow_up_page ? el("a", { class: cls, href: followUp(STATE.snapshot.period, x.name), target: "_blank", rel: "noopener", "aria-label": `Follow-up page of ${x.name}`, text: "Follow-up" }) : null;
const supplierOf = name => (STATE.snapshot.suppliers || []).find(s => s.name === name) || null;

// ---------- pages: the address keeps the page, so reload and Back work ----------
const pageOf = () => { const h = location.hash.slice(1); return !DIRECTOR && PAGES[h] && !(SITE && h === "agents") ? h : "overview"; };
const openTab = name => { if (pageOf() === name) selectTab(name); else location.hash = name; };
function selectTab(name) {
  const S = STATE && STATE.snapshot, moved = name !== currentTab;
  if (!S && !DIRECTOR) name = "agents";
  currentTab = name;
  for (const b of document.querySelectorAll("[data-tab]")) b.dataset.tab === name ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  for (const p of document.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== name || (!S && name !== "agents");
  if (!DIRECTOR) $("title").textContent = PAGES[name];
  $("filterbar").hidden = $("period").hidden = !S || name === "agents";
  $("month").hidden = name !== "overview"; $("kpi").hidden = name === "overview";      // the overview shows the same figures large
  $("apart").hidden = name !== "overview" || !$("apart").firstChild;
  for (const f of FILTERS) $("f-" + f).hidden = DIRECTOR || (name === "check" && !chosen[f]);      // the checks have their own filters
  $("completeness").hidden = $("meta").hidden = $("calc").hidden = !S || name === "agents";
  $("sum").hidden = !S || name === "check" || name === "agents";
  $("lede").textContent = lede(name); $("lede").hidden = !$("lede").textContent;
  if (moved) scrollTo(0, 0);
  if (name === "agents" && STATE) pollStatus();
}
addEventListener("hashchange", () => { if (location.hash !== "#page") selectTab(pageOf()); });
$("skip").addEventListener("click", e => { e.preventDefault(); $("page").focus(); });
function lede(name) {
  if (DIRECTOR || !STATE || name === "overview") return "";
  if (name === "agents") return "The programs that read the invoices, calculate the month and write the files. Run them again after new files arrive.";
  if (!STATE.snapshot) return "";
  const V = STATE.view, low = R => { const n = R.filter(r => r.difference < 0).length; return n ? ` ${count(n)} of ${count(R.length)} cost more than they bring.` : ""; };
  if (name === "suppliers") return "What each supplier charged, what customers were billed for its SIMs, and what is left. Click a name for the details.";
  if (name === "customers") return "What each customer was billed, what its SIMs cost, and what is left." + low(V.customers || []) + " Click a name for the details.";
  if (name === "products") return "What each plan brings, what its SIMs cost, and what is left." + low(V.products || []) + " Click a name for the details.";
  const F = (STATE.snapshot.findings || []).filter(f => !chosen.supplier || f.operator === chosen.supplier), n = F.filter(f => hasStatus(f, "unhandled")).length;
  return !F.length ? "The checks found nothing on the invoices of this month." : `What the checks found on the supplier invoices. ${n ? `${plural(n, "point")} still ${n === 1 ? "waits" : "wait"} for you: read what to do${SITE ? "" : ", then set your status"}.` : "Every point is handled."}`;
}
// the menu closes after a choice
const menu = $("menu"), closeMenu = () => { if (menu.matches(":popover-open")) menu.hidePopover(); };
menu.addEventListener("click", e => { if (e.target.closest("a, button")) closeMenu(); });
document.addEventListener("click", e => { const a = e.target.closest("[data-goto]"); if (a) openTab(a.dataset.goto); });
// a group of buttons where one is pressed; `on` runs after a click
function segment(box, items, value, on) {
  box.replaceChildren(...items.map(([v, label, n]) => { const b = el("button", { type: "button", "data-v": v, "aria-pressed": String(v === value) }, label, n === undefined ? null : el("b", { text: n })); return b; }));
  box.onclick = e => { const b = e.target.closest("button"); if (!b) return; on(b.dataset.v); box.querySelector(`[data-v="${b.dataset.v}"]`)?.focus(); };
}

// ---------- load ----------
let loadNo = 0;
async function load(period) {
  const mine = ++loadNo, q = new URLSearchParams();
  if (period) q.set("period", period);
  for (const k of FILTERS) if (chosen[k]) q.set(k, chosen[k]);
  document.body.setAttribute("aria-busy", "true");
  try {
    const r = SITE ? { ok: true } : await fetch("/api/dashboard?" + q, { cache: "no-store" });
    const j = SITE ? SITE.dashboard(period, chosen) : await r.json();
    if (mine !== loadNo) return;                 // a newer choice is already on its way
    if (!r.ok) throw new Error(j.error || r.status);
    STATE = j;
    const N = j.snapshot || {};
    for (const f of [...(N.findings || []), ...(N.resolved_findings || [])]) { f.description = words(f.description); f.suggested_action = words(f.suggested_action); }
    for (const x of N.suppliers || []) x.reasons = (x.reasons || []).map(words);
    render();
  } catch (e) {
    if (mine === loadNo) $("meta").textContent = "Not loaded: " + e.message;
  } finally {
    if (mine === loadNo) document.body.removeAttribute("aria-busy");
  }
}
function setFilter(field, value) { chosen[field] = value; load($("period").value || null); }
for (const k of FILTERS) $("f-" + k).addEventListener("change", e => setFilter(k, e.target.value));
$("f-clear").addEventListener("click", () => { for (const k of FILTERS) chosen[k] = ""; load($("period").value || null); });
function renderFilters(V) {
  const all = { supplier: "All suppliers", customer: "All customers", product: "All products" };
  for (const k of FILTERS) {
    chosen[k] = V.selected[k];                   // the server drops a value this month does not have
    const s = $("f-" + k);
    s.replaceChildren(el("option", { value: "", text: all[k] }), ...V.options[k].map(o =>
      el("option", { value: o.value, text: `${k === "supplier" ? supName(o.value) : o.value} · ${o.sims}` })));
    s.value = chosen[k]; s.classList.toggle("on", !!chosen[k]);
  }
  $("f-clear").hidden = !FILTERS.some(k => chosen[k]);
}
function render() {
  const S = STATE.snapshot, V = STATE.view;
  $("no-data").hidden = !!S;
  renderAgents();
  if (S) {
    const sel = $("period");
    sel.replaceChildren(...[...S.periods].reverse().map(p => el("option", { value: p, text: monthName(p) })));
    sel.value = S.period;
    const partial = /PARTIAL/.test(S.completeness);
    $("completeness").textContent = partial ? "Incomplete month" : /BASELINE/.test(S.completeness) ? "" : upper(S.completeness.toLowerCase());
    $("completeness").className = "tag" + (partial ? " yellow" : "");
    $("meta").textContent = V.previous_period ? `Compared with ${monthName(V.previous_period)}` : "";
    $("calc").textContent = `Updated ${when(S.generated_at)}` + (SITE ? `, copy of ${SITE.published}` : "");
    renderFilters(V); renderSum(V); renderNotes(V); renderSuppliers(S); issShown = null; renderIssues();
    renderCustomers(); renderProducts(); renderSupplierPage(V); renderOverview(S, V);
  }
  selectTab(pageOf());
}

// ---------- received − paid = earned ----------
// the change of the amount that is shown: with a known result, both months count only the SIMs with both amounts
function change(r, key) {
  if (key === "difference" || none(r.difference) || !r.prev) return r.delta ? r.delta[key] : null;
  const a = r["known_" + key], b = r.prev["known_" + key];
  return none(a) || none(b) ? null : a - b;
}
function renderSum(V) {
  const t = V.total, D = t.difference, K = none(D) ? t.received : t.known_received, P = none(D) ? t.paid : t.known_paid;
  const before = V.previous_period ? " vs " + monthName(V.previous_period).slice(0, 3) : "";
  const vs = (key, f, good) => { const v = change(t, key); return V.previous_period && !none(v) ? el("p", { class: "delta" }, deltaSpan(v, f, good), el("span", { class: "vs", text: before })) : null; };
  const value = v => none(v) ? "Unknown" : amt(v), stat = (label, v, delta, cls = "") => el("div", { class: "stat " + cls }, el("span", { text: label }), el("b", {}, v), delta);
  const profit = () => vs("difference", cash), margin = none(t.margin_pct) ? null : vs("margin_pp", v => pp(v) + " pp"), lost = D < 0 ? " loss" : "";
  // the pages with a table: four small tiles
  $("kpi").replaceChildren(stat("Gross Profit", value(D), profit(), "lead" + lost), stat("Revenue", value(K), vs("received", cash)), stat("COGS", value(P), vs("paid", cash, false)), stat("Margin", pct(t.margin_pct), margin));
  // the overview: the result large, in words, and how every 100 shekels are shared
  const share = !none(D) && K > 0 && P >= 0 && P <= K ? Math.round(P / K * 100) : null;
  $("hero").className = "hero" + lost;
  $("hero").replaceChildren(el("span", { text: "Gross Profit" }), el("b", { class: "big" }, value(D)), el("div", { class: "hero-line" }, none(t.margin_pct) ? null : el("span", { class: "tag", text: `${pct(t.margin_pct)} margin` }), profit()),
    el("div", { class: "hero-end" }, el("p", {}, ...nums(story(V, share))), share === null ? null : el("div", { class: "share", "aria-hidden": "true" }, el("span", { style: `flex:${share} 0 0`, text: share > 22 ? `COGS ${share}%` : "" }), el("span", { style: `flex:${100 - share} 0 0` }, share < 72 ? el("em", { text: "Gross Profit" }) : null, share < 90 ? `${100 - share}%` : ""))));
  const sign = (icon, cls) => el("span", { class: "face" + cls, "aria-hidden": "true" }, el("i", { class: "i", style: `--i:url(assets/${icon}.svg)` }));
  $("rev").replaceChildren(sign("nav-customers", " ink"), stat("Revenue", value(K), vs("received", cash) || el("p", { class: "delta", text: "billed to customers" })));
  $("cost").replaceChildren(sign("nav-suppliers", ""), stat("COGS", value(P), vs("paid", cash, false) || el("p", { class: "delta", text: "charged by suppliers" })));
  const n = V.unknown_received_sims;
  $("apart").replaceChildren(...(!none(D) && V.unknown_received > 0 ? [el("b", {}, "Not counted: ", el("span", { class: "num", text: cash(V.unknown_received) })), ` billed ${n ? `for ${plural(n, "SIM")} ` : ""}has no supplier cost, so its Gross Profit is unknown.`] : []));
}
// text in which an amount never breaks after its minus
const nums = text => text.split(/([−+-]?₪[\d,.]*\d)/).map((t, i) => i % 2 ? el("span", { class: "num", text: t }) : t);
// what is behind the result, in one or two sentences from the month's own numbers
function story(V, share) {
  const t = V.total, D = t.difference, K = t.known_received, P = t.known_paid, live = V.suppliers.filter(r => !r.gone && !none(r.difference)), prev = V.previous_period ? monthName(V.previous_period).split(" ")[0] : "";
  const d = prev && t.delta ? t.delta.difference : null;
  if (none(D)) return `Not known yet. Revenue is ${none(t.received) ? "unknown" : cash(t.received)}, COGS ${none(t.paid) ? "unknown" : cash(t.paid)}.` + (V.missing.length ? ` Amounts are missing for ${V.missing.map(supName).join(", ")}.` : "");
  if (!none(d) && Math.abs(d) >= .5) {      // against the previous month, and the supplier behind most of the change
    const why = live.filter(r => r.delta && !none(r.delta.difference) && r.delta.difference * d > 0).sort((a, b) => Math.abs(b.delta.difference) - Math.abs(a.delta.difference))[0];
    const same = V.missing.length || V.suppliers.some(r => r.gone && r.prev && !none(r.prev.difference));      // the change covers only the suppliers known in both months
    return `${whole(Math.abs(d))} ${d > 0 ? "more" : "less"} than ${same ? "the same suppliers gave in" : "in"} ${prev}`
      + (why && live.length > 1 ? `${Math.abs(why.delta.difference) > Math.abs(d) / 2 ? ", mostly because of" : "; the largest change is"} ${supName(why.name)} (${cash(why.delta.difference, true)}).` : ".");
  }
  if (P > K) return `Suppliers cost more than they bring: customers were billed ${whole(K)}, suppliers charged ${whole(P)}.`;
  return share === null ? "" : `Of every ₪100 billed to customers, ₪${share} goes to ${plural(live.filter(r => r.known_paid > 0).length, "supplier")} and ₪${100 - share} stays with us.`;
}
function renderNotes(V) {
  const notes = [], noCost = [], noBilling = [];
  for (const n of V.missing) { const r = V.suppliers.find(x => x.name === n); (r && !none(r.paid) && none(r.received) ? noBilling : noCost).push(n); }
  if (noCost.length) notes.push(`Incomplete month: there is no usable invoice from ${noCost.join(", ")}.`);
  if (noBilling.length) notes.push(`Incomplete month: there is no customer billing for ${noBilling.join(", ")}.`);
  if (none(V.total.difference) && !V.missing.length && V.unknown_received) notes.push("Gross Profit is unknown: these SIMs have no supplier cost to compare with.");
  if (V.unbilled_paid) notes.push(`${cash(V.unbilled_paid)} was paid for SIMs with no customer billing: not in Gross Profit.`);
  if (V.by_sim && V.covered.length) notes.push("With a customer or product chosen, supplier charges that are not tied to a SIM are not included.");
  $("notes").textContent = notes.join(" "); $("notes").hidden = !notes.length;
}

// ---------- money bars and the results per SIM ----------
const COLOR = { Paid: "var(--cogs)", Earned: "var(--profit)", Lost: "var(--loss)", Unknown: "var(--unknown)" };
const KIND = { Paid: "COGS", Earned: "Gross Profit", Lost: "Loss", Unknown: "Revenue, cost unknown" };
// received = paid + earned; at a loss the bar is what was paid, and its red end is what the customers did not cover
function parts(r) {
  const some = list => list.filter(x => x[1] > 0), D = r.difference, unknown = ["Unknown", r.unknown_received];
  if (none(D)) return some([["Paid", r.paid], ["Unknown", r.received]]);
  const K = r.known_received, P = r.known_paid;
  if (K < 0 || P < 0) return some([unknown]);          // credits above the billing are no parts of a whole
  return some([["Paid", Math.min(K, P)], D < 0 ? ["Lost", -D] : ["Earned", D], unknown]);
}
const size = ps => ps.reduce((n, x) => n + x[1], 0);
// `max`: the amount of a full-width bar, so the rows of one list can be compared; 0: this bar is the whole
const bar = (ps, max = 0) => el("div", { class: "track", "aria-hidden": "true", style: max ? `width:${Math.max(.5, size(ps) / max * 100).toFixed(2)}%` : "" },
  ...ps.map(([k, v]) => el("i", { class: k === "Unknown" ? "stripes" : "", title: `${KIND[k]}: ${cash(v)}`, style: `flex:${(v / size(ps) * 100).toFixed(3)} 0 0;--c:${COLOR[k]}` })));
function facts(r, sims = true) {
  const out = [];
  if (sims && !none(r.sims)) out.push(plural(r.sims, "SIM"));
  if (!none(r.difference)) out.push(`revenue ${cash(r.known_received)}`, `COGS ${cash(r.known_paid)}`);
  if (r.unknown_received) out.push(`${cash(r.unknown_received)} revenue, cost unknown`);
  if (r.unbilled_paid) out.push(`${cash(r.unbilled_paid)} COGS, not billed`);
  return out.join(" · ");
}
const inTable = r => none(r.difference) ? [] : parts(r).filter(x => x[0] !== "Unknown");      // only what the columns beside the bar show
const NEW = r => r.new ? el("span", { class: "tag green", text: "New" }) : r.gone ? el("span", { class: "tag", text: "Gone" }) : null;
// one line per customer, product or month: name, result, bar, amounts
function moneyRows(ul, rows, look = () => ({})) {
  const P = rows.map(r => r.no_bar ? [] : parts(r)), max = Math.max(...P.map(size), 0);
  ul.replaceChildren(...(rows.length ? rows.map((r, i) => { const { label = r.name, note = facts(r), on = null } = look(r);
    return el("li", {}, el("div", { class: "row" }, el("span", {}, on ? button("link", label, on) : label), el("span", { class: "sum" + (r.difference < 0 ? " neg" : "") }, none(r.difference) ? "Unknown" : amt(r.difference)),
      el("span", { class: "pct", text: none(r.margin_pct) ? "" : pct(r.margin_pct) }), el("div", { class: "run" }, P[i].length ? bar(P[i], max) : null), el("span", { class: "facts", text: note }))); }) : [el("li", { class: "muted", text: "No amounts for this month" })]));
}
function simParts(t) {
  const profit = t.profit_sims || 0, loss = t.loss_sims || 0, unknown = t.unknown_sims || 0, even = Math.max(0, t.sims - profit - loss - unknown);
  return [{ label: "In profit", value: profit, color: "var(--cogs)", hint: profit ? cash(t.profit_amount) : "" },
    { label: "At a loss", value: loss, color: "var(--loss)", hint: loss ? cash(t.loss_amount) : "" },
    ...(even ? [{ label: "Break even", value: even, color: "var(--even)", hint: "" }] : []),
    { label: "Unknown", value: unknown, color: "var(--unknown)", hint: unknown ? "no cost or no revenue" : "" }];
}
// how many SIMs give how much
function simResults(t) {
  if (none(t.unknown_sims)) return [el("p", { class: "muted", text: "Profit and loss per SIM are not calculated for this month." })];
  const ps = simParts(t).filter(x => x.value || x.label !== "Unknown"), sum = size(ps.map(x => [0, x.value]));
  if (!sum) return [el("p", { class: "muted", text: "No SIMs" })];
  const line = el("div", { class: "track", "aria-hidden": "true" }, ...ps.filter(x => x.value).map(x => el("i", { title: `${x.label}: ${count(x.value)}`, style: `flex:${(x.value / sum * 100).toFixed(3)} 0 0;--c:${x.color}` })));
  return [line, el("ul", { class: "legend" }, ...ps.map(x => el("li", {}, el("i", { class: "dot", style: "--c:" + x.color }), el("span", { text: x.label }), el("small", { text: x.hint }), el("b", { text: count(x.value) }))))];
}
// ---------- suppliers: the decision, the money and what is wrong ----------
const lossOf = (r, x) => r && !none(r.loss_sims) ? { count: r.loss_sims, amount: r.loss_amount } : x && !STATE.view.by_sim ? { count: x.loss.count, amount: -Math.abs(x.loss.amount) } : null;
// the suppliers of the month and those that only have a check result, the ones that need a decision first
function supplierRows(S, V) {
  const X = (S.suppliers || []).filter(x => !chosen.supplier || x.name === chosen.supplier), R = V.suppliers.filter(r => !r.gone);
  const names = [...new Set([...R.map(r => r.name), ...(V.by_sim ? [] : X.map(x => x.name))])];
  return names.map(name => ({ name, r: R.find(r => r.name === name) || null, x: supplierOf(name) }))
    .sort((a, b) => (REC_RANK[a.x?.recommendation] ?? 9) - (REC_RANK[b.x?.recommendation] ?? 9) || ((b.r || {}).received || 0) - ((a.r || {}).received || 0));
}
const NO_MONEY = { sims: null, difference: null, paid: null, received: null };
// what is wrong with a supplier this month, the worst first
function openItems(r, x) {
  const out = [], loss = lossOf(r, x), whole = !STATE.view.by_sim, add = (n, text, c) => { if (n) out.push(item(text, c)); };
  if (x) {
    add(x.disputes, `${plural(x.disputes, "item")} to raise, credit ${cash(x.credit)}`, "var(--loss)");
    if (!x.disputes) add(x.confirmed, plural(x.confirmed, "confirmed error"), "var(--loss)");
    if (loss) add(loss.count, `${plural(loss.count, "SIM")} at a loss, ${cash(loss.amount)}`, "var(--loss)");
    if (whole && x.unassigned.checked === false) add(1, "SIMs without billing not checked", "#f59e0b");
    if (whole) add(x.unassigned.count, `${plural(x.unassigned.count, "SIM")} not billed` + (x.unassigned.unknown >= x.unassigned.count ? "" : `, ${cash(x.unassigned.cost)}`), "#f59e0b");
    add(x.review, `${plural(x.review, "finding")} to check`, "var(--unknown)");
  } else if (r && r.received) add(1, "Find the supplier and its invoice", "#f59e0b");
  return out;
}
const decision = (x, m) => x ? recBadge(x.recommendation) : m && m.received ? el("span", { class: "tag yellow", text: "Cost missing" }) : null;
const why = x => x && x.recommendation !== "Approve" && (x.reasons || []).length ? el("div", { class: "facts why", text: upper(x.reasons.join("; ")) }) : null;
// a line of "what to look at"
const item = (text, c) => el("li", { style: "--c:" + c }, el("span", {}, ...nums(text)));
const fine = () => el("span", { class: "muted small", text: "Nothing" });
const supState = { key: "", dir: 1 };
const sumOf = (rows, k) => rows.reduce((n, r) => n + (r[k] || 0), 0);
const totalOf = rows => { const K = sumOf(rows, "known_received"), P = sumOf(rows, "known_paid"); return { sims: sumOf(rows, "sims"), known_received: K, known_paid: P, difference: K - P, margin_pct: K > 0 ? (K - P) / K * 100 : null }; };
const strongTd = v => { const c = cashTd(v); if (v < 0) c.classList.add("neg"); return c; };
function supplierTable(target, redraw) {
  const V = STATE.view, all = supplierRows(STATE.snapshot, V).map(o => { const m = o.r || NO_MONEY, known = !none(m.difference); return { ...o, m, rev: known ? m.known_received : m.received, cogs: known ? m.known_paid : m.paid }; }), rows = all.filter(o => !none(o.m.difference)), rest = all.filter(o => none(o.m.difference));
  const t = totalOf(rows.map(o => o.m)), prev = V.previous_period, delta = m => prev && m.delta && !none(m.delta.difference) ? el("div", { class: "facts" }, deltaSpan(m.delta.difference, cash)) : null;
  const add = (c, extra) => { if (extra) c.append(extra); return c; };
  table($(target), [
    { key: "name", label: "Supplier", l: true, row: true, cell: o => el("th", { scope: "row" }, nameCell(o.name, [none(o.m.sims) ? "" : plural(o.m.sims, "SIM"), rows.length && none(o.m.difference) ? "not in the total" : ""].filter(Boolean).join(", "), () => openSupplier(o.name), NEW(o.m))) },
    { key: "rev", label: "Revenue", cell: o => cashTd(o.rev) },
    { key: "cogs", label: "COGS", cell: o => cashTd(o.cogs) },
    { key: "m.difference", label: "Gross Profit", cell: o => add(resultTd(o.m), delta(o.m)) },
    { key: "m.margin_pct", label: "Margin", cell: o => marginTd(o.m) },
    { key: "x.recommendation", label: "Invoice", l: true, cell: o => el("td", { class: "l full" }, decision(o.x, o.m), why(o.x), !o.x || !o.x.follow_up_page ? null : el("div", {}, followLink(o.x))) },
    { label: "What to look at", l: true, sort: false, cell: o => { const li = openItems(o.r, o.x); return el("td", { class: "l full" }, li.length ? el("ul", { class: "marks" }, ...li) : fine()); } },
  ], rows, supState, redraw, { rest, foot: rows.length ? [["sums", el("th", { scope: "row" }, "Total", el("div", { class: "facts", text: plural(t.sims, "SIM") })), strongTd(t.known_received), strongTd(t.known_paid), add(strongTd(t.difference), delta(V.total)), marginTd(t), el("td", { class: "l none-here" }), el("td", { class: "l none-here" })]] : [] });
}
const lines = rows => el("dl", { class: "pairs" }, ...rows.filter(Boolean).map(([k, v, cls = ""]) => el("div", {}, el("dt", { text: k }), el("dd", { class: cls }, v))));
const unassignedText = u => u.checked === false ? "not checked: no customer billing" : u.count && u.unknown >= u.count ? `${count(u.count)}, cost unknown` : u.count ? `${cash(u.cost)} · ${u.count}` + (u.unknown ? ` (cost of ${u.unknown} unknown)` : "") : "0";
function renderSupplierPage(V) {
  supplierTable("ops", () => renderSupplierPage(STATE.view));
  const gone = V.suppliers.filter(r => r.gone);
  $("op-note").textContent = (V.by_sim ? "Only the SIMs of the chosen customer or product. "
    : "COGS is the whole invoice, including charges that are not tied to a SIM; profit and loss are per SIM, so they do not add up to Gross Profit.")
    + (gone.length ? ` Gone since ${V.previous_period}: ${gone.map(r => supName(r.name)).join(", ")}.` : "");
}

// ---------- to do ----------
function goTo(tab, set = {}) {
  return () => { for (const [k, v] of Object.entries(set)) if (k === "status") issStatus = v; else $(k).value = v; renderIssues(); renderCustomers(); openTab(tab); };
}
// a finding that nobody handled becomes a task: [kind, what to do for `n` findings of supplier `o`, why; without it the text of the finding]
const TASK = {
  SUSPICIOUS_CONTENT: ["Invoices", (n, o) => `Verify the payment details on the ${o} invoice`], NEGATIVE_MARGIN: ["Pricing", (n, o) => `Find out why ${o} costs more than it brings`],
  DUPLICATE: ["Invoices", (n, o, F) => F[0].sim ? `Check ${plural(n, "SIM")} charged twice by ${o}` : `Check the duplicate invoice of ${o}`], MISSING_INVOICE: ["Invoices", (n, o) => `Get the invoice from ${o}`], ARITHMETIC_ERROR: ["Invoices", (n, o) => `Correct the totals of the ${o} invoice`],
  QUANTITY_MISMATCH: ["Invoices", (n, o) => `Explain the difference in the ${o} invoice`, "The per-SIM total does not match the invoice."], NEW_CHARGE: ["Invoices", (n, o) => `Confirm ${plural(n, "new charge")} from ${o}`],
  FX_ISSUE: ["Invoices", (n, o) => `Check the exchange rate of ${o}`], PERIOD_OVERLAP: ["Invoices", (n, o) => `Check the overlapping periods of ${o}`], VOLUME_CHANGE: ["Invoices", (n, o) => `Check the changed quantity from ${o}`],
  PRICE_MISMATCH: ["Pricing", (n, o, F) => `${F.some(f => f.invoiced > f.expected) ? "Dispute" : "Check"} the price on the ${o} invoice`], PRICE_CHANGE: ["Pricing", (n, o) => `Check the price change of ${o}`],
  UNBILLED_SIMS: ["Billing", (n, o) => `Bill or cancel the SIMs of ${o}`],
  IDLE_SIMS: ["Billing", (n, o) => `Cancel or explain the idle SIMs of ${o}`], UNUSUAL_USAGE: ["Billing", (n, o) => `Check the unusual usage on ${plural(n, "SIM")} of ${o}`],
};
function attention(S, V) {
  const out = [], covered = new Set(), add = (urgent, kind, who, msg, sum, on) => out.push({ urgent, kind, who, msg, sum, on });
  const X = (S.suppliers || []).filter(x => !chosen.supplier || x.name === chosen.supplier), sum = (a, f) => a.reduce((n, x) => n + (f(x) || 0), 0);
  const by = (rows, f) => rows.filter(f).map(x => `${supName(x.name)} ${f(x)}`).join(", ");
  if (!V.by_sim) for (const x of [...X].sort((a, b) => (REC_RANK[a.recommendation] ?? 9) - (REC_RANK[b.recommendation] ?? 9))) {      // a decision is per whole supplier
    const text = upper((x.reasons || []).join("; ")), open = () => openSupplier(x.name), credit = x.credit > 0 ? x.credit : null;
    if (x.recommendation === "Hold") add(true, "Invoices", `Do not pay ${x.name} yet`, text, credit, open);
    else if (x.recommendation === "No invoice") { add(true, "Invoices", `Get the invoice from ${x.name}`, text || "There is no usable invoice for this month.", null, open); covered.add("MISSING_INVOICE " + x.name); }
    else if (x.recommendation !== "Approve") add(false, "Invoices", `Dispute the invoice of ${x.name}`, text, credit, open);
  }
  const noRows = none(V.total.loss_sims), loss = noRows ? V.by_sim ? 0 : sum(X, x => x.loss.count) : V.total.loss_sims;      // no per-SIM file: the counts saved with the check
  if (loss) add(true, "Pricing", `Fix the price of ${plural(loss, "loss-making SIM")}`, "The customer pays less than the supplier charges: " + (noRows ? by(X, x => x.loss.count) : by(V.suppliers, x => x.loss_sims)) + ".",
    noRows ? -sum(X, x => Math.abs(x.loss.amount)) : V.total.loss_amount, V.customers ? goTo("customers", { "cust-f": "losssims", "cust-q": "" }) : goTo("suppliers"));
  const un = V.by_sim ? 0 : sum(X, x => x.unassigned.count), noCost = sum(X, x => x.unassigned.unknown);      // counted per whole supplier
  if (un) { add(true, "Billing", `Bill or cancel ${plural(un, "SIM")}`, "Paid to the supplier, but no customer is billed: " + by(X, x => x.unassigned.count) + "." + (noCost ? ` The cost of ${noCost} of them is unknown.` : ""),
    noCost >= un ? null : sum(X, x => x.unassigned.cost), goTo("check", { "iss-group": "reconciliation", status: "", "iss-sup": "" })); X.forEach(x => covered.add("UNBILLED_SIMS " + x.name)); }
  if (V.unknown_received) { const n = V.unknown_received_sims; add(false, "Invoices", n ? `Add the supplier cost of ${plural(n, "SIM")}` : "Add the missing supplier costs", "Customers paid, but the supplier invoice is missing or shows no cost per SIM, so Gross Profit is unknown.", V.unknown_received, goTo("suppliers")); }
  const left = DIRECTOR ? [] : (S.findings || []).filter(f => (!chosen.supplier || f.operator === chosen.supplier) && hasStatus(f, "unhandled"));
  if (V.by_sim) { if (left.length) add(false, "Invoices", `Go through ${plural(left.length, "finding")}`, "They are about whole supplier invoices and have no status from you yet.", null, goTo("check", { status: "unhandled", "iss-group": "", "iss-sup": "" })); return out; }
  const same = new Map(); for (const f of left) { const k = f.type + " " + f.operator, g = `${k} ${f.group} ${f.sim ? "sim" : ""}`; if (!covered.has(k) && f.type !== "NO_CONTRACT_RATE") same.set(g, [...(same.get(g) || []), f]); }
  for (const F of [...same.values()].sort((a, b) => Math.min(...a.map(f => SEV_RANK[f.severity] ?? 9)) - Math.min(...b.map(f => SEV_RANK[f.severity] ?? 9)))) {
    const f = F[0], [kind, title, text] = TASK[f.type] || ["Invoices", (n, o) => `${upper(f.type.replaceAll("_", " ").toLowerCase())}: ${o}`];
    add(["critical", "high"].includes(f.severity), kind, title(F.length, supName(f.operator), F), text || (F.length > 1 ? "For example: " : "") + f.description, sum(F, x => x.amount_at_stake) || null,
      F.length > 1 ? goTo("check", { status: "unhandled", "iss-group": f.group, "iss-sup": f.operator }) : () => openFinding(f.id));
  }
  return out;
}
let todoAll = false;
const TASK_ICON = { Invoices: "nav-file", Pricing: "nav-summary", Billing: "nav-customers" };
// first of the urgent ones: an invoice that must not be paid or is missing, and a task whose amount is unknown (unknown is not small)
const first = x => x.who.startsWith("Do not pay") || none(x.sum);
function renderTodo() {
  const list = attention(STATE.snapshot, STATE.view).sort((a, b) => b.urgent - a.urgent || b.urgent * (first(b) - first(a)) || Math.abs(b.sum || 0) - Math.abs(a.sum || 0)), MAX = Math.max(4, list.filter(x => x.urgent).length);      // an urgent task is never behind the button
  $("todo-note").textContent = list.length ? plural(list.length, "item") : "";
  $("todo").replaceChildren(...(list.length ? (todoAll ? list : list.slice(0, MAX)).map(x => el("li", {}, el("span", { class: "face " + (x.urgent ? "red" : "grey"), "aria-hidden": "true" }, el("i", { class: "i", style: `--i:url(assets/${TASK_ICON[x.kind]}.svg)` })),
      el("div", {}, DIRECTOR ? el("strong", { text: x.who }) : button("all", x.who, x.on), x.urgent ? " " : null, x.urgent ? el("span", { class: "tag red", text: "Urgent" }) : null, el("p", { text: x.msg })), none(x.sum) ? null : el("span", { class: "sum" }, amt(x.sum))))
    : [el("li", { class: "none", text: STATE.view.by_sim ? "Nothing to do for this selection." : "Nothing to do for this month." })]));
  $("todo-foot").hidden = list.length <= MAX; $("todo-all").textContent = todoAll ? "Show the first only" : `Show ${list.length - MAX} more`;
}
$("todo-all").addEventListener("click", () => { todoAll = !todoAll; renderTodo(); });

// ---------- overview and director summary ----------
let byWhat = "customers";
// the chosen month has the same figures here as in the blue tile; the other months as their reports have them
const months = V => V.trend.map(r => ({ ...r, name: r.period, known_received: r.received, known_paid: r.paid, ...(r.period === V.period && !none(V.total.difference) ? { ...V.total, unknown_received: V.unknown_received } : {}) }));
function renderOverview(S, V) {
  const O = supplierRows(S, V), pay = V.by_sim ? [] : O.filter(o => o.x && o.x.recommendation === "Approve" && !none(o.r && o.r.paid));
  $("to-pay").hidden = !pay.length; $("to-pay").replaceChildren("Recommended to pay ", amt(pay.reduce((n, o) => n + o.r.paid, 0)), " excl. VAT");
  $("sup-cards").replaceChildren(...(O.length ? O.map(({ name, r, x }) => { const m = r || NO_MONEY, known = !none(m.difference), ps = r ? parts(m) : [];
    return el("li", {}, el("div", { class: "up" }, face(name), decision(x, m)), DIRECTOR ? el("strong", { text: supName(name) }) : button("all", supName(name), () => openSupplier(name)),
      el("span", { class: "sum" + (m.difference < 0 ? " neg" : "") }, known ? amt(m.difference) : "Unknown"), V.previous_period && m.delta && !none(m.delta.difference) ? el("p", { class: "delta" }, deltaSpan(m.delta.difference, cash), " vs " + monthName(V.previous_period).slice(0, 3)) : null,
      DIRECTOR ? why(x) : null, DIRECTOR ? followLink(x) : null,
      el("div", { class: "end" }, ps.length ? bar(ps) : null, el("div", { class: "facts" }, el("span", { text: known ? `${pct(m.margin_pct)} margin` : none(m.received) ? "No amounts" : `${cash(m.received)} billed` }), none(m.sims) ? null : el("span", { text: plural(m.sims, "SIM") })))); })
    : [el("li", { class: "muted", text: "No suppliers in this month." })]));
  renderTodo(); renderBest();
  $("trend-block").hidden = V.trend.length < 2;       // one month is not a trend
  const T = months(V).reverse(), max = Math.max(...T.map(r => none(r.difference) ? 0 : size(inTable(r))), 0);
  table($("trend"), [
    { label: "Month", l: true, row: true, sort: false, cell: r => el("th", { scope: "row" }, monthName(r.period), /PARTIAL/.test(r.completeness || "") ? " " : null, /PARTIAL/.test(r.completeness || "") ? el("span", { class: "tag yellow", text: "Incomplete" }) : null,
      el("div", { class: "facts", text: [none(r.difference) && (none(r.received) && !r.unknown_received ? "No customer billing" : none(r.paid) && "A supplier invoice is missing"),
        r.unknown_received && `Cost unknown for ${cash(r.unknown_received)} of revenue`].filter(Boolean).join(" · ") })) },
    { label: "COGS and Gross Profit", l: true, wide: true, sort: false, cell: r => none(r.difference) ? el("td", { class: "l wide" }) : barTd(r, max) },
    { label: "Revenue", sort: false, cell: r => cashTd(none(r.difference) ? r.received : r.known_received) }, { label: "COGS", sort: false, cell: r => cashTd(none(r.difference) ? r.paid : r.known_paid) }, { label: "Gross Profit", sort: false, cell: resultTd }, { label: "Margin", sort: false, cell: r => marginTd(r) },
  ], T, {}, () => {});
}
// the customers or products with the highest Gross Profit; a bar is the revenue, all bars on one scale
function renderBest() {
  const V = STATE.view, kind = byWhat.slice(0, -1), all = (V[byWhat] || []).filter(r => !r.gone), rank = all.filter(r => !none(r.difference)).sort((a, b) => b.difference - a.difference), n = Math.min(5, DIRECTOR ? Math.ceil(rank.length / 2) : 5);
  const top = rank.slice(0, n), low = DIRECTOR ? rank.slice(n).slice(-5).reverse() : [], P = new Map([...top, ...low].map(r => [r, parts(r)])), max = Math.max(...[...P.values()].map(size), 0);      // no name in both lists of the director
  const line = r => el("li", { title: facts(r) }, DIRECTOR ? el("span", { class: "who", text: r.name }) : button("who all", r.name, () => openRow(kind, r)), el("span", { class: "sum" + (r.difference < 0 ? " neg" : "") }, amt(r.difference), el("small", { text: pct(r.margin_pct) })), el("div", { class: "run" }, P.get(r).length ? bar(P.get(r), max) : null));
  $("people").hidden = V.customers === null;
  $("best").replaceChildren(...(top.length ? top.map(line) : [el("li", { class: "none", text: "Gross Profit is unknown for this selection." })]));
  $("low").replaceChildren(...low.map(line)); $("low").hidden = $("low-head").hidden = !low.length;
  const has = k => [...P.values()].some(ps => ps.some(x => x[0] === k)); $("key-loss").hidden = !has("Lost"); $("key-unknown").hidden = !has("Unknown");
  $("by-all").textContent = `All ${count(all.length)} ${byWhat}`; $("by-all").dataset.goto = byWhat;
  segment($("by"), [["customers", "Customers"], ["products", "Products"]], byWhat, v => { byWhat = v; renderBest(); });
}

// ---------- side sheet ----------
const sheet = $("sheet");
function openSheet({ title, side = [], tabs, tab = 0, back = null }) {
  $("sheet-title").textContent = title;
  $("sheet-badge").replaceChildren(...side.filter(Boolean));
  $("sheet-back").hidden = !back; $("sheet-back").onclick = back;
  $("sheet-upd").textContent = STATE && STATE.snapshot ? monthName(STATE.snapshot.period) : "";
  const show = i => {
    $("sheet-tabs").replaceChildren(...(tabs.length < 2 ? [] : tabs.map(([name], n) => { const b = el("button", { type: "button", "aria-current": String(n === i), text: name });
      b.addEventListener("click", () => { show(n); $("sheet-tabs").children[n].focus(); }); return b; })));
    $("sheet-body").replaceChildren(...tabs[i][1]().filter(Boolean));
    $("sheet-body").scrollTop = 0;
  };
  show(tab);
  if (!sheet.open) sheet.showModal();
  (back ? $("sheet-back") : $("sheet-close")).focus({ focusVisible: false });
}
$("sheet-close").addEventListener("click", () => sheet.close());
sheet.addEventListener("close", () => setTimeout(() => {      // the list may have been redrawn under the sheet: give the focus back to the same finding
  if (currentTab === "check" && (document.activeElement === document.body || sheet.contains(document.activeElement))) [...$("iss-list").querySelectorAll("button")].find(o => o.dataset.id === issSel)?.focus({ preventScroll: true }); }));
if (!("closedBy" in HTMLDialogElement.prototype)) sheet.addEventListener("click", e => { if (e.target !== sheet) return; const r = sheet.getBoundingClientRect(); if (e.clientX < r.left) sheet.close(); });
const sec = (title, cls, ...kids) => el("section", { class: "part " + cls }, el("div", { class: "part-head" }, el("h2", { text: title }), kids[0] && !(kids[0] instanceof Node) && "head" in kids[0] ? kids.shift().head : null), ...kids);
const box = (label, t) => el("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": label }, t);
$("help").addEventListener("click", () => openSheet({ title: "How the figures are calculated", tabs: [["Details", () => [
  ["Gross Profit and margin", "Revenue is what the customers paid us, COGS what we paid the suppliers. Gross Profit = Revenue − COGS. Margin = Gross Profit / Revenue. Both cover only the SIMs where Revenue and COGS are known; with a whole supplier, COGS is the whole invoice."],
  ["Total and “not in the total”", "The total adds up only the rows where Revenue and COGS are both known. Suppliers with an unknown amount stand under the total; customers and products with one stay in the list with a dash."],
  ["Not matched by SIM", "Customers and products are counted SIM by SIM. Some amounts are known only for a whole supplier: charges on its invoice that name no SIM or a SIM nobody is billed for, and billing of SIMs with no cost of their own. This row adds them, so the lists end with the same total as the overview."],
  ["The bars", "Blue is COGS, grey the Gross Profit on top of it. At a loss the bar is COGS, and its red end is what the customers did not cover. A hatched part is revenue whose supplier cost is unknown. The bars of one list share one scale."],
  ["Unknown amounts", "An unknown amount stays “—” and is never counted as 0. Revenue with no supplier invoice, and payments with no customer billing, are shown apart and are not in Gross Profit."],
  ["Changes (Δ)", "Compared with the previous month that has a report, over the same suppliers. For the margin, in percentage points (pp)."],
  ["Highest Gross Profit", "The five customers or products with the highest Gross Profit. The whole bar is their Revenue, so a long bar with a short grey end brings much money but earns little."],
  ["Products", "A product is the plan billed to the customer. A SIM billed for several products counts under the one with the largest amount."],
  ["Invoice checks", $("tol-note").textContent || "Nothing is approved or paid automatically."],
  ["Filters", "Supplier, customer and product are linked: each list offers only what exists with the other two. A choice changes the figures, the bars and all tables, except the invoice checks, which are per supplier."],
].map(([title, text]) => sec(title, "full", el("p", { style: "color:var(--text);max-width:70ch", text })))]] }));
const onlyThis = (field, name) => chosen[field] === name
  ? button("btn", "Show all again", () => { sheet.close(); setFilter(field, ""); })
  : button("btn", "Show only this", () => { sheet.close(); setFilter(field, name); });

// one row's money, this month above the previous one, and its SIMs
function moneySections(r) {
  const ul = el("ul", { class: "rows" }), V = STATE.view;
  moneyRows(ul, [{ ...r, sims: null }, ...(r.prev ? [{ ...r.prev, sims: null, before: true }] : [])], x => ({ label: x.before ? monthName(V.previous_period || "before") : monthName(V.period), note: facts(x) || (none(x.received) ? "" : `revenue ${cash(x.received)}`) }));
  return [sec("Revenue, COGS, Gross Profit", "", ul, r.prev ? lines([["Change of Gross Profit", deltaSpan(r.delta.difference, cash)], ["Change of the margin, pp", deltaSpan(r.delta.margin_pp, pp)], ["Change of SIMs", deltaSpan(r.delta.sims, v => String(v))]]) : null),
    sec(plural(r.sims, "SIM") + " by Gross Profit", "", ...simResults(r))];
}
// the products behind one supplier or customer; the total ends with the same figures as its row in the list
const ownState = { key: "known_received", dir: -1 };
function productSection(r, kind) {
  const rows = (r.products || []).map(costOnly); if (!rows.length || (rows.length === 1 && rows[0].name === "(no customer billing)")) return null;
  const t = el("table"), known = rows.filter(x => !none(x.difference)), T = totalOf(known), gap = k => none(r.difference) ? 0 : r[k] - T[k];
  const line = (cls, name, m, note) => [cls, el("th", { scope: "row" }, name, note ? el("div", { class: "facts", text: note }) : null), strongTd(m.known_received), strongTd(m.known_paid), strongTd(m.difference), m.margin_pct === undefined ? el("td", { class: "none-here" }) : marginTd(m)];
  const foot = known.length ? [line("sums", "Total", T, known.length < rows.length ? `${known.length} of ${rows.length} products, without the unknown amounts` : "")] : [];
  if (foot.length && ["known_received", "known_paid"].some(k => Math.abs(gap(k)) >= .005))
    foot.push(line("rest", "Not matched by SIM", { known_received: gap("known_received"), known_paid: gap("known_paid"), difference: gap("difference") }, "known only for the whole supplier"), line("sums", "Total of " + supName(r.name), r));
  const draw = () => table(t, [
    { key: "name", label: "Product", l: true, row: true, cell: x => el("th", { scope: "row" }, x.name, el("div", { class: "facts", text: [plural(x.sims, "SIM"), ...(kind === "customer" ? x.operators.map(supName) : []), x.unknown_received && !none(x.difference) ? `${cash(x.unknown_received)} billed, cost unknown` : ""].filter(Boolean).join(" · ") })) },
    { key: "known_received", label: "Revenue", cell: x => cashTd(none(x.difference) ? x.unknown_received || null : x.known_received) },
    { key: "known_paid", label: "COGS", cell: x => cashTd(x.known_paid) },
    { key: "difference", label: "Gross Profit", cell: resultTd }, { key: "margin_pct", label: "Margin", cell: marginTd },
  ], rows, ownState, draw, { foot });
  draw();
  return sec(plural(rows.filter(x => x.name !== "(no customer billing)").length, "product"), "full", el("div", { class: "fit" }, box("Products of " + supName(r.name), t)));
}
function openSupplier(name, tab = 0) {
  const S = STATE.snapshot, r = (STATE.view.suppliers || []).find(x => x.name === name), x = supplierOf(name);
  const F = (S.findings || []).filter(f => f.operator === name), again = () => openSupplier(name, 1);
  const details = () => [
    ...(r ? [...moneySections(r), productSection(r, "supplier")] : []),
    x ? sec("Decision", "full", { head: recBadge(x.recommendation) }, el("ul", { class: "points" }, ...(x.reasons || []).map(t => el("li", { text: t })))) : null,
    x ? sec("Findings", "", { head: F.length ? button("more", "Open", again) : null },
      lines([["Confirmed errors", count(x.confirmed || 0)], ["To check", count(x.review || 0)], ["To raise with the supplier", count(x.disputes || 0)], ["Credit to request", x.credit > 0 ? cash(x.credit) : "—", x.credit > 0 ? "neg" : ""],
        ...Object.entries(x.issues || {}).map(([g, n]) => [GROUP[g] || g, count(n)])])) : null,
    x ? sec("Invoice", "", { head: followLink(x) }, lines((x.invoices || []).length ? x.invoices.map(i => [`${i.number}, ${i.date || "no date"}`, `${money(i.net)} ${i.currency}`]) : [["Number", "—"]])) : null,
    x ? sec("SIMs to handle", "", lines([["Paid for, no customer", unassignedText(x.unassigned)], (!r || none(r.loss_sims)) && ["At a loss", `${cash(x.loss.amount)} · ${count(x.loss.count)}`, x.loss.count ? "neg" : ""]])) : null,
    x && (x.files || []).some(f => f !== "follow_up_page") ? sec("Excel files", "", el("ul", { class: "points" }, ...x.files.filter(f => f !== "follow_up_page").map(f => el("li", { text: FILES[f] || f }))),
      el("p", { class: "note", text: "In the supplier’s outputs folder" })) : null,
    x ? agentBox(x) : null,
    STATE.view.by_sim ? el("p", { class: "note", style: "grid-column:1/-1", text: "The amounts cover only the SIMs of the chosen customer or product; the invoice check covers the whole supplier." }) : null,
  ];
  const tabs = [["Details", details]];
  if (F.length) tabs.push([`Findings · ${F.length}`, () => findingList(F, again)]);
  if (x && (x.invoices || []).length) tabs.push(["Invoices", () => invoiceList(x)]);
  openSheet({ title: supName(name), side: [x ? recBadge(x.recommendation) : null, r ? onlyThis("supplier", name) : null], tabs, tab: Math.min(tab, tabs.length - 1) });
}
const FILES = { invoice_check: "Invoice_Check", unassigned: "Unassigned_SIMs", revenue_cost: "Revenue_Cost", follow_up: "follow_up" };
function findingList(F, again) {
  const credit = F.reduce((n, f) => n + (f.credit > 0 ? f.credit : 0), 0);
  return [sec("Findings", "full", el("ul", { class: "found" }, ...F.map(f => el("li", {}, findingItem(f, () => openFinding(f.id, again))))), el("div", { class: "sumline" }, "Credit to ask for", el("b", { text: cash(credit) })))];
}
function invoiceList(x) {
  const t = el("table"), one = new Set(x.invoices.map(i => i.currency)).size === 1, val = (i, k) => i[k] === null || i[k] === undefined ? null : i.doc_type === "credit_note" ? -Math.abs(i[k]) : i[k],
    sum = k => x.invoices.every(i => val(i, k) !== null) ? x.invoices.reduce((n, i) => n + val(i, k), 0) : null;
  table(t, [{ label: "Number", l: true, sort: false, cell: i => td(i.number, "l") }, { label: "Date", l: true, sort: false, cell: i => td(i.date || "—", "l") },
    { label: "Type", l: true, sort: false, cell: i => td((i.doc_type || "invoice").replaceAll("_", " "), "l") }, { label: "Currency", l: true, sort: false, cell: i => td(i.currency, "l") },
    { label: "Net", sort: false, cell: i => moneyTd(val(i, "net"), true) }, { label: "Gross", sort: false, cell: i => moneyTd(val(i, "gross"), true) }], x.invoices, {}, () => {});
  return [sec("Invoices", "full", box("Invoices", t), one ? el("div", { class: "sumline" }, "Total, net / gross", el("b", { text: `${money(sum("net"))} / ${money(sum("gross"))} ${x.invoices[0].currency}` })) : null)];
}
// a customer or a product
function openRow(kind, r) {
  openSheet({ title: r.name, side: [NEW(r), onlyThis(kind, r.name)], tabs: [["Details", () => [
    ...moneySections(r), kind === "customer" ? productSection(r, kind) : null,
    sec("Money", "", lines([["Revenue, both amounts known", cash(r.known_received)], ["COGS, both amounts known", cash(r.known_paid)], ["Gross Profit", none(r.difference) ? "Unknown" : cash(r.difference), r.difference < 0 ? "neg" : ""], ["Margin", pct(r.margin_pct)],
      ["Revenue, cost unknown", r.unknown_received ? cash(r.unknown_received) : "—"], ["COGS, not billed", r.unbilled_paid ? cash(r.unbilled_paid) : "—"]])),
    sec("Suppliers", "", el("ul", { class: "points" }, ...(r.operators || []).map(n => el("li", { text: supName(n) }))))]]] });
}

// ---------- invoice check (skill A-D) ----------
const hasStatus = (f, st) => st === "credit" ? f.credit > 0 : st === "unhandled" ? !f.user_state && f.severity !== "info"
  : st === "repeat" ? !!f.first_seen && f.first_seen !== STATE.snapshot.period : f.status === st;
const amount = v => typeof v === "number" ? money(v) : v === null || v === undefined || v === "" ? "—" : String(v);
const SEV_COLOR = { critical: "red", high: "red", medium: "yellow" };
const sevBadge = f => el("span", { class: "tag " + (SEV_COLOR[f.severity] || ""), text: SEV[f.severity] || f.severity });
const VERDICT = { agree: "agree", disagree: "disagree", unsure: "unsure" };
const noteOf = f => { const x = supplierOf(f.operator); return x && ((x.agent || {}).finding_notes || []).find(n => n.id === f.id); };
const seen = f => !f.first_seen || f.first_seen === STATE.snapshot.period ? "new this month" : "since " + f.first_seen;
function findingItem(f, on) {
  const b = el("button", { type: "button", class: "finding", "data-id": f.id }, el("span", { class: "name" }, sevBadge(f), supName(f.operator)), el("span", { class: "sum" + (f.credit > 0 ? " neg" : ""), text: f.credit > 0 ? cash(f.credit) : "" }), el("span", { class: "says", text: f.description }),
    el("span", { class: "facts", text: [GROUP[f.group] || f.group, f.status === "confirmed" ? "confirmed error" : "to check", seen(f), f.user_state && USTATE[f.user_state.state]].filter(Boolean).join(" · ") }));
  b.addEventListener("click", on); return b;
}
function findingBody(f, inline) {
  const a = noteOf(f), num = v => typeof v === "number", text = (title, v) => v && v.length ? el("div", {}, el("h3", { text: title }), Array.isArray(v) ? el("ul", { class: "points" }, ...v.map(s => el("li", { text: s }))) : el("p", { style: "color:var(--text)", text: v })) : null;
  const has = v => !none(v) && v !== "", amounts = [f.invoiced, f.expected, f.amount_at_stake].some(has);
  return el("div", { class: inline ? "open" : "open part full" },
    el("div", { class: "name" }, sevBadge(f), button("link", supName(f.operator), () => openSupplier(f.operator)), el("span", { class: "muted", text: `${GROUP[f.group] || f.group} · ${f.status === "confirmed" ? "confirmed error" : "to check"}` })),
    el("p", { class: "says", text: f.description }),
    el("div", { class: "act" }, f.suggested_action && !/^none\b/i.test(f.suggested_action) ? el("div", {}, el("h3", { text: "What to do" }), el("p", { text: f.suggested_action })) : null, el("div", {}, el("h3", { text: "Your status" }), stateBox(f))),
    a ? el("div", {}, el("h3", { text: "Check agent (Claude)" }), el("p", {}, el("strong", { text: (VERDICT[a.verdict] || a.verdict) + ". " }), a.note)) : null,
    amounts || f.credit > 0 ? el("div", {}, el("h3", { text: [f.service, f.sim, f.line_ref].filter(Boolean).join(" · ") || "Amounts" }), lines([has(f.invoiced) && ["Invoiced", amount(f.invoiced)], has(f.expected) && ["Expected", amount(f.expected)], num(f.invoiced) && num(f.expected) && ["Difference", signed(f.invoiced - f.expected)],
      has(f.amount_at_stake) && ["Amount in question", cash(f.amount_at_stake)], f.credit > 0 && ["Credit to ask for", cash(f.credit), "neg"]])) : null,
    text("What was checked", f.checked), text("What could not be verified", f.could_not_verify), text("Evidence", f.evidence),
    el("p", { class: "muted small", text: `${f.id} · ${f.type} · ${seen(f)}` }));
}
function openFinding(id, back = null) {
  const f = STATE.snapshot.findings.find(x => x.id === id);
  if (f) openSheet({ title: "Finding", back, tabs: [["Details", () => [findingBody(f)]]] });
}
function agentBox(x) {
  const a = x.agent;
  if (!a || a.mode !== "claude") return null;
  const list = (title, items) => items && items.length ? [el("h3", { text: title }), el("ul", { class: "points" }, ...items.map(t => el("li", { text: t })))] : [];
  return sec("Check agent (Claude)", "full", a.summary ? el("p", { text: a.summary }) : null,
    x.checks_recommendation && x.checks_recommendation !== x.recommendation
      ? el("p", { class: "muted", text: "The agent made the decision stricter; the checks gave: " + x.checks_recommendation }) : null,
    ...list("Explanations", a.explanations), ...list("Questions for the supplier (draft, not sent)", a.questions_for_supplier));
}
function renderSuppliers(S) {
  const X = (S.suppliers || []).filter(x => !chosen.supplier || x.name === chosen.supplier);
  $("check-note").hidden = !(chosen.customer || chosen.product);
  renderHot();
  const sel = $("iss-sup"), keep = sel.value;
  const names = [...new Set([...X.map(x => x.name), ...(S.findings || []).map(f => f.operator)])].filter(n => !chosen.supplier || n === chosen.supplier);
  sel.replaceChildren(el("option", { value: "", text: "All suppliers" }), ...names.map(n => el("option", { value: n, text: supName(n) + (supplierOf(n) ? " · " + supplierOf(n).recommendation : "") })));
  sel.value = names.includes(keep) ? keep : "";
  const t = STATE.tolerances || {};
  $("tol-note").textContent = `Tolerances: line ±₪${t.line}, totals ±₪${t.total}; price vs contract ${t.price_mismatch_pct}%, ` +
    `vs previous invoice ${t.price_change_pct}%; volume ±${t.volume_change_pct}%; SIM usage > ${t.unusual_usage_factor}× average. ` +
    "Set in config.yaml → thresholds. Nothing is approved or paid automatically.";
}
// the number in the menu: findings that still wait for a decision, the same as "Not handled" on the page
function renderHot() {
  const n = (STATE.snapshot.findings || []).filter(f => (!chosen.supplier || f.operator === chosen.supplier) && hasStatus(f, "unhandled")).length;
  if (currentTab === "check") $("lede").textContent = lede("check");
  $("hot").hidden = !n; $("hot").textContent = n; $("hot").title = `${n} not handled`; $("hot").setAttribute("aria-label", `${n} not handled`);
}
const USTATE = { open: "Not handled yet", acknowledged: "Seen, working on it", disputed: "Disputed with supplier",
  accepted: "Accepted, no action", resolved: "Resolved" };
async function saveState(f, state, note) {
  const r = await fetch("/api/finding-state", { method: "POST",
    headers: { "Content-Type": "application/json", "X-Simcost": "1" },
    body: JSON.stringify({ key: f.key, state, note, period: STATE.snapshot.period }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { alert("Not saved: " + (j.error || r.status)); return; }
  f.user_state = j.user_state;
  for (const x of STATE.snapshot.findings) if (x.key === f.key) x.user_state = j.user_state;
  if (sheet.open) issShown = null;                // saved in the side sheet: the copy on the right is drawn anew
  renderIssues(true); renderTodo(); renderHot();
}
function stateBox(r) {
  const cur = r.user_state || {};
  const sel = el("select", { "aria-label": "Your status" }, ...Object.entries(USTATE).map(([k, v]) => el("option", { value: k, text: v })));
  sel.value = cur.state || "open";
  const note = el("input", { type: "text", class: "field", placeholder: "Add a note", value: cur.note || "", maxlength: "500", "aria-label": "Note" });
  if (!r.key || SITE) { sel.disabled = note.disabled = true; }
  const save = async state => { await saveState(r, state, note.value); sel.value = (r.user_state || {}).state || "open"; };      // this box stays on screen: show what was saved
  sel.addEventListener("change", () => save(sel.value));
  note.addEventListener("change", () => save(sel.value === "open" && note.value ? "acknowledged" : sel.value));
  const since = cur.period && cur.period !== STATE.snapshot.period ? el("span", { class: "muted small", text: "set in " + cur.period }) : null;
  return el("div", { class: "state" }, sel, note, since);
}
let issStatus = "", issSel = null, issShown = null;      // the status filter, the chosen finding, the one drawn on the right
const narrow = matchMedia("(max-width: 960px)");
// `keep`: a status was saved; the finding stays on the right even if the filter no longer lists it
function renderIssues(keep = false) {
  const F = (STATE.snapshot.findings || []).filter(f => !chosen.supplier || f.operator === chosen.supplier);
  const sup = $("iss-sup").value, g = $("iss-group").value, P = STATE.snapshot.period, by = $("iss-sort").value;
  const base = F.filter(f => !sup || f.operator === sup), here = base.filter(f => !g || f.group === g), n = st => here.filter(f => hasStatus(f, st)).length;      // counts with the other choices applied
  segment($("iss-status"), [["", "All", here.length], ["confirmed", "Errors", n("confirmed")], ["review", "To check", n("review")], ["credit", "With credit", n("credit")], ["unhandled", "Not handled", n("unhandled")], ["repeat", "Recurring", n("repeat")]],
    issStatus, v => { issStatus = v; renderIssues(); });
  $("iss-group").replaceChildren(el("option", { value: "", text: "All checks" }), ...Object.entries(GROUP).map(([k, t]) => el("option", { value: k, text: `${t} · ${base.filter(f => f.group === k).length}` }))); $("iss-group").value = g;
  const sev = f => SEV_RANK[f.severity] ?? 9, list = here.filter(f => !issStatus || hasStatus(f, issStatus))
    .sort((a, b) => by === "credit" ? (b.credit || 0) - (a.credit || 0) || sev(a) - sev(b) : by === "old" ? (a.first_seen || P).localeCompare(b.first_seen || P) || sev(a) - sev(b) : sev(a) - sev(b));
  const credit = list.reduce((s, f) => s + (f.credit > 0 ? f.credit : 0), 0), x = supplierOf(sup || chosen.supplier);
  $("iss-credit").replaceChildren("Credit to ask for ", el("strong", { text: cash(credit) }), ...(x && x.follow_up_page ? [" ", el("span", { style: "margin-left:12px" }, followLink(x))] : []));
  if (!list.some(f => f.id === issSel) && !(keep && F.some(f => f.id === issSel))) issSel = list.length ? list[0].id : null;
  $("iss-list").replaceChildren(...(list.length ? list.map(f => { const b = findingItem(f, () => { issSel = f.id; renderIssues(true); [...$("iss-list").querySelectorAll("button")].find(o => o.dataset.id === f.id)?.focus({ preventScroll: true }); if (narrow.matches) openFinding(f.id); });
    if (f.id === issSel && !narrow.matches) b.setAttribute("aria-current", "true"); return el("li", {}, b); }) : [el("li", { class: "muted", style: "padding:18px", text: F.length ? "No finding matches these filters." : "The checks found nothing for this month." })]));
  if (issShown !== issSel || !issSel) {                  // not redrawn after a save: the note keeps its focus
    const f = F.find(o => o.id === issSel); issShown = issSel;
    $("iss-detail").replaceChildren(...(f ? [findingBody(f, true)] : [])); $("iss-detail").scrollTop = 0;
  }
  const R = (STATE.snapshot.resolved_findings || []).filter(f => (!sup || f.operator === sup) && (!chosen.supplier || f.operator === chosen.supplier));
  $("resolved").hidden = !R.length;
  $("resolved-list").replaceChildren(...R.map(f => el("li", {}, el("strong", { text: f.operator + ": " }), f.description,
    el("span", { class: "muted small", text: ` (${f.id}, found since ${f.first_seen || "?"}` + (f.user_state ? `; your status: ${USTATE[f.user_state.state] || f.user_state.state}` : "") + ")" }))));
}
for (const id of ["iss-sup", "iss-group", "iss-sort"]) $(id).addEventListener("change", () => renderIssues());
narrow.addEventListener("change", () => STATE && STATE.snapshot && renderIssues(true));

// ---------- sortable tables ----------
function table(tableEl, cols, rows, state, redraw, { foot = [], rest = [] } = {}) {
  const tr = el("tr");
  for (const c of cols) {
    const th = el("th", { class: [c.l && "l", c.wide && "wide"].filter(Boolean).join(" "), scope: "col" });
    if (c.sort === false) th.textContent = c.label;
    else {
      const b = el("button", { type: "button", text: c.label });
      b.append(el("span", { class: "sort", "aria-hidden": "true", text: state.key !== c.key ? "↕" : state.dir > 0 ? "↑" : "↓" }));
      if (state.key === c.key) th.setAttribute("aria-sort", state.dir > 0 ? "ascending" : "descending");
      b.dataset.key = c.key;
      b.addEventListener("click", () => { state.dir = state.key === c.key ? -state.dir : c.l ? 1 : -1; state.key = c.key; redraw(); tableEl.querySelector(`button[data-key="${c.key}"]`)?.focus(); });
      th.append(b);
    }
    tr.append(th);
  }
  const get = (r, k) => k.split(".").reduce((o, p) => (o == null ? o : o[p]), r);
  const sorted = state.key ? [...rows].sort((a, b) => {
    const x = get(a, state.key), y = get(b, state.key);
    if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "en")) * state.dir;
  }) : rows;
  const body = el("tbody");
  const line = (cells, cls = "") => el("tr", { class: cls }, ...cells.map((cell, i) => { if (!cols[i].row && cols[i].label) cell.dataset.label = cols[i].label; return cell; }));
  for (const r of sorted) body.append(line(cols.map(c => c.cell(r))));
  for (const [cls, ...cells] of foot) body.append(line(cells.filter(Boolean), cls));
  for (const r of rest) body.append(line(cols.map(c => c.cell(r)), "rest"));
  if (!rows.length && !rest.length) body.append(el("tr", {}, el("td", { class: "l muted", colspan: String(cols.length), text: "No rows" })));
  tableEl.replaceChildren(el("thead", {}, tr), body);
}
const td = (text, cls = "") => el("td", { class: cls, text });
const moneyTd = (v, diff) => el("td", { class: none(v) ? "muted" : (diff && v < 0 ? "neg" : ""), text: money(v) });
const cashTd = (v, cls = "") => el("td", { class: none(v) ? "muted" : cls }, amt(v));
const resultTd = r => none(r.difference) ? td("Unknown", "muted") : cashTd(r.difference, "strong" + (r.difference < 0 ? " neg" : ""));
const marginTd = r => el("td", { class: none(r.margin_pct) ? "muted" : r.margin_pct < 0 ? "neg" : "" }, pct(r.margin_pct));
const barTd = (r, max) => { const ps = inTable(r); return el("td", { class: "l wide" }, ps.length ? bar(ps, max) : null); };
// what to look at in a customer or a product: losses, amounts with no pair
function rowItems(r) {
  const out = [], add = (on, text, c) => { if (on) out.push(item(text, c)); };
  add(r.loss_sims, `${plural(r.loss_sims, "SIM")} at a loss, ${cash(r.loss_amount)}`, "var(--loss)");
  add(r.unbilled_paid, `${cash(r.unbilled_paid)} paid, not billed`, "#f59e0b");
  add(r.unknown_received, `${cash(r.unknown_received)} billed, cost unknown`, "#f59e0b");
  add(r.unknown_sims && !r.unbilled_paid && !r.unknown_received, `${plural(r.unknown_sims, "SIM")} with an unknown amount`, "var(--unknown)");
  return out;
}
// SIMs a supplier charges for and nobody is billed for: the cost is known and Overview counts it, so the row and the total show it.
// With a customer or a product chosen Overview leaves it out, and so does the total.
const costOnly = r => none(r.difference) && r.unbilled_paid && !r.unknown_received ? { ...r, known_paid: r.unbilled_paid, ...(STATE.view.by_sim ? {} : { difference: -r.unbilled_paid }), source: r } : r;
function moneyTable(target, kind, label, list, state, redraw) {
  const rows = list.map(costOnly), V = STATE.view, max = Math.max(...rows.map(r => size(inTable(r))), 0);
  table($(target), [
    { key: "name", label, l: true, row: true, cell: r => el("th", { scope: "row" }, nameCell(r.name, el("span", {}, plural(r.sims, "SIM"), el("span", { class: "from", text: (r.operators || []).map(n => " · " + supName(n)).join("") })), r.gone ? null : () => openRow(kind, r.source || r), NEW(r))) },
    { key: "bar", label: "COGS and Gross Profit", l: true, wide: true, sort: false, cell: r => barTd(r, max) },
    { key: "known_received", label: "Revenue", cell: r => cashTd(r.known_received) },
    { key: "known_paid", label: "COGS", cell: r => cashTd(r.known_paid) },
    { key: "difference", label: "Gross Profit", cell: r => { const c = resultTd(r); if (V.previous_period && !none(r.delta.difference)) c.append(el("div", { class: "facts" }, deltaSpan(r.delta.difference, cash))); return c; } },
    { key: "margin_pct", label: "Margin", cell: r => { const c = marginTd(r); if (V.previous_period && !none(r.delta.margin_pp)) c.append(el("div", { class: "facts" }, deltaSpan(r.delta.margin_pp, pp))); return c; } },
    { label: "What to look at", l: true, sort: false, cell: r => { const li = rowItems(r); return el("td", { class: "l full" }, li.length ? el("ul", { class: "marks" }, ...li) : fine()); } },
  ], rows, state, redraw, { foot: moneyFoot(rows, kind) });
}
// the total of the listed rows; for the whole list also the step from it to the figures of the overview
function moneyFoot(rows, kind) {
  const V = STATE.view, known = rows.filter(r => !none(r.difference)); if (!known.length) return [];
  const t = totalOf(known), T = V.total, line = (cls, name, note, m) => [cls, el("th", { scope: "row" }, name, note ? el("div", { class: "facts", text: note }) : null), el("td", { class: "l wide" }), strongTd(m.known_received), strongTd(m.known_paid), strongTd(m.difference), m.margin_pct === undefined ? el("td", { class: "none-here" }) : marginTd(m), el("td", { class: "l none-here" })];
  const out = [line("sums", "Total", rows.length > known.length ? `${known.length} of ${rows.length} rows, without the unknown amounts` : "", t)], gap = k => none(T.difference) ? 0 : T[k] - t[k], differs = ["known_received", "known_paid"].some(k => Math.abs(gap(k)) >= .005);
  if (rows.length === (V[kind + "s"] || []).length && differs)
    out.push(line("rest", "Not matched by SIM", "known only for a whole supplier", { known_received: gap("known_received"), known_paid: gap("known_paid"), difference: gap("difference") }), line("sums", "Total on Overview", "", { ...T }));
  return out;
}

// ---------- customers and products ----------
const custState = { key: "difference", dir: -1 }, prodState = { key: "difference", dir: -1 };
function renderCustomers() {
  const C = STATE.view.customers;
  $("cust-off").hidden = C !== null; $("cust-on").hidden = C === null;
  if (!C) return;
  const q = $("cust-q").value.trim().toLowerCase(), f = $("cust-f").value;
  const list = C.filter(c => (!q || c.name.toLowerCase().includes(q) || (c.operators || []).map(supName).join(" ").toLowerCase().includes(q)) && (
    !f || (f === "loss" && c.difference !== null && c.difference < 0) || (f === "losssims" && c.loss_sims > 0) ||
    (f === "drop" && c.delta.difference !== null && c.delta.difference < 0) ||
    (f === "new" && c.new) || (f === "gone" && c.gone) || (f === "unknown" && c.unknown_sims > 0)));
  $("cust-shown").textContent = `${list.length} of ${C.length}`;
  moneyTable("cust-table", "customer", "Customer", list, custState, renderCustomers);
}
["input", "change"].forEach(ev => { $("cust-q").addEventListener(ev, () => STATE && renderCustomers()); $("cust-f").addEventListener(ev, () => STATE && renderCustomers()); });
function renderProducts() {
  const P = STATE.view.products;
  $("prod-off").hidden = P !== null; $("prod-on").hidden = P === null;
  if (P) moneyTable("prod-table", "product", "Product", P, prodState, renderProducts);
}

// ---------- agents (director) ----------
const STAT_COLOR = { ok: "green", warning: "yellow", error: "red" };
const stat = s => el("span", { class: "tag " + (STAT_COLOR[s] || ""), text: STAT[s] || s });
let allRuns = false;
function renderAgents() {
  const D = STATE.director || {}, run = D.running || D.last;
  const def = STATE.default_period, periods = new Set([def, ...((STATE.snapshot || {}).periods || [])]);
  const rp = $("run-period"), keep = rp.value;
  rp.replaceChildren(...[...periods].sort().reverse().map(p => el("option", { value: p, text: monthName(p) })));
  rp.value = keep && periods.has(keep) ? keep : def;
  $("email-note").textContent = STATE.email_configured ? "E-mail is configured: the check summary goes to the list in config.yaml (the same summary is not sent twice)."
    : "E-mail is not configured (config.yaml → director.email): the check summary is only written to output/outbox.";
  const busy = !!D.running || !!D.thread_alive;
  $("run-btn").disabled = busy;
  $("run-msg").textContent = busy ? `Run for ${(D.running || {}).period || ""} in progress…` : (STATE.director_error || D.director_error || "");
  $("run-title").textContent = run ? `${D.running ? "Current run" : "Last run"}: ${monthName(run.period)}, ${when(run.started_at)}` : "No runs yet";
  $("run-mode").textContent = !run ? "" : run.mode === "claude" ? "Claude agents" + (run.cost_usd != null ? ", ≈ $" + run.cost_usd.toFixed(2) : "") : "Agents with no AI. To enable Claude: director.agents.mode: auto in config.yaml.";
  $("steps").replaceChildren(...(run ? run.steps.map(st => {
    const more = st.details && st.details.length, d = el(more ? "details" : "div", { class: "step" + (more ? " has" : "") });
    if (more && (st.status === "error" || st.status === "warning")) d.open = true;
    const spent = st.seconds || st.turns ? st.seconds + " s" + (st.turns ? " · steps " + st.turns : "") + (st.cost_usd != null ? " · ≈ $" + st.cost_usd.toFixed(3) : "") : "";
    d.append(el("summary", {}, stat(st.status), el("span", {}, el("strong", { text: st.name }), st.mode === "claude" ? el("span", { class: "muted", text: " · Claude" }) : null, el("span", { class: "says", text: words(st.message) })), el("span", { class: "muted small", text: spent })));
    if (more) d.append(el("ul", {}, ...st.details.map(x => el("li", { text: words(x) }))));
    return d;
  }) : []));
  const R = D.runs || [], MAX = 6, group = r => { const by = {}; for (const [n, v] of Object.entries(r.recommendations || {})) (by[v] ||= []).push(n); return Object.entries(by).map(([v, n]) => `${v}: ${n.join(", ")}`).join("; "); };
  $("runs").replaceChildren(...(R.length ? R.slice(0, allRuns ? R.length : MAX).map(r => el("li", {}, el("span", {}, el("strong", { text: when(r.started_at) }), el("span", { class: "muted", text: `  for ${r.period}, by ${r.trigger === "dashboard" ? "the dashboard" : "command or schedule"}` })), stat(r.status),
    el("div", { class: "facts", text: [group(r) || "no decisions", (r.sent || []).length ? "sent: " + r.sent.join("; ") : ""].filter(Boolean).join(" · ") }))) : [el("li", { class: "muted", text: "The director has not run yet." })]));
  $("runs-foot").hidden = R.length <= MAX; $("runs-all").textContent = allRuns ? "Show the latest only" : `Show all ${R.length} runs`;
}
$("runs-all").addEventListener("click", () => { allRuns = !allRuns; renderAgents(); });
let polling = null;
async function pollStatus() {
  const r = await fetch("/api/director/status", { cache: "no-store" });
  const st = await r.json();
  const wasBusy = STATE && STATE.director && (STATE.director.running || STATE.director.thread_alive);
  STATE.director = st;
  renderAgents();
  const busy = st.running || st.thread_alive;
  clearTimeout(polling);
  if (busy) polling = setTimeout(pollStatus, 1500);
  else if (wasBusy) load($("period").value || null);   // finished: the month may have new results
}
$("run-form").addEventListener("submit", async e => {
  e.preventDefault();
  $("run-btn").disabled = true; $("run-msg").textContent = "Starting…";
  const r = await fetch("/api/director/run", { method: "POST", headers: { "Content-Type": "application/json", "X-Simcost": "1" },
    body: JSON.stringify({ period: $("run-period").value, force: $("run-force").checked, send: $("run-send").checked }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); $("run-msg").textContent = j.error === "already_running" ? "The director is already running" : "Not started: " + (j.error || r.status); $("run-btn").disabled = false; return; }
  STATE.director.thread_alive = true;
  setTimeout(pollStatus, 400);
});
$("period").addEventListener("change", e => load(e.target.value));
load(null).then(() => { if (STATE.director && STATE.director.running) pollStatus(); });
