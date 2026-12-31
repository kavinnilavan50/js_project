const API = "https://www.themealdb.com/api/json/v1/1/";
const $ = id => document.getElementById(id);
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const url = u => /^https:\/\//.test(u || "") ? esc(u) : "";
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

let favs = load("recipe:favs", []), recent = load("recipe:recent", []), plan = load("recipe:plan", {});
let shop = load("recipe:shopping", []), pantry = load("recipe:pantry", []), views = load("recipe:views", {});
const cache = load("recipe:cache", {});
let results = [], shown = 12, offline = null, swapFrom = null, searchId = 0, matchId = 0;

/* ---------- normalising and matching ---------- */
const SYNONYMS = { "bell pepper": ["capsicum"], coriander: ["cilantro"], eggplant: ["brinjal", "aubergine"], "spring onion": ["scallion"], chickpea: ["garbanzo"] };
const single = w => /(ss|us)$/.test(w) ? w : w.replace(/ies$/, "y").replace(/oes$/, "o").replace(/s$/, "");
function norm(s) {
  let n = String(s).toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\b(fresh|chopped|large|small)\b/g, "")
    .trim().split(/\s+/).map(single).join(" ");
  for (const [main, alts] of Object.entries(SYNONYMS))
    for (const a of alts) n = n.replace(new RegExp(`\\b${a}\\b`), main);
  return n;
}
// "chicken" covers "chicken breast", but not "chicken stock"
const DERIVED = /\b(sauce|stock|vinegar|oil|powder|paste|noodle|flour|milk)$/;
function same(a, b) {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return ` ${long} `.includes(` ${short} `) && !DERIVED.test(long);
}
function matchScore(ingredients, have) {
  const mine = have.map(norm).filter(Boolean);
  const missing = ingredients.filter(i => !mine.some(h => same(norm(i.item), h))).map(i => i.item);
  const total = ingredients.length, matched = total - missing.length;
  return { matched, total, pct: total ? Math.round(matched / total * 100) : 0, missing };
}
const UNITS = { cup: "cup", cups: "cup", tbsp: "tbsp", tbs: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", g: "g", kg: "kg", ml: "ml", l: "l", oz: "oz", lb: "lb", lbs: "lb", clove: "clove", cloves: "clove" };
function ingredient(measure, item) {
  const m = String(measure || "").trim().replace("½", " 1/2").replace("¼", " 1/4").replace("¾", " 3/4").trim();
  const found = m.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)\s*([a-zA-Z]*)$/) || m.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)\s*([a-zA-Z]+)\b/);
  let qty = null, unit = "";
  if (found && (!found[2] || UNITS[found[2].toLowerCase()])) {
    qty = found[1].split(/\s+/).reduce((sum, p) => { const [a, b] = p.split("/"); return sum + a / (b || 1); }, 0);
    unit = UNITS[found[2].toLowerCase()] || "";
    if (found[0] !== m) qty = null; // extra words: keep the raw text
  }
  return { raw: `${m} ${item}`.trim(), measure: m, item, qty, unit };
}
function fromApi(m) {
  const ingredients = [];
  for (let i = 1; i <= 20; i++)
    if (m["strIngredient" + i]?.trim()) ingredients.push(ingredient(m["strMeasure" + i], m["strIngredient" + i].trim()));
  return { id: m.idMeal, title: m.strMeal, image: m.strMealThumb, cuisine: m.strArea || "", category: m.strCategory || "",
    tags: (m.strTags || "").split(",").filter(Boolean), time: null, servings: null, ingredients,
    steps: (m.strInstructions || "").split(/\r?\n+/).map(s => s.trim()).filter(s => s && !/^(step\s*)?\d+\.?$/i.test(s)),
    video: m.strYoutube, source: m.strSource };
}

/* ---------- data ---------- */
async function api(path) {
  const res = await fetch(API + path, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("Request failed");
  const data = await res.json();
  return Array.isArray(data.meals) ? data.meals : [];
}
async function samples() {
  if (!offline) {
    const rows = await (await fetch("data/recipes.json")).json();
    offline = rows.map(r => ({ ...r, image: "", ingredients: r.ingredients.map(x => ingredient(...x.split("|"))) }));
  }
  $("offline").hidden = false;
  return offline;
}
const keep = r => (cache[r.id] = r);
async function details(ids) {
  const out = await Promise.all(ids.map(async id => cache[id] || api("lookup.php?i=" + encodeURIComponent(id)).then(m => m[0] && keep(fromApi(m[0])))));
  return out.filter(Boolean);
}
async function search() {
  const id = ++searchId, q = $("q").value.trim(), byItem = $("mode").value === "i";
  const cat = $("cat").value, area = $("area").value;
  $("status").textContent = "Loading recipes…";
  let list;
  try {
    const enc = s => encodeURIComponent(s.replace(/\s+/g, "_"));
    const path = q ? (byItem ? "filter.php?i=" : "search.php?s=") + enc(q) : cat ? "filter.php?c=" + enc(cat) : area ? "filter.php?a=" + enc(area) : "search.php?s=";
    const meals = await api(path);
    // filter.php returns only names and images, so look up the rest (capped)
    list = meals[0] && !meals[0].strInstructions ? await details(meals.slice(0, 36).map(m => m.idMeal)) : meals.map(m => keep(fromApi(m)));
    $("offline").hidden = true;
  } catch {
    try {
      list = (await samples()).filter(r => !q || (byItem ? r.ingredients.some(i => same(norm(i.item), norm(q))) : r.title.toLowerCase().includes(q.toLowerCase())));
      list.forEach(keep);
    } catch { if (id === searchId) $("status").textContent = "No connection, and the sample file could not load. Run the app from a local server."; return; }
  }
  if (id !== searchId) return;
  results = list; shown = 12; showResults();
}
const MEAT = /\b(chicken|beef|pork|lamb|bacon|ham|fish|salmon|tuna|prawn|shrimp|sausage|turkey|duck|anchovy|gelatine|egg)\b/;
const isVeg = r => !r.ingredients.some(i => MEAT.test(norm(i.item)));

/* ---------- rendering ---------- */
const picture = r => url(r.image) ? `<img src="${url(r.image)}" alt="" loading="lazy">` : `<div class="noimg">${esc(r.title[0])}</div>`;
const card = (r, extra = "") => `<article class="card">${picture(r)}<h3>${esc(r.title)}</h3><p>${esc(r.cuisine)}, ${esc(r.category)}</p>${r.tags.length ? `<p><small>${esc(r.tags.join(", "))}</small></p>` : ""}${extra}<button data-view="${esc(r.id)}">View recipe</button></article>`;
function showResults() {
  const max = +$("time").value, cat = $("cat").value, area = $("area").value;
  const list = results.filter(r => (!cat || r.category === cat) && (!area || r.cuisine === area) && (!$("veg").checked || isVeg(r)) && (!max || !r.time || r.time <= max))
    .sort((a, b) => ($("sort").value === "pop" ? (views[b.id] || 0) - (views[a.id] || 0) : 0) || a.title.localeCompare(b.title));
  $("results").innerHTML = list.slice(0, shown).map(r => card(r)).join("");
  $("more").hidden = list.length <= shown;
  $("status").textContent = list.length ? `${list.length} recipes` : "No recipes found. Try another word or remove a filter.";
}
function showSaved() {
  const cards = ids => ids.map(i => cache[i]).filter(Boolean).map(r => card(r)).join("");
  $("favList").innerHTML = cards(favs) || "<p>Open a recipe and add it to favourites.</p>";
  $("recent").innerHTML = cards(recent) || "<p>Recipes you open appear here.</p>";
}

/* ---------- fridge ---------- */
async function showMatches() {
  const id = ++matchId;
  $("chips").innerHTML = pantry.map((p, i) => `<button data-unchip="${i}" aria-label="Remove ${esc(p)}">${esc(p)} ×</button>`).join("");
  if (!pantry.length) { $("matches").innerHTML = "<p>Add what you have to see matching recipes.</p>"; return; }
  $("matches").textContent = "Finding recipes…";
  let list;
  try {
    const hits = {};
    for (const p of pantry)
      (await api("filter.php?i=" + encodeURIComponent(norm(p).replace(/ /g, "_")))).forEach(m => hits[m.idMeal] = (hits[m.idMeal] || 0) + 1);
    list = await details(Object.keys(hits).sort((a, b) => hits[b] - hits[a]).slice(0, 30));
    $("offline").hidden = true;
  } catch {
    try { list = await samples(); list.forEach(keep); } catch { list = []; }
  }
  if (id !== matchId) return;
  const ranked = list.map(r => ({ r, s: matchScore(r.ingredients, pantry) })).filter(x => x.s.matched)
    .sort((a, b) => b.s.pct - a.s.pct || b.s.matched - a.s.matched);
  $("matches").innerHTML = ranked.map(({ r, s }) => card(r, `<p><b>${s.pct}% match</b> (${s.matched} of ${s.total})</p><p>Missing: ${esc(s.missing.join(", ") || "nothing")}</p>`)).join("") || "<p>No matches. Try a more common ingredient.</p>";
}

/* ---------- meal plan and shopping ---------- */
const MEALS = ["breakfast", "lunch", "dinner"];
const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() + i);
  return { key: d.toLocaleDateString("en-CA"), label: d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) }; });
const GROUPS = { Vegetables: /onion|tomato|potato|garlic|pepper$|carrot|spinach|ginger|chilli|coriander|eggplant|lemon|lime|mushroom|pea\b/, Dairy: /milk|butter|cheese|cream|yogurt|yoghurt|paneer|parmesan/, "Meat and fish": MEAT };
function buildShoppingList(recipes) {
  const out = new Map();
  for (const i of recipes.flatMap(r => r.ingredients)) {
    const item = norm(i.item), key = item + "|" + i.unit;
    const e = out.get(key) || { key, text: item, unit: i.unit, sum: 0, other: [] };
    if (i.qty != null) e.sum += i.qty; else if (i.measure) e.other.push(i.measure);
    out.set(key, e);
  }
  return [...out.values()].map(e => ({ key: e.key, text: e.text,
    qty: [e.sum ? `${+e.sum.toFixed(2)} ${e.unit}`.trim() : "", ...new Set(e.other)].filter(Boolean).join(" + "),
    group: /powder|sauce|stock|paste|oil|black pepper/.test(e.text) ? "Pantry" : Object.keys(GROUPS).find(g => GROUPS[g].test(e.text)) || "Pantry",
    have: shop.some(s => s.key === e.key && s.have) }));
}
function showPlan() {
  $("week").innerHTML = days.map(d => `<div class="day"><b>${d.label}</b>${MEALS.map(m => {
    const r = cache[plan[d.key]?.[m]], at = `${d.key}|${m}`;
    return `<div class="slot"><small>${m}</small><br>${r ? `<button data-view="${esc(r.id)}">${esc(r.title)}</button> <button data-swap="${at}">${swapFrom === at ? "Cancel swap" : swapFrom ? "Swap here" : "Swap"}</button> <button data-remove="${at}">Remove</button>` : swapFrom ? `<button data-swap="${at}">Move here</button>` : "Empty"}</div>`;
  }).join("")}</div>`).join("");
  shop = buildShoppingList(days.flatMap(d => MEALS.map(m => cache[plan[d.key]?.[m]])).filter(Boolean));
  save("recipe:shopping", shop);
  $("shop").innerHTML = ["Vegetables", "Dairy", "Meat and fish", "Pantry"].map(g => {
    const items = shop.filter(s => s.group === g);
    return items.length ? `<h3>${g}</h3>${items.map(s => `<div><label><input type="checkbox" data-have="${esc(s.key)}" ${s.have ? "checked" : ""}> ${esc(s.text)} ${esc(s.qty)}</label></div>`).join("")}` : "";
  }).join("") || "<p>Add recipes to the plan from any recipe page.</p>";
}

/* ---------- recipe detail ---------- */
function open(id) {
  const r = cache[id];
  if (!r) return;
  recent = [id, ...recent.filter(x => x !== id)].slice(0, 8);
  views[id] = (views[id] || 0) + 1;
  save("recipe:recent", recent); save("recipe:views", views); save("recipe:cache", cache);
  $("body").innerHTML = `${picture(r)}<h2>${esc(r.title)}</h2><p>${esc(r.cuisine)}, ${esc(r.category)}${r.time ? `, ${+r.time} minutes` : ""}${r.servings ? `, serves ${+r.servings}` : ""}</p>
    <button data-fav="${esc(id)}">${favs.includes(id) ? "Remove from favourites" : "Add to favourites"}</button>
    <div class="row"><select id="day" aria-label="Day">${days.map(d => `<option value="${d.key}">${d.label}</option>`).join("")}</select><select id="meal" aria-label="Meal">${MEALS.map(m => `<option>${m}</option>`).join("")}</select><button data-plan="${esc(id)}">Add to plan</button></div>
    <h3>Ingredients (tick what you have)</h3>${r.ingredients.map(i => `<div><label><input type="checkbox"> ${esc(i.raw)}</label></div>`).join("")}
    <h3>Method</h3><ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
    <p><small>Nutrition and calorie data are not provided by this recipe source.</small></p>
    ${url(r.video) ? `<a href="${url(r.video)}" target="_blank" rel="noopener">Watch video</a>` : ""}`;
  $("dlg").showModal();
}

/* ---------- events ---------- */
function tab(name) {
  document.querySelectorAll("section").forEach(s => s.hidden = s.id !== name);
  document.querySelectorAll("nav button").forEach(b => b.toggleAttribute("aria-current", b.dataset.tab === name));
  $("status").hidden = name !== "explore";
  if (name === "plan") showPlan();
  if (name === "favs") showSaved();
  if (name === "fridge") showMatches();
}
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.tab) tab(d.tab);
  if (d.view) open(d.view);
  if ("close" in d) $("dlg").close();
  if (d.fav) {
    favs = favs.includes(d.fav) ? favs.filter(x => x !== d.fav) : [...favs, d.fav];
    save("recipe:favs", favs); save("recipe:cache", cache); showSaved();
    b.textContent = favs.includes(d.fav) ? "Remove from favourites" : "Add to favourites";
  }
  if (d.plan) {
    (plan[$("day").value] ||= {})[$("meal").value] = d.plan;
    save("recipe:plan", plan); save("recipe:cache", cache); showPlan(); b.textContent = "Added to plan";
  }
  if (d.remove) { const [day, m] = d.remove.split("|"); delete plan[day][m]; swapFrom = null; save("recipe:plan", plan); showPlan(); }
  if (d.swap) {
    if (!swapFrom) swapFrom = d.swap;
    else {
      const [a, m] = swapFrom.split("|"), [c, n] = d.swap.split("|");
      const first = plan[a]?.[m], second = plan[c]?.[n];
      (plan[a] ||= {})[m] = second; (plan[c] ||= {})[n] = first;
      swapFrom = null; save("recipe:plan", plan);
    }
    showPlan();
  }
  if (d.unchip) { pantry.splice(+d.unchip, 1); save("recipe:pantry", pantry); showMatches(); }
  if ("random" in d) api("random.php").then(m => keep(fromApi(m[0]))).catch(async () => { const s = await samples(); return keep(s[Math.floor(Math.random() * s.length)]); }).then(r => open(r.id));
});
$("search").onsubmit = e => { e.preventDefault(); search(); };
$("add").onsubmit = e => {
  e.preventDefault();
  pantry = [...new Set([...pantry, ...$("ing").value.split(",").map(s => s.trim().toLowerCase()).filter(Boolean)])];
  $("ing").value = ""; save("recipe:pantry", pantry); showMatches();
};
$("cat").onchange = $("area").onchange = () => { $("q").value = ""; search(); };
$("veg").onchange = $("time").oninput = $("sort").onchange = showResults;
$("more").onclick = () => { shown += 12; showResults(); };
$("shop").onchange = e => { const s = shop.find(x => x.key === e.target.dataset.have); if (s) { s.have = e.target.checked; save("recipe:shopping", shop); } };
$("copy").onclick = async () => {
  try { await navigator.clipboard.writeText(shop.map(s => `${s.have ? "[x]" : "[ ]"} ${s.text} ${s.qty}`).join("\n")); $("copy").textContent = "Copied"; }
  catch { $("copy").textContent = "Copy failed"; }
  setTimeout(() => $("copy").textContent = "Copy list", 2000);
};
$("print").onclick = () => print();

async function fill(path, field, select) {
  let names;
  try { names = (await api(path)).map(x => x[field]); }
  catch { names = [...new Set((await samples()).map(r => r[select === "cat" ? "category" : "cuisine"]))]; }
  names.sort().forEach(n => $(select).add(new Option(n)));
}
// bring over favourites saved by the earlier version
load("favorites", []).forEach(f => { if (!favs.includes(f.idMeal)) details([f.idMeal]).then(([r]) => { if (r) { favs.push(r.id); save("recipe:favs", favs); save("recipe:cache", cache); } }).catch(() => {}); });
tab("explore"); search();
fill("list.php?c=list", "strCategory", "cat").catch(() => {});
fill("list.php?a=list", "strArea", "area").catch(() => {});
