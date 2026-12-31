# Recipe Finder
HTML, CSS and JavaScript app using TheMealDB (https://www.themealdb.com), test key "1".
Recipe data and images belong to TheMealDB and its sources; check its terms before reuse.

## Run
`python -m http.server` in this folder, then open http://localhost:8000.
(Opening index.html directly works online, but the offline samples need a server.)

## Deploy
Netlify or Vercel: upload this folder. No build step.

## Test
- Fridge: chicken, rice, soy sauce. Check ranking and missing items.
- DevTools > block www.themealdb.com > reload: "Offline samples" appears.

## Limits
No calorie data. Cook time exists only for offline samples. "Popular" means most viewed on this device.
Vegetarian filter is guessed from ingredient names (eggs count as non-vegetarian).
