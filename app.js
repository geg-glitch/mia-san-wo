/**
 * Bayern ÖPNV Live – Kostenlose iOS/Android Web-App (PWA)
 * Funktioniert 0 € direkt auf GitHub Pages (via Transitous GTFS-RT mit vollem CORS)
 * oder auf Cloudflare Pages (bevorzugt DEFAS Bayern über /api/defas, Fallback Transitous).
 */

const CATEGORIES = [
  { key: "ALL", label: "Alle" },
  { key: "UBahn", label: "U-Bahn" },
  { key: "SBahn", label: "S-Bahn" },
  { key: "Tram", label: "Tram" },
  { key: "Bus", label: "Bus" },
  { key: "RBahn", label: "Regio" },
  { key: "Fern", label: "Fern" },
];

const QUICK_CITIES = [
  { name: "Nürnberg Hbf", lat: 49.4456, lon: 11.0822 },
  { name: "München Marienplatz", lat: 48.1372, lon: 11.5755 },
  { name: "Augsburg Königsplatz", lat: 48.3655, lon: 10.8944 },
  { name: "Würzburg Hbf", lat: 49.8018, lon: 9.9358 },
  { name: "Regensburg Hbf", lat: 49.0117, lon: 12.0996 },
];

const TRANSITOUS_BASE = "https://api.transitous.org";
const FAV_STORAGE_KEY = "bayern_oepnv_favorites_v1";
const PREFS_STORAGE_KEY = "bayern_oepnv_prefs_v1";
const LAST_LOC_STORAGE_KEY = "bayern_oepnv_last_loc_v1";

const RADIUS_OPTIONS = [600, 1200, 2500];

const state = {
  mode: "nearby", // "nearby" | "stop"
  coords: { lat: 49.4456, lon: 11.0822, source: "fallback", label: "Nürnberg", accuracy: null },
  selectedStop: null,
  activeCategory: "ALL",
  groupBy: "category", // "category" | "stop"
  searchRadius: 1200,
  showClockTime: true,
  stopsData: [],
  currentCity: "",
  currentDistrict: "",
  gpsErrorReason: "",
  weather: null,
  updatedAt: null,
  sourceName: "",
  loading: false,
  error: null,
  defasProxyAvailable: null, // null = unbekannt, true/false nach erstem Test
  favorites: [],
};

// ================= DOM =================
const el = {
  gpsBtn: document.getElementById("gpsBtn"),
  locDot: document.getElementById("locDot"),
  locationTitle: document.getElementById("locationTitle"),
  weatherPill: document.getElementById("weatherPill"),
  weatherIcon: document.getElementById("weatherIcon"),
  weatherTemp: document.getElementById("weatherTemp"),
  weatherRain: document.getElementById("weatherRain"),
  refreshBtn: document.getElementById("refreshBtn"),
  searchInput: document.getElementById("searchInput"),
  clearSearchBtn: document.getElementById("clearSearchBtn"),
  searchResults: document.getElementById("searchResults"),
  favoritesBar: document.getElementById("favoritesBar"),
  categoryBar: document.getElementById("categoryBar"),
  viewCatBtn: document.getElementById("viewCatBtn"),
  viewStopBtn: document.getElementById("viewStopBtn"),
  radiusBtn: document.getElementById("radiusBtn"),
  timeModeBtn: document.getElementById("timeModeBtn"),
  content: document.getElementById("content"),
  statusText: document.getElementById("statusText"),
  sourceTag: document.getElementById("sourceTag"),
};

// ================= HILFSFUNKTIONEN =================
function loadPrefs() {
  try {
    const savedFavs = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || "[]");
    if (Array.isArray(savedFavs)) state.favorites = savedFavs;
  } catch (e) {}
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_STORAGE_KEY) || "{}");
    if (p.groupBy === "stop" || p.groupBy === "category") state.groupBy = p.groupBy;
    if (typeof p.showClockTime === "boolean") state.showClockTime = p.showClockTime;
    if (RADIUS_OPTIONS.includes(p.searchRadius)) state.searchRadius = p.searchRadius;
  } catch (e) {}
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        groupBy: state.groupBy,
        showClockTime: state.showClockTime,
        searchRadius: state.searchRadius,
      })
    );
  } catch (e) {}
}

function saveFavorites() {
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(state.favorites));
  } catch (e) {}
}

function isFavorite(stopId) {
  return state.favorites.some((f) => f.id === stopId);
}

function toggleFavorite(stop) {
  if (isFavorite(stop.id)) {
    state.favorites = state.favorites.filter((f) => f.id !== stop.id);
  } else {
    state.favorites.unshift({
      id: stop.id,
      name: stop.name,
      city: stop.city || state.currentCity || "",
      lat: stop.lat,
      lon: stop.lon,
      provider: stop.provider || "transitous",
    });
    state.favorites = state.favorites.slice(0, 8);
  }
  saveFavorites();
  renderFavorites();
  renderContent();
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(meters) {
  if (typeof meters !== "number" || isNaN(meters)) return "";
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 10) * 10} m`;
}

function formatClock(date) {
  return date.toLocaleTimeString("de-DE", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanText(str) {
  return String(str || "")
    .replace(/\s*_\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCity(city) {
  return cleanText(city)
    .replace(/\s*\((?:Bayern|Bay\.?|Mittelfr\.?|Oberbay\.?|Schwaben|Oberfr\.?|Unterfr\.?|OPf\.?|Niederbay\.?)\)\s*$/i, "")
    .trim();
}

function cleanDirection(dir, currentCity) {
  let cleaned = cleanText(dir);
  if (currentCity) {
    const esc = currentCity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stripped = cleaned.replace(new RegExp(`^${esc}(?:,\\s+|\\s+)`, "i"), "").trim();
    if (
      stripped.length >= 5 &&
      !/^(hbf|bf|bahnhof|ost|west|nord|süd|mitte)\b/i.test(stripped)
    ) {
      cleaned = stripped;
    }
  }
  return cleaned;
}

function getBadgeBg(product, line, city) {
  const l = String(line || "").toUpperCase();
  if (product === "UBahn") {
    if (/münchen/i.test(city || "")) {
      const mvg = {
        U1: "#438136",
        U2: "#C40C37",
        U3: "#F36E31",
        U4: "#0AB38D",
        U5: "#B8740E",
        U6: "#006CB3",
        U7: "#9F1239",
        U8: "#D97706",
      };
      if (mvg[l]) return mvg[l];
    } else {
      const vag = { U1: "#1D4ED8", U2: "#DC2626", U3: "#0891B2" };
      if (vag[l]) return vag[l];
    }
    return "#1D4ED8";
  }
  if (product === "SBahn") return "#16A34A";
  if (product === "Tram") return "#E11D48";
  if (product === "Bus") return "#0284C7";
  if (product === "Fern") return "#991B1B";
  return "#475569";
}

function getStatusClass(dep) {
  if (dep.cancelled) return "st-late";
  if (!dep.hasLive) return "st-plan";
  if (dep.delayMin >= 3) return "st-late";
  if (dep.delayMin >= 1) return "st-warn";
  if (dep.delayMin < 0) return "st-early";
  return "st-on";
}

function cleanStopDisplay(name, currentCity) {
  let cleaned = cleanText(name);
  if (currentCity) {
    const esc = currentCity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stripped = cleaned
      .replace(new RegExp(`^${esc}(?:,\\s+|\\s+)`, "i"), "")
      .replace(new RegExp(`\\s*\\(${esc}\\)\\s*$`, "i"), "")
      .trim();
    if (
      stripped.length >= 4 &&
      !/^(hbf|bf|bahnhof|ost|west|nord|süd|mitte)\b/i.test(stripped)
    ) {
      cleaned = stripped;
    }
  }
  return cleaned;
}

function mapTransitousProduct(mode, line, agencyName) {
  const m = String(mode || "").toUpperCase();
  const l = String(line || "").trim();
  const ag = String(agencyName || "").trim();

  // 1. Linienpräfixe sind am zuverlässigsten (auch bei fehlerhaften DELFI-routeTypes)
  if (/^(ICE|IC|EC|ECE|RJ|RJX|NJ|EN|FLX|WB)\b/i.test(l)) return "Fern";
  if (/^U\d/i.test(l) || /u-bahn/i.test(ag)) return "UBahn";
  if (/^S\d/i.test(l) || /s-bahn/i.test(ag)) return "SBahn";
  if (/^(RE|RB|BRB|ALX|AG|MEX|OPB|EB|STB|WFB|MRB|BOB|BLB|FEX)\b/i.test(l)) {
    return "RBahn";
  }

  // 2. Betreibername korrigiert fehlerhafte DELFI-Modi (z. B. "Bus Nürnberg" mit mode=TRAM)
  if (/\b(bus|omnibus|stadtbus|regionalbus|rufbus|ast|sev)\b/i.test(ag)) {
    return "Bus";
  }
  if (/\b(tram|straßenbahn|strassenbahn|stadtbahn)\b/i.test(ag)) {
    return "Tram";
  }

  // 3. Fallback auf GTFS/Transitous-Mode
  if (m === "SUBWAY") return "UBahn";
  if (m === "METRO" || m === "SUBURBAN") return "SBahn";
  if (m === "TRAM") return "Tram";
  if (m === "BUS" || m === "COACH") return "Bus";
  if (m === "HIGHSPEED_RAIL" || m === "LONG_DISTANCE") return "Fern";
  if (m === "REGIONAL_RAIL" || m === "REGIONAL_FAST_RAIL" || m === "RAIL") {
    return "RBahn";
  }
  return "Bus";
}

function mapDefasProduct(transport, line) {
  const cls =
    transport && transport.product && typeof transport.product.class === "number"
      ? transport.product.class
      : -1;
  const tt = String((transport && transport.properties && transport.properties.trainType) || "").toUpperCase();
  if (/^(ICE|IC|EC|ECE|RJ|RJX|NJ|EN|FLX|WB)$/.test(tt) || /^(ICE|IC|EC|RJ|NJ)\b/i.test(line)) {
    return "Fern";
  }
  if (cls === 2 || /^U\d/i.test(line)) return "UBahn";
  if (cls === 1 || /^S\d/i.test(line)) return "SBahn";
  if (cls === 3 || cls === 4 || cls === 8) return "Tram";
  if (cls === 0 || (cls >= 13 && cls <= 16)) return "RBahn";
  return "Bus";
}

function extractDefasLine(transport) {
  if (!transport) return "?";
  const dis = String(transport.disassembledName || "").trim();
  const num = String(transport.number || "").trim();
  const tt = String((transport.properties && transport.properties.trainType) || "").trim();
  if (/^(ICE|IC|EC|ECE|RJ|RJX|NJ|EN|FLX|WB)$/i.test(tt) && /^\d+[a-z]?$/i.test(num)) {
    return `${tt.toUpperCase()} ${num}`;
  }
  let lbl = dis || num || String(transport.name || "").trim();
  if (/^\d+$/.test(lbl) && /^(RE|RB|MEX|BRB|ALX|AG|EB|OPB|STB|WFB|S)$/i.test(tt)) {
    lbl = `${tt.toUpperCase()}${lbl}`;
  }
  return cleanText(lbl) || "?";
}

function deduplicateAndSort(rawList) {
  const now = Date.now();
  const maxMs = 90 * 60 * 1000;
  const filtered = rawList.filter((d) => {
    const diffMs = d.actualTime.getTime() - now;
    return diffMs >= -15000 && diffMs <= maxMs;
  });

  const seen = new Map();
  for (const dep of filtered) {
    const key = `${dep.stopId}|${dep.line}|${dep.direction}|${dep.actualTime.getTime()}`;
    const prev = seen.get(key);
    if (!prev || (!prev.hasLive && dep.hasLive) || (!prev.cancelled && dep.cancelled)) {
      seen.set(key, dep);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.actualTime - b.actualTime);
}

// ================= WETTER (Open-Meteo) =================
function weatherEmoji(code) {
  if (code === 0 || code === 1) return "☀️";
  if (code === 2) return "⛅";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if (code >= 51 && code <= 67) return "🌧️";
  if (code >= 71 && code <= 77) return "❄️";
  if (code >= 80 && code <= 82) return "🌦️";
  if (code >= 95) return "⛈️";
  return "⛅";
}

async function fetchWeather(lat, lon) {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,weather_code&daily=precipitation_probability_max&timezone=Europe%2FBerlin&forecast_days=1`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      temp: Math.round(data.current.temperature_2m),
      code: data.current.weather_code,
      rainProb: (data.daily && data.daily.precipitation_probability_max && data.daily.precipitation_probability_max[0]) || 0,
    };
  } catch (e) {
    return null;
  }
}

// ================= API 1: DEFAS Proxy (Cloudflare Pages, falls aktiv) =================
async function tryDefasNearby(lat, lon) {
  if (state.defasProxyAvailable === false) return null;
  try {
    const baseRadius = state.searchRadius || 1200;
    let stops = await defasCoord(lat, lon, baseRadius);
    if (stops.length < 4 && baseRadius < 2500) {
      const expanded = await defasCoord(lat, lon, Math.max(baseRadius * 2, 2000));
      if (expanded.length > stops.length) stops = expanded;
    }
    state.defasProxyAvailable = true;

    const candidates = stops.slice(0, 10);
    const groups = await Promise.all(candidates.map((s) => defasDepartures(s)));
    const active = groups.filter((g) => g.departures.length > 0).slice(0, 8);
    const city = active.length > 0 ? active[0].stop.city : stops[0] ? stops[0].city : "";
    return { stopsData: active, currentCity: city, sourceName: "DEFAS Bayern" };
  } catch (e) {
    state.defasProxyAvailable = false;
    return null;
  }
}

async function defasCoord(lat, lon, radius) {
  const qs = new URLSearchParams({
    endpoint: "XML_COORD_REQUEST",
    outputFormat: "rapidJSON",
    coord: `${lon.toFixed(6)}:${lat.toFixed(6)}:WGS84[dd.ddddd]`,
    coordOutputFormat: "WGS84[dd.ddddd]",
    max: "18",
    inclFilter: "1",
    radius_1: String(radius),
    type_1: "STOP",
  });
  const res = await fetch(`./api/defas?${qs.toString()}`);
  if (!res.ok) throw new Error("No DEFAS proxy");
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("json")) throw new Error("Not JSON");
  const data = await res.json();
  if (!data || !Array.isArray(data.locations)) throw new Error("Invalid DEFAS");

  return data.locations
    .filter((s) => s && s.id && s.type === "stop")
    .map((s) => {
      const sLat = Array.isArray(s.coord) ? s.coord[0] : lat;
      const sLon = Array.isArray(s.coord) ? s.coord[1] : lon;
      const dist = Math.round(haversineMeters(lat, lon, sLat, sLon));
      return {
        id: s.id,
        name: cleanText(s.name),
        city: normalizeCity(s.parent && s.parent.name),
        lat: sLat,
        lon: sLon,
        distance: dist,
        walkMin: Math.ceil(dist / 75),
        provider: "defas",
      };
    })
    .sort((a, b) => a.distance - b.distance);
}

async function defasDepartures(stop) {
  const qs = new URLSearchParams({
    endpoint: "XML_DM_REQUEST",
    outputFormat: "rapidJSON",
    type_dm: "stop",
    name_dm: stop.id,
    mode: "direct",
    useRealtime: "1",
    limit: "40",
  });
  const res = await fetch(`./api/defas?${qs.toString()}`);
  if (!res.ok) return { stop, departures: [] };
  const data = await res.json();
  const events = Array.isArray(data.stopEvents) ? data.stopEvents : [];
  const now = new Date();

  const raw = events
    .filter((ev) => ev && ev.departureTimePlanned && ev.transportation)
    .map((ev) => {
      const planned = new Date(ev.departureTimePlanned);
      const hasLive = Boolean(ev.isRealtimeControlled || ev.departureTimeEstimated);
      const actual = new Date(ev.departureTimeEstimated || ev.departureTimePlanned);
      const diffMin = Math.max(0, Math.floor((actual - now) / 60000));
      const delayMin = Math.round((actual - planned) / 60000);
      const line = extractDefasLine(ev.transportation);
      const cancelled =
        Boolean(ev.isCancelled) ||
        (Array.isArray(ev.realtimeStatus) &&
          ev.realtimeStatus.some((st) => String(st).toUpperCase().includes("CANCEL")));
      const tripCode =
        (ev.transportation.properties && ev.transportation.properties.tripCode) || "";
      const tripId =
        ev.transportation.id && tripCode
          ? `${ev.transportation.id}|${tripCode}`
          : "";
      return {
        tripId,
        stopId: stop.id,
        stopName: stop.name,
        stopCity: stop.city,
        stopDistance: stop.distance,
        walkMin: stop.walkMin,
        line,
        direction: cleanDirection(ev.transportation.destination && ev.transportation.destination.name, stop.city),
        product: mapDefasProduct(ev.transportation, line),
        diffMin,
        delayMin,
        hasLive,
        cancelled,
        actualTime: actual,
      };
    });

  return { stop, departures: deduplicateAndSort(raw) };
}

// ================= API 2: Transitous (0 € Direkt-CORS für GitHub Pages) =================
async function transitousNearbyStops(lat, lon, radiusMeters) {
  const dLat = radiusMeters / 111320;
  const dLon = radiusMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  const min = `${(lat - dLat).toFixed(5)},${(lon - dLon).toFixed(5)}`;
  const max = `${(lat + dLat).toFixed(5)},${(lon + dLon).toFixed(5)}`;
  const res = await fetch(`${TRANSITOUS_BASE}/api/v1/map/stops?min=${min}&max=${max}`);
  if (!res.ok) throw new Error("Transitous stops failed");
  const list = await res.json();
  if (!Array.isArray(list)) return [];

  const sorted = list
    .filter((s) => s && s.stopId && s.name)
    .map((s) => {
      const dist = Math.round(haversineMeters(lat, lon, s.lat, s.lon));
      const city = guessCityFromName(s.name);
      return {
        id: s.stopId,
        name: cleanStopDisplay(s.name, city),
        city,
        lat: s.lat,
        lon: s.lon,
        distance: dist,
        walkMin: Math.ceil(dist / 75),
        provider: "transitous",
      };
    })
    .filter((s) => s.distance <= radiusMeters)
    .sort((a, b) => a.distance - b.distance);

  // Bahnsteige derselben Haltestelle zusammenfassen (nur bei gleichem Namen oder < 65 m)
  const unique = [];
  for (const stop of sorted) {
    const norm = stop.name.toLowerCase();
    const dup = unique.find(
      (u) =>
        u.name.toLowerCase() === norm ||
        (haversineMeters(u.lat, u.lon, stop.lat, stop.lon) < 65 &&
          u.name.toLowerCase().slice(0, 8) === norm.slice(0, 8))
    );
    if (!dup) unique.push(stop);
  }
  return unique;
}

function guessCityFromName(name) {
  const n = cleanText(name);
  for (const city of ["München", "Nürnberg", "Augsburg", "Würzburg", "Regensburg", "Fürth", "Erlangen", "Ingolstadt", "Bamberg", "Bayreuth", "Passau", "Kempten", "Rosenheim", "Landshut"]) {
    if (n.toLowerCase().includes(city.toLowerCase())) return city;
  }
  return "";
}

async function transitousDepartures(stop) {
  const url = `${TRANSITOUS_BASE}/api/v1/stoptimes?stopId=${encodeURIComponent(stop.id)}&n=60&radius=80`;
  const res = await fetch(url);
  if (!res.ok) return { stop, departures: [] };
  const data = await res.json();
  const items = Array.isArray(data.stopTimes) ? data.stopTimes : [];
  const now = new Date();

  const raw = items
    .filter((it) => it && it.place && (it.place.departure || it.place.scheduledDeparture))
    .map((it) => {
      const planned = new Date(it.place.scheduledDeparture || it.place.departure);
      const actual = new Date(it.place.departure || it.place.scheduledDeparture);
      const diffMin = Math.max(0, Math.floor((actual - now) / 60000));
      const delayMin = Math.round((actual - planned) / 60000);
      const line = cleanText(it.routeShortName || it.displayName || "?")
        .replace(/\s*\(\d+\)\s*$/, "")
        .trim();
      return {
        tripId: it.tripId || "",
        stopId: stop.id,
        stopName: stop.name,
        stopCity: stop.city,
        stopDistance: stop.distance,
        walkMin: stop.walkMin,
        line,
        direction: cleanDirection(it.headsign || "", stop.city),
        product: mapTransitousProduct(it.mode, line, it.agencyName),
        diffMin,
        delayMin,
        hasLive: Boolean(it.realTime),
        cancelled: Boolean(it.cancelled),
        actualTime: actual,
      };
    });

  return { stop, departures: deduplicateAndSort(raw) };
}

async function reverseGeocode(lat, lon) {
  try {
    const url = `${TRANSITOUS_BASE}/api/v1/reverse-geocode?place=${lat.toFixed(5)},${lon.toFixed(5)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) return null;
    const areas = Array.isArray(list[0].areas) ? list[0].areas : [];
    const byLevel = (lvl) =>
      areas.find(
        (a) =>
          a &&
          a.adminLevel === lvl &&
          a.name &&
          !/^landkreis\b/i.test(String(a.name).trim())
      );

    const cityObj = byLevel(8) || byLevel(6) || byLevel(7);
    const city = cityObj ? normalizeCity(cityObj.name) : "";

    let district = "";
    for (const lvl of [11, 9, 10]) {
      const cand = areas.find((a) => a && a.adminLevel === lvl && a.name);
      if (cand) {
        const clean = cleanText(cand.name);
        if (
          clean &&
          clean.length <= 22 &&
          clean.toLowerCase() !== city.toLowerCase()
        ) {
          district = clean;
          break;
        }
      }
    }
    return { city, district };
  } catch (e) {
    return null;
  }
}

async function fetchTransitousNearby(lat, lon) {
  const baseRadius = state.searchRadius || 1200;
  let stops = await transitousNearbyStops(lat, lon, baseRadius);
  if (stops.length < 4 && baseRadius < 2500) {
    const expanded = await transitousNearbyStops(lat, lon, Math.max(baseRadius * 2, 2000));
    if (expanded.length > stops.length) stops = expanded;
  }
  const candidates = stops.slice(0, 10);
  const groups = await Promise.all(candidates.map((s) => transitousDepartures(s)));
  const active = groups.filter((g) => g.departures.length > 0).slice(0, 8);
  const city = (active[0] && active[0].stop.city) || (stops[0] && stops[0].city) || "";
  return { stopsData: active, currentCity: city, sourceName: "Transitous Live" };
}

async function searchStops(query) {
  const place = `${state.coords.lat.toFixed(4)},${state.coords.lon.toFixed(4)}`;
  const url = `${TRANSITOUS_BASE}/api/v1/geocode?text=${encodeURIComponent(query)}&type=STOP&place=${place}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const list = await res.json();
  if (!Array.isArray(list)) return [];

  const seen = new Set();
  const out = [];
  for (const s of list) {
    if (!s || !s.id || !s.name) continue;
    const key = `${s.name.toLowerCase()}|${(s.lat || 0).toFixed(3)}|${(s.lon || 0).toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: s.id,
      name: cleanText(s.name),
      city: normalizeCity((s.areas && s.areas[0] && s.areas[0].name) || guessCityFromName(s.name)),
      lat: s.lat,
      lon: s.lon,
      provider: "transitous",
    });
    if (out.length >= 8) break;
  }
  return out;
}

// ================= HAUPTLADEN =================
async function loadData() {
  state.loading = true;
  state.error = null;
  el.refreshBtn.classList.add("spinning");

  try {
    const weatherLat = state.mode === "stop" && state.selectedStop ? state.selectedStop.lat : state.coords.lat;
    const weatherLon = state.mode === "stop" && state.selectedStop ? state.selectedStop.lon : state.coords.lon;
    const weatherPromise = fetchWeather(weatherLat, weatherLon);

    if (state.mode === "stop" && state.selectedStop) {
      const s = state.selectedStop;
      let group;
      if (s.provider === "defas" && state.defasProxyAvailable !== false) {
        group = await defasDepartures(s);
        state.sourceName = "DEFAS Bayern";
      } else {
        group = await transitousDepartures(s);
        state.sourceName = "Transitous Live";
      }
      state.stopsData = [group];
      state.currentCity = s.city || "";
      state.currentDistrict = "";
    } else {
      const geoPromise = reverseGeocode(state.coords.lat, state.coords.lon);
      const defasRes = await tryDefasNearby(state.coords.lat, state.coords.lon);
      if (defasRes) {
        state.stopsData = defasRes.stopsData;
        state.currentCity = defasRes.currentCity;
        state.sourceName = defasRes.sourceName;
      } else {
        const tRes = await fetchTransitousNearby(state.coords.lat, state.coords.lon);
        state.stopsData = tRes.stopsData;
        state.currentCity = tRes.currentCity;
        state.sourceName = tRes.sourceName;
      }
      const geo = await geoPromise;
      if (geo && geo.city) {
        state.currentCity = geo.city;
        state.currentDistrict = geo.district || "";
        // Haltestellen-Stadtinfo für U-Bahn-Farben (z. B. München vs. Nürnberg) nachpflegen
        for (const g of state.stopsData) {
          if (!g.stop.city) g.stop.city = geo.city;
          for (const d of g.departures) {
            if (!d.stopCity) d.stopCity = geo.city;
          }
        }
      } else {
        state.currentDistrict = "";
      }
    }

    state.weather = await weatherPromise;
    state.updatedAt = new Date();
  } catch (err) {
    state.error = "Keine Verbindung zur Fahrplan-API. Bitte erneut versuchen.";
  } finally {
    state.loading = false;
    el.refreshBtn.classList.remove("spinning");
    renderAll();
  }
}

function saveLastLocation(lat, lon) {
  try {
    localStorage.setItem(
      LAST_LOC_STORAGE_KEY,
      JSON.stringify({ lat, lon, ts: Date.now() })
    );
  } catch (e) {}
}

function loadLastLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_LOC_STORAGE_KEY) || "null");
    if (saved && typeof saved.lat === "number" && typeof saved.lon === "number") {
      return saved;
    }
  } catch (e) {}
  return null;
}

function getPositionPromise(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

async function requestGPS(silentFallback, forceFresh) {
  if (!navigator.geolocation) {
    state.coords.source = "fallback";
    state.gpsErrorReason = "Browser unterstützt keinen Standort.";
    loadData();
    return;
  }

  state.gpsErrorReason = "";
  el.locationTitle.textContent = "Standort wird ermittelt…";

  try {
    let pos;
    try {
      // Erst hochgenaues GPS versuchen (auf iPhone i. d. R. 10–30 m genau)
      pos = await getPositionPromise({
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: forceFresh ? 0 : 15000,
      });
    } catch (highAccErr) {
      // Wenn der Nutzer die Berechtigung verweigert hat (code 1), direkt abbrechen
      if (highAccErr && highAccErr.code === 1) throw highAccErr;
      // Sonst schneller WLAN/Netzwerk-Fallback (z. B. in Gebäuden / am PC)
      pos = await getPositionPromise({
        enableHighAccuracy: false,
        timeout: 6000,
        maximumAge: forceFresh ? 0 : 60000,
      });
    }

    state.mode = "nearby";
    state.selectedStop = null;
    state.coords = {
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      source: "gps",
      label: "",
      accuracy: typeof pos.coords.accuracy === "number" ? Math.round(pos.coords.accuracy) : null,
    };
    saveLastLocation(state.coords.lat, state.coords.lon);
    loadData();
  } catch (err) {
    if (err && err.code === 1) {
      state.gpsErrorReason =
        "Standort für diese Website blockiert. In Safari links neben der Adresse auf das Symbol → Website-Einstellungen → Standort → „Erlauben“ (und Link nicht im WhatsApp-Browser, sondern in Safari öffnen).";
    } else if (err && err.code === 3) {
      state.gpsErrorReason =
        "GPS-Abfrage hat zu lange gedauert. Tippe unten auf „Standort jetzt ermitteln“.";
    } else {
      state.gpsErrorReason =
        "Standort konnte gerade nicht ermittelt werden. Prüfe in den iPhone-Einstellungen die Ortungsdienste für Safari.";
    }
    const cached = loadLastLocation();
    if (cached) {
      state.mode = "nearby";
      state.selectedStop = null;
      state.coords = {
        lat: cached.lat,
        lon: cached.lon,
        source: "cache",
        label: "",
        accuracy: null,
      };
    } else {
      state.coords.source = "fallback";
    }
    if (!silentFallback) {
      el.locationTitle.textContent =
        state.coords.source === "cache"
          ? "Letzter Standort"
          : `${state.coords.label || "Nürnberg"} (Demo)`;
    }
    loadData();
  }
}

// ================= RENDERING =================
function getAllDepartures(dedupeTrips) {
  const flat = state.stopsData.flatMap((g) => g.departures);
  if (!dedupeTrips) {
    return flat.sort((a, b) => a.actualTime - b.actualTime);
  }
  // In der Kategorien-Ansicht dieselbe Fahrt (tripId) nur an der nächstgelegenen Haltestelle zeigen
  const byTrip = new Map();
  const noTrip = [];
  for (const dep of flat) {
    if (!dep.tripId) {
      noTrip.push(dep);
      continue;
    }
    const prev = byTrip.get(dep.tripId);
    const curDist = typeof dep.stopDistance === "number" ? dep.stopDistance : Infinity;
    const prevDist = prev && typeof prev.stopDistance === "number" ? prev.stopDistance : Infinity;
    if (!prev || curDist < prevDist) {
      byTrip.set(dep.tripId, dep);
    }
  }
  return [...byTrip.values(), ...noTrip].sort((a, b) => a.actualTime - b.actualTime);
}

function renderHeader() {
  if (state.mode === "stop" && state.selectedStop) {
    el.locationTitle.textContent = state.selectedStop.name;
    el.locDot.classList.remove("warn");
  } else {
    const cityBase = state.currentCity || state.coords.label || "In der Nähe";
    const placeLabel =
      state.currentDistrict && state.currentCity
        ? `${state.currentCity} · ${state.currentDistrict}`
        : cityBase;
    if (state.coords.source === "gps") {
      el.locationTitle.textContent = placeLabel;
    } else if (state.coords.source === "cache") {
      el.locationTitle.textContent = `${placeLabel} (zuletzt)`;
    } else if (state.coords.source === "manual") {
      el.locationTitle.textContent = placeLabel;
    } else {
      el.locationTitle.textContent = `${placeLabel} (Demo)`;
    }
    el.locDot.classList.toggle("warn", state.coords.source !== "gps");
  }

  if (state.weather) {
    el.weatherPill.classList.remove("hidden");
    el.weatherTemp.textContent = `${state.weather.temp}°`;
    el.weatherRain.textContent =
      state.weather.rainProb > 0 ? `${state.weather.rainProb}%` : "";
  } else {
    el.weatherPill.classList.add("hidden");
  }

  el.viewCatBtn.classList.toggle("active", state.groupBy === "category");
  el.viewStopBtn.classList.toggle("active", state.groupBy === "stop");
  if (el.radiusBtn) {
    if (state.mode === "stop") {
      el.radiusBtn.textContent = "+ Umgebung";
      el.radiusBtn.title = "Alle Haltestellen rund um diese Haltestelle anzeigen";
    } else {
      el.radiusBtn.textContent =
        state.searchRadius >= 1000
          ? `${(state.searchRadius / 1000).toFixed(1).replace(".", ",")} km`
          : `${state.searchRadius} m`;
      el.radiusBtn.title = "Suchradius umschalten (600 m / 1,2 km / 2,5 km)";
    }
  }
  el.timeModeBtn.textContent = state.showClockTime ? "Uhrzeit" : "Minuten";
}

function renderFavorites() {
  if (state.favorites.length === 0) {
    el.favoritesBar.classList.add("hidden");
    return;
  }
  el.favoritesBar.classList.remove("hidden");
  el.favoritesBar.innerHTML = state.favorites
    .map(
      (f) => `
      <button class="chip fav-chip ${
        state.mode === "stop" && state.selectedStop && state.selectedStop.id === f.id ? "active" : ""
      }" data-fav-id="${escapeHtml(f.id)}" type="button">
        ★ ${escapeHtml(f.name)}
      </button>`
    )
    .join("");
}

function renderCategoryBar() {
  const allDeps = getAllDepartures(state.groupBy === "category");
  const counts = { ALL: allDeps.length };
  for (const d of allDeps) {
    counts[d.product] = (counts[d.product] || 0) + 1;
  }

  el.categoryBar.innerHTML = CATEGORIES.map((cat) => {
    const count = counts[cat.key] || 0;
    const isActive = state.activeCategory === cat.key;
    return `
      <button class="chip ${isActive ? "active" : ""}" data-cat="${cat.key}" role="tab" aria-selected="${isActive}" type="button">
        <span>${cat.label}</span>
        ${count > 0 && cat.key !== "ALL" ? `<span class="chip-count">${count}</span>` : ""}
      </button>`;
  }).join("");
}

function renderDepartureRow(dep, showStopSub) {
  const stClass = getStatusClass(dep);
  const bg = getBadgeBg(dep.product, dep.line, dep.stopCity || state.currentCity);
  const delayHtml =
    !dep.cancelled && dep.hasLive && dep.delayMin !== 0
      ? `<span class="dep-delay ${stClass}">${dep.delayMin > 0 ? "+" : ""}${dep.delayMin}</span>`
      : "";

  let timeText;
  if (dep.cancelled) {
    timeText = "Ausfall";
  } else if (state.showClockTime) {
    timeText = `${dep.hasLive ? "" : "~"}${formatClock(dep.actualTime)}`;
  } else {
    timeText = dep.diffMin === 0 ? "sofort" : `${dep.diffMin} min`;
  }

  const distTxt = dep.stopDistance ? ` · ${formatDistance(dep.stopDistance)}` : "";
  const subHtml = showStopSub
    ? `<div class="dep-sub">${escapeHtml(dep.stopName)}${distTxt}</div>`
    : "";

  return `
    <div class="dep-row">
      <span class="badge" style="background:${bg}">${escapeHtml(dep.line)}</span>
      <div class="dep-info">
        <div class="dep-dir ${dep.cancelled ? "cancelled" : ""}">${escapeHtml(dep.direction)}</div>
        ${subHtml}
      </div>
      <div class="dep-times">
        ${delayHtml}
        <span class="dep-time ${stClass}">${escapeHtml(timeText)}</span>
      </div>
    </div>`;
}

function renderQuickCitiesHtml() {
  return `
    <div class="quick-cities">
      ${QUICK_CITIES.map(
        (c, idx) =>
          `<button class="chip" data-city-idx="${idx}" type="button">${escapeHtml(c.name)}</button>`
      ).join("")}
    </div>`;
}

function renderContent() {
  if (state.error) {
    el.content.innerHTML = `<div class="notice-card error">${escapeHtml(state.error)}</div>`;
    return;
  }

  const allDeps = getAllDepartures(state.groupBy === "category").filter(
    (d) => state.activeCategory === "ALL" || d.product === state.activeCategory
  );

  if (allDeps.length === 0) {
    const catObj = CATEGORIES.find((c) => c.key === state.activeCategory);
    const label = state.activeCategory === "ALL" ? "Abfahrten" : `${catObj.label}-Abfahrten`;
    el.content.innerHTML = `
      <div class="notice-card">
        Aktuell keine ${escapeHtml(label)} in der Nähe gefunden.
        ${state.coords.source !== "gps" ? renderQuickCitiesHtml() : ""}
      </div>`;
    return;
  }

  let html = "";

  if (state.groupBy === "category") {
    const order = CATEGORIES.filter((c) => c.key !== "ALL");
    for (const cat of order) {
      const list = allDeps.filter((d) => d.product === cat.key);
      if (list.length === 0) continue;
      const limit = state.activeCategory === "ALL" ? 8 : 25;
      const shown = list.slice(0, limit);
      const multiStop = new Set(list.map((d) => d.stopId)).size > 1;
      const rightInfo = multiStop
        ? `${new Set(list.map((d) => d.stopId)).size} Haltestellen`
        : `${shown[0].stopName}${shown[0].stopDistance ? " · " + formatDistance(shown[0].stopDistance) : ""}`;
      const moreHtml =
        state.activeCategory === "ALL" && list.length > limit
          ? `<button class="more-btn" data-open-cat="${cat.key}" type="button">Alle ${list.length} ${cat.label}-Abfahrten anzeigen</button>`
          : "";

      html += `
        <section class="section-group">
          <div class="section-header">
            <div class="section-title-wrap">
              <span class="section-title">${cat.label}</span>
            </div>
            <div class="section-meta">${escapeHtml(rightInfo)}</div>
          </div>
          <div class="card">
            <div class="dep-list">
              ${shown.map((d) => renderDepartureRow(d, multiStop)).join("")}
            </div>
            ${moreHtml}
          </div>
        </section>`;
    }
  } else {
    for (const group of state.stopsData) {
      const list = group.departures.filter(
        (d) => state.activeCategory === "ALL" || d.product === state.activeCategory
      );
      if (list.length === 0) continue;
      const shown = list.slice(0, state.mode === "stop" ? 18 : 8);
      const saved = isFavorite(group.stop.id);
      const distStr = group.stop.distance
        ? `${formatDistance(group.stop.distance)} · ${group.stop.walkMin} Min.`
        : "";

      html += `
        <section class="section-group">
          <div class="section-header">
            <div class="section-title-wrap">
              <button class="star-btn ${saved ? "saved" : ""}" data-star-stop="${escapeHtml(group.stop.id)}" type="button" title="Als Favorit speichern">
                ${saved ? "★" : "☆"}
              </button>
              <span class="section-title">${escapeHtml(group.stop.name)}</span>
            </div>
            <div class="section-meta">${escapeHtml(distStr)}</div>
          </div>
          <div class="card">
            <div class="dep-list">
              ${shown.map((d) => renderDepartureRow(d, false)).join("")}
            </div>
          </div>
        </section>`;
    }
  }

  if (state.coords.source !== "gps" && state.mode === "nearby") {
    const reasonText =
      state.gpsErrorReason ||
      "Aktuell wird kein Live-GPS verwendet. Tippe unten für deinen echten Standort oder wähle eine Stadt:";
    html += `
      <div class="notice-card">
        <div>${escapeHtml(reasonText)}</div>
        <div class="notice-actions">
          <button class="primary-btn" data-retry-gps="1" type="button">Standort jetzt ermitteln</button>
        </div>
        ${renderQuickCitiesHtml()}
      </div>`;
  }

  el.content.innerHTML = html;
}

function updateFooterAge() {
  if (!state.updatedAt) return;
  const sec = Math.max(0, Math.floor((Date.now() - state.updatedAt.getTime()) / 1000));
  const age = sec < 60 ? `vor ${sec} Sek.` : `vor ${Math.floor(sec / 60)} Min.`;
  el.statusText.textContent = `Stand ${formatClock(state.updatedAt)} · ${age}`;
  el.sourceTag.textContent = state.sourceName ? `· ${state.sourceName}` : "";
}

function renderAll() {
  renderHeader();
  renderFavorites();
  renderCategoryBar();
  renderContent();
  updateFooterAge();
}

// ================= EVENTS =================
el.gpsBtn.addEventListener("click", () => requestGPS(false, true));
el.refreshBtn.addEventListener("click", () => loadData());

el.viewCatBtn.addEventListener("click", () => {
  state.groupBy = "category";
  savePrefs();
  renderHeader();
  renderCategoryBar();
  renderContent();
});

el.viewStopBtn.addEventListener("click", () => {
  state.groupBy = "stop";
  savePrefs();
  renderHeader();
  renderCategoryBar();
  renderContent();
});

el.radiusBtn.addEventListener("click", () => {
  if (state.mode === "stop" && state.selectedStop && typeof state.selectedStop.lat === "number") {
    state.coords = {
      lat: state.selectedStop.lat,
      lon: state.selectedStop.lon,
      source: "manual",
      label: state.selectedStop.city || state.selectedStop.name,
      accuracy: null,
    };
    state.mode = "nearby";
    state.selectedStop = null;
    loadData();
    return;
  }
  const idx = RADIUS_OPTIONS.indexOf(state.searchRadius);
  state.searchRadius = RADIUS_OPTIONS[(idx + 1) % RADIUS_OPTIONS.length];
  savePrefs();
  renderHeader();
  loadData();
});

el.timeModeBtn.addEventListener("click", () => {
  state.showClockTime = !state.showClockTime;
  savePrefs();
  renderHeader();
  renderContent();
});

el.categoryBar.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-cat]");
  if (!btn) return;
  state.activeCategory = btn.dataset.cat;
  renderCategoryBar();
  renderContent();
});

el.favoritesBar.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-fav-id]");
  if (!btn) return;
  const fav = state.favorites.find((f) => f.id === btn.dataset.favId);
  if (!fav) return;
  state.mode = "stop";
  state.selectedStop = fav;
  state.groupBy = "stop";
  loadData();
});

el.content.addEventListener("click", (e) => {
  const retryGpsBtn = e.target.closest("[data-retry-gps]");
  if (retryGpsBtn) {
    requestGPS(false, true);
    return;
  }
  const starBtn = e.target.closest("[data-star-stop]");
  if (starBtn) {
    const group = state.stopsData.find((g) => g.stop.id === starBtn.dataset.starStop);
    if (group) toggleFavorite(group.stop);
    return;
  }
  const openCatBtn = e.target.closest("[data-open-cat]");
  if (openCatBtn) {
    state.activeCategory = openCatBtn.dataset.openCat;
    renderCategoryBar();
    renderContent();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  const cityBtn = e.target.closest("[data-city-idx]");
  if (cityBtn) {
    const c = QUICK_CITIES[Number(cityBtn.dataset.cityIdx)];
    if (!c) return;
    state.mode = "nearby";
    state.selectedStop = null;
    state.coords = { lat: c.lat, lon: c.lon, source: "manual", label: c.name };
    loadData();
  }
});

let searchTimer = null;
el.searchInput.addEventListener("input", () => {
  const q = el.searchInput.value.trim();
  el.clearSearchBtn.classList.toggle("hidden", !q);
  clearTimeout(searchTimer);
  if (q.length < 2) {
    el.searchResults.classList.add("hidden");
    return;
  }
  searchTimer = setTimeout(async () => {
    const results = await searchStops(q);
    if (results.length === 0) {
      el.searchResults.innerHTML = `<div class="search-item"><span>Keine Haltestelle gefunden</span></div>`;
    } else {
      el.searchResults.innerHTML = results
        .map(
          (r, i) => `
          <button class="search-item" data-sr-idx="${i}" type="button">
            <span>${escapeHtml(r.name)}</span>
            <span class="search-item-sub">${escapeHtml(r.city)}</span>
          </button>`
        )
        .join("");
      el.searchResults._items = results;
    }
    el.searchResults.classList.remove("hidden");
  }, 260);
});

el.clearSearchBtn.addEventListener("click", () => {
  el.searchInput.value = "";
  el.clearSearchBtn.classList.add("hidden");
  el.searchResults.classList.add("hidden");
});

el.searchResults.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-sr-idx]");
  if (!btn || !el.searchResults._items) return;
  const picked = el.searchResults._items[Number(btn.dataset.srIdx)];
  if (!picked) return;
  state.mode = "stop";
  state.selectedStop = picked;
  el.searchResults.classList.add("hidden");
  el.searchInput.value = "";
  el.clearSearchBtn.classList.add("hidden");
  loadData();
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) {
    el.searchResults.classList.add("hidden");
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (
    state.mode === "nearby" &&
    state.coords.source !== "gps" &&
    state.coords.source !== "manual"
  ) {
    requestGPS(true, true);
  } else if (!state.loading) {
    loadData();
  }
});

// ================= START =================
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

loadPrefs();
renderAll();
requestGPS(true);
setInterval(updateFooterAge, 5000);
setInterval(() => {
  if (!document.hidden && !state.loading) loadData();
}, 30000);
