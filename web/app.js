"use strict";

// ---------- archivio locale (sul telefono) ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
};
const recipes = () => store.get("recipes", []);
const saveRecipes = (list) => store.set("recipes", list);
const shopping = () => store.get("shopping", []);
const saveShopping = (list) => store.set("shopping", list);
const settings = () => store.get("settings", { server: "", token: "" });

// ---------- utilità ----------
const $ = (sel) => document.querySelector(sel);
const view = $("#view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2500);
}

function setHeader(title, { back = false } = {}) {
  $("#title").textContent = title;
  $("#back").hidden = !back;
}

function setTab(tab) {
  document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
}

const ingText = (i) => [i.quantity, i.unit, i.name].filter(Boolean).join(" ");

// ---------- chiamata al server ----------
async function extract({ url, text, image = null, fetchPage = true }) {
  const { server, token } = settings();
  const base = (server || "").replace(/\/$/, "");
  const res = await fetch(base + "/api/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { "X-App-Token": token } : {}) },
    body: JSON.stringify({ url: url || null, text: text || null, image, fetch: fetchPage }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `Errore ${res.status}`);
  return data;
}

function showLoading(url, label = "Estraggo ingredienti e passaggi") {
  setTab("add");
  setHeader("Sto leggendo la ricetta…");
  view.innerHTML = `
    <div class="loading">
      <div class="spinner"></div>
      <p><strong>${esc(label)}</strong></p>
      <p class="hint">${esc(url || "").slice(0, 80)}</p>
    </div>`;
}

async function importRecipe(input) {
  showLoading(input.url);
  try {
    const r = await extract(input);
    const existing = recipes();
    const dup = r.source_url && existing.find((x) => x.source_url === r.source_url);
    if (dup) {
      toast("Questa ricetta era già nel ricettario");
      location.hash = `#/r/${dup.id}`;
      return;
    }
    const recipe = { ...r, id: uid(), created: Date.now() };
    saveRecipes([recipe, ...existing]);
    toast("Ricetta salvata ✓");
    location.hash = `#/r/${recipe.id}`;
  } catch (e) {
    renderAdd({ error: e.message, url: input.url, text: input.text });
  }
}

// ---------- schermate ----------
function renderList() {
  setTab("recipes");
  setHeader("Le mie ricette");
  const all = recipes();
  if (!all.length) {
    view.innerHTML = `
      <div class="empty">
        <div class="big">🥄</div>
        <h2>Nessuna ricetta, per ora</h2>
        <p>Su Instagram apri un post di ricetta, tocca <strong>Condividi</strong> e scegli <strong>Mestolo</strong>.</p>
        <p>Oppure usa <strong>＋ Aggiungi</strong> e incolla link o didascalia.</p>
      </div>`;
    return;
  }
  view.innerHTML = `
    <input class="search" type="search" placeholder="Cerca per nome, ingrediente o tag…" id="q">
    <div class="grid" id="grid"></div>`;
  const draw = (q = "") => {
    q = q.trim().toLowerCase();
    const list = all.filter((r) => {
      if (!q) return true;
      const hay = [r.title, ...(r.tags || []), ...(r.ingredient_groups || []).flatMap((g) => g.items.map((i) => i.name))]
        .join(" ").toLowerCase();
      return hay.includes(q);
    });
    $("#grid").innerHTML = list.length
      ? list.map((r) => `
        <button class="card" data-id="${r.id}">
          <div class="thumb" ${r.image ? `style="background-image:url('${esc(r.image)}')"` : ""}>${r.image ? "" : "🍽️"}</div>
          <div class="body">
            <h3>${esc(r.title)}</h3>
            <div class="meta">${esc([r.servings && `${r.servings} porz.`, r.author && "@" + r.author].filter(Boolean).join(" · "))}</div>
          </div>
        </button>`).join("")
      : `<p class="empty">Nessun risultato per “${esc(q)}”.</p>`;
  };
  draw();
  $("#q").addEventListener("input", (e) => draw(e.target.value));
  $("#grid").addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (c) location.hash = `#/r/${c.dataset.id}`;
  });
}

function renderRecipe(id) {
  const r = recipes().find((x) => x.id === id);
  if (!r) return (location.hash = "#/");
  setTab("recipes");
  setHeader(r.title, { back: true });
  const times = [r.prep_time && `Prep. ${r.prep_time}`, r.cook_time && `Cottura ${r.cook_time}`].filter(Boolean);
  view.innerHTML = `
    <article class="recipe">
      ${r.image ? `<img class="hero" src="${esc(r.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
      <h2>${esc(r.title)}</h2>
      ${r.description ? `<p class="desc">${esc(r.description)}</p>` : ""}
      <div class="chips">
        ${r.servings ? `<span class="chip">👥 ${esc(r.servings)}</span>` : ""}
        ${times.map((t) => `<span class="chip time">⏱ ${esc(t)}</span>`).join("")}
        ${(r.tags || []).map((t) => `<span class="chip">#${esc(t)}</span>`).join("")}
      </div>

      <section class="section">
        <h3>Ingredienti <button class="btn small secondary" id="to-shop">🛒 Alla spesa</button></h3>
        ${(r.ingredient_groups || []).map((g) => `
          ${g.name ? `<h4>${esc(g.name)}</h4>` : ""}
          <ul class="ing">
            ${g.items.map((i) => `
              <li><input type="checkbox">
                <span class="qty">${esc([i.quantity, i.unit].filter(Boolean).join(" "))}</span>
                <span>${esc(i.name)}${i.note ? ` <span class="note">(${esc(i.note)})</span>` : ""}</span>
              </li>`).join("")}
          </ul>`).join("")}
      </section>

      <section class="section">
        <h3>Preparazione</h3>
        <ol class="steps">${(r.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      </section>

      ${r.source_url ? `<a class="src" href="${esc(r.source_url)}" target="_blank" rel="noopener">Post originale${r.author ? " di @" + esc(r.author) : ""} ↗</a>` : ""}
      <div class="row">
        <button class="btn secondary" id="share">Condividi</button>
        <button class="btn danger" id="del">Elimina</button>
      </div>
    </article>`;

  view.querySelectorAll(".ing input").forEach((cb) =>
    cb.addEventListener("change", () => cb.closest("li").classList.toggle("done", cb.checked)));

  $("#to-shop").onclick = () => {
    const items = (r.ingredient_groups || []).flatMap((g) => g.items).map((i) => ({
      id: uid(), text: ingText(i), from: r.title, done: false,
    }));
    saveShopping([...shopping(), ...items]);
    toast(`${items.length} ingredienti aggiunti alla spesa`);
  };
  $("#share").onclick = async () => {
    const txt = `${r.title}\n\nIngredienti:\n${(r.ingredient_groups || []).flatMap((g) => g.items).map((i) => "• " + ingText(i)).join("\n")}\n\nPreparazione:\n${(r.steps || []).map((s, n) => `${n + 1}. ${s}`).join("\n")}`;
    if (navigator.share) navigator.share({ title: r.title, text: txt }).catch(() => {});
    else { await navigator.clipboard.writeText(txt); toast("Ricetta copiata"); }
  };
  $("#del").onclick = () => {
    if (!confirm("Eliminare questa ricetta?")) return;
    saveRecipes(recipes().filter((x) => x.id !== r.id));
    toast("Ricetta eliminata");
    location.hash = "#/";
  };
}

function renderAdd({ error, url = "", text = "" } = {}) {
  setTab("add");
  setHeader("Aggiungi ricetta");
  view.innerHTML = `
    <p class="hint">Il modo più rapido: da Instagram tocca <strong>Condividi → Mestolo</strong>. In alternativa:</p>
    <label class="field" for="url">Link del post</label>
    <input type="url" id="url" placeholder="https://www.instagram.com/p/…" value="${esc(url)}">
    <label class="field" for="text">…oppure incolla la didascalia</label>
    <textarea id="text" placeholder="Copia il testo del post e incollalo qui">${esc(text)}</textarea>
    ${error ? `<div class="error">⚠️ ${esc(error)}<br><span class="hint">Se il link non funziona, copia la didascalia del post e incollala qui sopra.</span></div>` : ""}
    <div class="row"><button class="btn block" id="go">Estrai ricetta</button></div>`;
  $("#go").onclick = () => {
    const u = $("#url").value.trim(), t = $("#text").value.trim();
    if (!u && !t) return toast("Inserisci un link o un testo");
    importRecipe({ url: u, text: t });
  };
}

function renderShopping() {
  setTab("shopping");
  setHeader("Lista della spesa");
  const list = shopping();
  if (!list.length) {
    view.innerHTML = `<div class="empty"><div class="big">🛒</div><p>La lista è vuota.<br>Apri una ricetta e tocca <strong>Alla spesa</strong>.</p></div>`;
    return;
  }
  view.innerHTML = `
    <section class="section">
      ${list.map((i) => `
        <label class="shop-item ${i.done ? "done" : ""}" data-id="${i.id}">
          <input type="checkbox" ${i.done ? "checked" : ""}>
          <span class="txt">${esc(i.text)}<br><span class="from">${esc(i.from)}</span></span>
        </label>`).join("")}
    </section>
    <div class="row">
      <button class="btn secondary" id="clear-done">Togli spuntati</button>
      <button class="btn danger" id="clear-all">Svuota</button>
    </div>`;
  view.querySelectorAll(".shop-item input").forEach((cb) =>
    cb.addEventListener("change", () => {
      const id = cb.closest(".shop-item").dataset.id;
      saveShopping(shopping().map((i) => (i.id === id ? { ...i, done: cb.checked } : i)));
      cb.closest(".shop-item").classList.toggle("done", cb.checked);
    }));
  $("#clear-done").onclick = () => { saveShopping(shopping().filter((i) => !i.done)); renderShopping(); };
  $("#clear-all").onclick = () => { if (confirm("Svuotare la lista?")) { saveShopping([]); renderShopping(); } };
}

function renderSettings() {
  setTab("");
  setHeader("Impostazioni", { back: true });
  const s = settings();
  view.innerHTML = `
    <label class="field" for="server">Indirizzo del server</label>
    <input type="url" id="server" placeholder="Vuoto = stesso indirizzo dell'app" value="${esc(s.server)}">
    <label class="field" for="token">Codice di accesso (APP_TOKEN)</label>
    <input type="password" id="token" value="${esc(s.token)}" placeholder="Solo se l'hai impostato sul server">
    <p class="hint">Le ricette restano salvate su questo telefono.</p>
    ${window.MestoloAndroid ? `
      <label class="field">Instagram</label>
      <p class="hint">Per leggere i post serve l'accesso al tuo account Instagram (una volta sola).</p>
      <div class="row"><button class="btn secondary block" id="ig-login">Accedi a Instagram</button></div>` : ""}
    <div class="row"><button class="btn block" id="save">Salva</button></div>
    <div class="row">
      <button class="btn secondary" id="export">Esporta ricette</button>
      <button class="btn secondary" id="import">Importa</button>
    </div>
    <input type="file" id="file" accept="application/json" hidden>`;
  $("#save").onclick = () => {
    store.set("settings", { server: $("#server").value.trim(), token: $("#token").value.trim() });
    toast("Salvato");
    history.back();
  };
  $("#export").onclick = () => {
    const blob = new Blob([JSON.stringify(recipes(), null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "ricette-mestolo.json" });
    a.click();
  };
  if ($("#ig-login")) $("#ig-login").onclick = () => window.MestoloAndroid.openInstagramLogin();
  $("#import").onclick = () => $("#file").click();
  $("#file").onchange = async (e) => {
    try {
      const incoming = JSON.parse(await e.target.files[0].text());
      const have = new Set(recipes().map((r) => r.id));
      saveRecipes([...incoming.filter((r) => !have.has(r.id)), ...recipes()]);
      toast("Ricette importate");
    } catch { toast("File non valido"); }
  };
}

// ---------- router ----------
function route() {
  const h = location.hash || "#/";
  window.scrollTo(0, 0);
  if (h.startsWith("#/r/")) return renderRecipe(h.slice(4));
  if (h === "#/add") return renderAdd();
  if (h === "#/shopping") return renderShopping();
  if (h === "#/settings") return renderSettings();
  renderList();
}

$("#tabbar").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  location.hash = { recipes: "#/", add: "#/add", shopping: "#/shopping" }[b.dataset.tab];
});
$("#back").onclick = () => (history.length > 1 ? history.back() : (location.hash = "#/"));
$("#settings-btn").onclick = () => (location.hash = "#/settings");
window.addEventListener("hashchange", route);

// ---------- ponte con l'app Android (APK) ----------
window.mestoloNative = {
  loading: (url) => showLoading(url, "Leggo il post da Instagram"),
  import: (url, text, image, fetchPage) => importRecipe({ url, text, image, fetchPage }),
  error: (url, msg) => renderAdd({ error: msg, url }),
};
window.dispatchEvent(new Event("mestolo-ready"));

// ---------- arrivo da "Condividi" (Android share target) ----------
const params = new URLSearchParams(location.search);
if (location.pathname === "/share") {
  const shared = { url: params.get("url") || "", text: [params.get("title"), params.get("text")].filter(Boolean).join("\n") };
  // Instagram mette il link nel campo "text": lo estraiamo
  if (!shared.url) {
    const m = shared.text.match(/https?:\/\/\S+/);
    if (m) { shared.url = m[0]; shared.text = shared.text.replace(m[0], "").trim(); }
  }
  history.replaceState(null, "", "/#/add");
  importRecipe(shared);
} else {
  route();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
