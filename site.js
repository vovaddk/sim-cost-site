// The sign-in of the published copy: opens data.json with the password and starts the dashboard.
"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  // The key is never stored, so a reload asks for the password again: every project site of one GitHub account
  // has the same origin, and a script on any of them could read this tab's sessionStorage.
  try { sessionStorage.removeItem("simcost-key"); } catch { /* left by the first version; storage may be off */ }
  let box = null;
  const loadBox = async () => {
    if (box) return box;
    const r = await fetch("data.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("load");
    return box = await r.json();
  };
  async function keyFrom(password, b) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes(b.salt), iterations: b.iterations }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function open(key, b) {      // a wrong password fails here: GCM checks the whole file
    const zip = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(b.iv), additionalData: new TextEncoder().encode("simcost-site-1") }, key, bytes(b.data));
    return JSON.parse(await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
  }
  function start(data) {
    // answers like /api/dashboard of the local server
    window.simcostSite = {
      published: data.published,
      dashboard(period, chosen) {
        const p = data.months[period] ? period : data.latest, M = data.months[p], pick = [chosen.supplier, chosen.customer, chosen.product];
        // like the server: a value this month does not have is dropped, the others stay
        const all = M.views['["","",""]'].options;
        ["supplier", "customer", "product"].forEach((f, i) => { if (!all[f].some(o => o.value === pick[i])) pick[i] = ""; });
        if (!M.views[JSON.stringify(pick)]) pick.fill("");
        return structuredClone({ snapshot: M.snapshot, view: M.views[JSON.stringify(pick)], tolerances: data.tolerances, director: {}, default_period: p });
      },
    };
    $("gate").remove();
    document.body.classList.remove("locked");
    const s = document.createElement("script");
    s.src = "app.js";
    document.body.append(s);
  }
  $("sign-out").addEventListener("click", () => { location.replace(location.pathname); });
  // "Back" after signing out must not bring the figures back from the browser's memory
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  $("gate-show").addEventListener("change", e => { $("gate-password").type = e.target.checked ? "text" : "password"; });
  $("gate-form").addEventListener("submit", async e => {
    e.preventDefault();
    const button = $("gate-open"), field = $("gate-password"), fail = t => { $("gate-error").textContent = t; };
    if (button.disabled) return;
    fail(""); button.disabled = true; button.textContent = "Opening…";
    try {
      if (!globalThis.crypto?.subtle) throw new Error("https");
      const b = await loadBox(), data = await open(await keyFrom(field.value, b), b);
      field.value = "";
      start(data);
    } catch (err) {
      fail(err.name === "OperationError" ? "Wrong password. Check it and try again."
        : err.message === "https" ? "Open this page over https." : "The data could not be loaded. Check the connection and try again.");
      field.focus(); field.select();
    } finally { button.disabled = false; button.textContent = "Sign in"; }
  });
  document.body.classList.add("ask"); $("gate-password").focus();
})();
