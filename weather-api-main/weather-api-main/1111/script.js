const $ = (id) => document.getElementById(id);
const status = $("status");
let current = null;          // { place, weather } of the city on screen
let map = null, marker = null;

// ---------- Helpers ----------
// WMO weather codes from Open-Meteo -> text and page theme
function describe(code) {
  if (code === 0) return ["Clear sky", "sunny"];
  if (code <= 3) return ["Partly cloudy", ""];
  if (code === 45 || code === 48) return ["Fog", ""];
  if (code >= 51 && code <= 57) return ["Drizzle", "rainy"];
  if (code >= 61 && code <= 67) return ["Rain", "rainy"];
  if (code >= 71 && code <= 77) return ["Snow", "snowy"];
  if (code >= 80 && code <= 82) return ["Rain showers", "rainy"];
  if (code === 85 || code === 86) return ["Snow showers", "snowy"];
  if (code >= 95) return ["Thunderstorm", "stormy"];
  return ["Unknown", ""];
}
const placeLabel = (p) => p.name + (p.country ? ", " + p.country : "");
const placeId = (p) => Number(p.latitude).toFixed(2) + "," + Number(p.longitude).toFixed(2);

// ---------- API calls ----------
// 1) City name -> coordinates (Open-Meteo Geocoding)
async function findCity(name) {
  const url = "https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=" + encodeURIComponent(name);
  const res = await fetch(url);
  if (!res.ok) throw new Error("Geocoding request failed");
  const data = await res.json();
  if (!data.results || !data.results.length) throw new Error("City \"" + name + "\" not found. Check the spelling and try again.");
  return data.results[0];
}

// 2) Coordinates -> current weather + 5-day forecast (Open-Meteo Forecast)
async function getWeather(lat, lon) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
    "&forecast_days=5&timezone=auto";
  const res = await fetch(url);
  if (!res.ok) throw new Error("Weather request failed");
  return res.json();
}

// 3) Coordinates -> city name (used for "My location" and the map)
async function reverseName(lat, lon) {
  try {
    const res = await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en&latitude=" + lat + "&longitude=" + lon);
    const d = await res.json();
    const name = d.city || d.locality || d.principalSubdivision;
    if (name) return { name, country: d.countryName || "", latitude: lat, longitude: lon };
  } catch (e) { /* fall through */ }
  return { name: lat.toFixed(2) + ", " + lon.toFixed(2), country: "", latitude: lat, longitude: lon };
}

// 4) City photo from Wikipedia (page summary has a thumbnail)
async function showPhoto(name) {
  const img = $("photo");
  img.hidden = true;
  try {
    const res = await fetch("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(name.replace(/ /g, "_")));
    if (!res.ok) return;
    const d = await res.json();
    if (d.type === "disambiguation" || !d.thumbnail) return;
    img.src = d.thumbnail.source.replace(/\/\d+px-/, "/960px-");
    img.alt = "Photo of " + name;
    img.onload = () => { img.hidden = false; };
    img.onerror = () => { img.hidden = true; };
  } catch (e) { /* the photo is optional */ }
}

// ---------- Clothing and umbrella advice ----------
function advice(w) {
  const c = w.current, d = w.daily;
  const feels = c.apparent_temperature, code = c.weather_code;
  const rainChance = d.precipitation_probability_max[0] || 0;
  const raining = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  const snowing = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const tips = [];

  if (feels <= -10) tips.push("Very cold: heavy winter coat, hat, scarf and gloves.");
  else if (feels <= 0) tips.push("Freezing: warm coat, hat and gloves.");
  else if (feels <= 10) tips.push("Cold: a jacket or coat and a sweater.");
  else if (feels <= 18) tips.push("Cool: a light jacket or a hoodie.");
  else if (feels <= 25) tips.push("Pleasant: a T-shirt or a light shirt is enough.");
  else tips.push("Hot: light clothes, a hat, water and sunscreen.");

  if (raining || rainChance >= 50) tips.push("Take an umbrella (chance of rain today: " + rainChance + "%).");
  else tips.push("No umbrella needed (chance of rain today: " + rainChance + "%).");
  if (snowing) tips.push("Snow: wear waterproof shoes.");
  if (c.wind_speed_10m >= 30) tips.push("Strong wind: wear a windproof layer.");
  return tips;
}

// ---------- Favorites (saved in the browser) ----------
function loadFavs() {
  try { return JSON.parse(localStorage.getItem("weather.favorites")) || []; } catch (e) { return []; }
}
function saveFavs(list) {
  try { localStorage.setItem("weather.favorites", JSON.stringify(list)); } catch (e) { /* storage blocked */ }
}
function renderFavs() {
  const box = $("favs");
  box.textContent = "";
  loadFavs().forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = p.name;
    b.title = placeLabel(p);
    b.onclick = () => showPlace(p);
    box.appendChild(b);
  });
}
$("favBox").addEventListener("change", (e) => {
  if (!current) return;
  const p = current.place;
  let list = loadFavs().filter((f) => placeId(f) !== placeId(p));
  if (e.target.checked) list.push({ name: p.name, country: p.country || "", latitude: p.latitude, longitude: p.longitude });
  saveFavs(list);
  renderFavs();
});

// ---------- Rendering ----------
function render(place, w) {
  const c = w.current, u = w.current_units;
  const [text, theme] = describe(c.weather_code);
  document.body.className = theme;
  $("place").textContent = placeLabel(place);
  $("temp").textContent = Math.round(c.temperature_2m) + u.temperature_2m;
  $("cond").textContent = text;
  $("feels").textContent = Math.round(c.apparent_temperature) + u.apparent_temperature;
  $("hum").textContent = c.relative_humidity_2m + u.relative_humidity_2m;
  $("wind").textContent = Math.round(c.wind_speed_10m) + " " + u.wind_speed_10m;
  $("favBox").checked = loadFavs().some((f) => placeId(f) === placeId(place));

  const tipList = $("tipList");
  tipList.textContent = "";
  advice(w).forEach((t) => { const li = document.createElement("li"); li.textContent = t; tipList.appendChild(li); });

  const days = $("days");
  days.textContent = "";
  w.daily.time.forEach((iso, i) => {
    const el = document.createElement("div");
    el.className = "day";
    const d = document.createElement("div"); d.className = "d";
    d.textContent = i === 0 ? "Today" : new Date(iso + "T12:00").toLocaleDateString("en", { weekday: "short" });
    const cnd = document.createElement("div"); cnd.className = "c"; cnd.textContent = describe(w.daily.weather_code[i])[0];
    const t = document.createElement("div"); t.className = "t";
    t.textContent = Math.round(w.daily.temperature_2m_max[i]) + "\u00B0 ";
    const low = document.createElement("span"); low.textContent = Math.round(w.daily.temperature_2m_min[i]) + "\u00B0";
    t.appendChild(low);
    el.append(d, cnd, t);
    days.appendChild(el);
  });

  $("cmpResult").textContent = "";
  $("now").hidden = false;
}

// Load weather for a known place and show everything
async function showPlace(place) {
  status.textContent = "Loading...";
  try {
    const weather = await getWeather(place.latitude, place.longitude);
    current = { place, weather };
    render(place, weather);
    showPhoto(place.name);
    status.textContent = "";
  } catch (err) {
    $("now").hidden = true;
    status.textContent = err.message || "Something went wrong. Check your connection and try again.";
  }
}

// ---------- Search ----------
$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("city").value.trim();
  if (!name) return;
  status.textContent = "Loading...";
  try {
    await showPlace(await findCity(name));
  } catch (err) {
    $("now").hidden = true;
    status.textContent = err.message;
  }
});

// ---------- My location ----------
$("locate").addEventListener("click", () => {
  if (!navigator.geolocation) { status.textContent = "Your browser does not support location."; return; }
  status.textContent = "Finding your location...";
  navigator.geolocation.getCurrentPosition(
    async (pos) => showPlace(await reverseName(pos.coords.latitude, pos.coords.longitude)),
    () => { status.textContent = "Location is blocked. Allow location access in the browser, or search by city name."; },
    { timeout: 10000 }
  );
});

// ---------- Search on the map (Leaflet + OpenStreetMap) ----------
$("mapToggle").addEventListener("click", () => {
  const box = $("map");
  const open = box.hidden;
  box.hidden = !open;
  $("mapToggle").setAttribute("aria-expanded", open);
  if (!open) return;
  if (typeof L === "undefined") { status.textContent = "The map could not load. Check your connection."; box.hidden = true; return; }
  if (!map) {
    map = L.map("map").setView([42.87, 74.59], 4);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18, attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
    map.on("click", async (e) => {
      const { lat, lng } = e.latlng;
      if (marker) marker.setLatLng(e.latlng); else marker = L.marker(e.latlng).addTo(map);
      status.textContent = "Loading...";
      await showPlace(await reverseName(lat, lng));
    });
  }
  setTimeout(() => map.invalidateSize(), 50);
  status.textContent = "Click any point on the map to see its weather.";
});

// ---------- Compare two cities ----------
$("cmpForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("cmpCity").value.trim();
  const out = $("cmpResult");
  if (!name || !current) return;
  out.textContent = "Loading...";
  try {
    const place2 = await findCity(name);
    const w2 = await getWeather(place2.latitude, place2.longitude);
    const a = current, b = { place: place2, weather: w2 };
    const u = a.weather.current_units;
    const rows = [
      ["Conditions", (x) => describe(x.weather.current.weather_code)[0]],
      ["Temperature", (x) => Math.round(x.weather.current.temperature_2m) + u.temperature_2m],
      ["Feels like", (x) => Math.round(x.weather.current.apparent_temperature) + u.apparent_temperature],
      ["Humidity", (x) => x.weather.current.relative_humidity_2m + u.relative_humidity_2m],
      ["Wind", (x) => Math.round(x.weather.current.wind_speed_10m) + " " + u.wind_speed_10m],
      ["Today high / low", (x) => Math.round(x.weather.daily.temperature_2m_max[0]) + "\u00B0 / " + Math.round(x.weather.daily.temperature_2m_min[0]) + "\u00B0"],
      ["Chance of rain", (x) => (x.weather.daily.precipitation_probability_max[0] || 0) + "%"]
    ];
    const table = document.createElement("table");
    const head = table.insertRow();
    ["", a.place.name, b.place.name].forEach((t) => { const th = document.createElement("th"); th.textContent = t; head.appendChild(th); });
    rows.forEach(([label, fn]) => {
      const tr = table.insertRow();
      tr.insertCell().textContent = label;
      tr.insertCell().textContent = fn(a);
      tr.insertCell().textContent = fn(b);
    });
    const diff = a.weather.current.temperature_2m - b.weather.current.temperature_2m;
    const verdict = document.createElement("div");
    verdict.className = "verdict";
    verdict.textContent = Math.abs(diff) < 0.5
      ? "Both cities have about the same temperature."
      : (diff > 0 ? a.place.name : b.place.name) + " is warmer by " + Math.abs(Math.round(diff)) + "\u00B0.";
    out.textContent = "";
    out.append(table, verdict);
  } catch (err) {
    out.textContent = err.message || "Could not compare. Try again.";
  }
});

// ---------- Start ----------
renderFavs();
$("city").value = "Bishkek";
$("form").requestSubmit();

const toggleBtn = document.getElementById('theme-toggle');
const htmlElement = document.documentElement;

// 1. Проверяем сохранённую тему в localStorage или системные настройки
const savedTheme = localStorage.getItem('theme');
const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

if (savedTheme === 'dark' || (!savedTheme && systemPrefersDark)) {
  htmlElement.setAttribute('data-theme', 'dark');
}

// 2. Обработчик клика по кнопке
toggleBtn.addEventListener('click', () => {
  const isDark = htmlElement.getAttribute('data-theme') === 'dark';

  if (isDark) {
    htmlElement.removeAttribute('data-theme');
    localStorage.setItem('theme', 'light');
  } else {
    htmlElement.setAttribute('data-theme', 'dark');
    localStorage.setItem('theme', 'dark');
  }
});
