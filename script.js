const API = "https://www.themealdb.com/api/json/v1/1/";
const $ = (id) => document.getElementById(id);
let favorites = loadFavorites();
let current = [];
let showingFavorites = false;
let requestId = 0;

function loadFavorites() {
  try { return JSON.parse(localStorage.getItem("favorites")) || []; }
  catch { return []; }
}

function escapeHtml(text) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(text ?? "").replace(/[&<>"']/g, (c) => map[c]);
}

async function getMeals(path) {
  const res = await fetch(API + path);
  if (!res.ok) throw new Error("Request failed");
  const data = await res.json();
  return Array.isArray(data.meals) ? data.meals : [];
}

async function showMeals(path) {
  const id = ++requestId;
  showingFavorites = false;
  $("status").textContent = "Loading recipes...";
  $("results").innerHTML = "";
  try {
    const meals = await getMeals(path);
    if (id !== requestId) return; // a newer search has started
    render(meals, "No recipes found. Try another word, such as chicken or rice.");
  } catch {
    if (id === requestId) $("status").textContent = "Could not load recipes. Check your internet connection and try again.";
  }
}

function render(meals, emptyMessage) {
  current = meals;
  $("status").textContent = meals.length ? `${meals.length} recipe(s)` : emptyMessage;
  $("results").innerHTML = meals.map((m) => {
    const saved = favorites.some((f) => f.idMeal === m.idMeal);
    return `<article class="card">
      <img src="${escapeHtml(m.strMealThumb)}" alt="${escapeHtml(m.strMeal)}" loading="lazy">
      <h2>${escapeHtml(m.strMeal)}</h2>
      <div>
        <button data-view="${escapeHtml(m.idMeal)}">View recipe</button>
        <button data-fav="${escapeHtml(m.idMeal)}" aria-pressed="${saved}">${saved ? "Remove" : "Save"}</button>
      </div>
    </article>`;
  }).join("");
}

function toggleFavorite(id) {
  const index = favorites.findIndex((f) => f.idMeal === id);
  if (index >= 0) favorites.splice(index, 1);
  else {
    const { idMeal, strMeal, strMealThumb } = current.find((m) => m.idMeal === id);
    favorites.push({ idMeal, strMeal, strMealThumb });
  }
  try { localStorage.setItem("favorites", JSON.stringify(favorites)); } catch {}
  $("favCount").textContent = favorites.length;
  if (showingFavorites) showFavorites();
  else render(current, "");
}

function showFavorites() {
  requestId++;
  showingFavorites = true;
  render([...favorites], "No favorites yet. Press Save on a recipe to add it.");
}

async function openDetails(id) {
  $("detailsBody").textContent = "Loading...";
  $("details").showModal();
  try {
    const [m] = await getMeals("lookup.php?i=" + encodeURIComponent(id));
    const items = [];
    for (let i = 1; i <= 20; i++) {
      const name = m["strIngredient" + i]?.trim();
      if (name) items.push(`<li>${escapeHtml(m["strMeasure" + i])} ${escapeHtml(name)}</li>`);
    }
    const video = /^https:\/\//.test(m.strYoutube || "")
      ? `<p><a href="${escapeHtml(m.strYoutube)}" target="_blank" rel="noopener">Watch video</a></p>` : "";
    $("detailsBody").innerHTML = `
      <img src="${escapeHtml(m.strMealThumb)}" alt="">
      <h2>${escapeHtml(m.strMeal)}</h2>
      <p>${escapeHtml(m.strArea)} ${escapeHtml(m.strCategory)}</p>
      <h3>Ingredients</h3><ul>${items.join("")}</ul>
      <h3>Method</h3><p class="steps">${escapeHtml(m.strInstructions)}</p>${video}`;
  } catch {
    $("detailsBody").textContent = "Could not load this recipe. Close this window and try again.";
  }
}

$("searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("query").value.trim();
  if (!q) return;
  $("category").value = "";
  showMeals($("mode").value === "name"
    ? "search.php?s=" + encodeURIComponent(q)
    : "filter.php?i=" + encodeURIComponent(q.replace(/\s+/g, "_")));
});
$("category").addEventListener("change", (e) => {
  const c = e.target.value;
  showMeals(c ? "filter.php?c=" + encodeURIComponent(c) : "search.php?s=");
});
$("randomBtn").addEventListener("click", () => showMeals("random.php"));
$("favBtn").addEventListener("click", showFavorites);
$("closeBtn").addEventListener("click", () => $("details").close());
$("results").addEventListener("click", (e) => {
  const { view, fav } = e.target.dataset;
  if (view) openDetails(view);
  if (fav) toggleFavorite(fav);
});

async function init() {
  $("favCount").textContent = favorites.length;
  showMeals("search.php?s=");
  try {
    const list = await getMeals("list.php?c=list");
    list.forEach((c) => $("category").add(new Option(c.strCategory)));
  } catch {}
}
init();
