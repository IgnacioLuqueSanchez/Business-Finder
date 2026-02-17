let ciudadesTerminadas = 0; // (compatibilidad)
let allResults = [];
const RADIUS_METERS = 4000;

// ===============================
// ✅ Cargar categorías al <select>
// ===============================
document.addEventListener("DOMContentLoaded", () => {
  const businessTypeSelect = document.getElementById("business-type");

  // Evita recargar si ya tiene opciones
  if (businessTypeSelect.options.length > 1) return;

  businessTypeSelect.innerHTML = "";

  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = "-- すべてのカテゴリ --";
  businessTypeSelect.appendChild(defaultOption);

  Object.keys(categoriasTraducidas).forEach((type) => {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = categoriasTraducidas[type];
    businessTypeSelect.appendChild(option);
  });
});

// ===============================
// ✅ Overpass / OSM config
// ===============================
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

// Mapeo: tu value del select -> filtro Overpass (tags OSM)
const overpassCategoryMap = {
  restaurant: '["amenity"="restaurant"]',
  cafe: '["amenity"="cafe"]',
  bar: '["amenity"="bar"]',
  bakery: '["shop"="bakery"]',
  convenience_store: '["shop"="convenience"]',
  supermarket: '["shop"="supermarket"]',
  shopping_mall: '["shop"="mall"]',
  clothing_store: '["shop"="clothes"]',
  electronics_store: '["shop"="electronics"]',
  furniture_store: '["shop"="furniture"]',
  book_store: '["shop"="books"]',
  pharmacy: '["amenity"="pharmacy"]',
  hospital: '["amenity"="hospital"]',
  doctor: '["amenity"="doctors"]',
  dentist: '["amenity"="dentist"]',
  school: '["amenity"="school"]',
  university: '["amenity"="university"]',
  library: '["amenity"="library"]',
  gym: '["leisure"="fitness_centre"]',
  park: '["leisure"="park"]',
  bank: '["amenity"="bank"]',
  atm: '["amenity"="atm"]',
  post_office: '["amenity"="post_office"]',
  police: '["amenity"="police"]',
  hotel: '["tourism"="hotel"]',
};

// ===============================
// ✅ Helpers OSM
// ===============================
function buildAddressFromTags(tags = {}) {
  if (tags["addr:full"]) return tags["addr:full"];

  const parts = [
    tags["addr:postcode"],
    tags["addr:prefecture"],
    tags["addr:city"],
    tags["addr:ward"],
    tags["addr:suburb"],
    tags["addr:street"],
    tags["addr:housenumber"],
  ].filter(Boolean);

  return parts.length ? parts.join(" ") : "住所不明";
}

function overpassElementToPlace(el) {
  const tags = el.tags || {};

  // En nodes: el.lat/el.lon
  // En ways/relations: viene center.lat/center.lon porque pedimos "out center"
  const lat = el.lat ?? (el.center ? el.center.lat : null);
  const lon = el.lon ?? (el.center ? el.center.lon : null);

  // ✅ Mejoras: más variantes de teléfono/web
  const phone =
    tags["phone"] ||
    tags["contact:phone"] ||
    tags["contact:mobile"] ||
    tags["mobile"] ||
    null;

  const website =
    tags["website"] ||
    tags["contact:website"] ||
    tags["url"] ||
    tags["contact:url"] ||
    null;

  const openingHours = tags["opening_hours"] || null;

  // "types" para tu UI: usamos amenity/shop/tourism/leisure
  const types = [];
  if (tags.amenity) types.push(tags.amenity);
  else if (tags.shop) types.push(tags.shop);
  else if (tags.tourism) types.push(tags.tourism);
  else if (tags.leisure) types.push(tags.leisure);
  else types.push("establishment");

  return {
    place_id: `${el.type}/${el.id}`,
    name: tags.name || "名称不明",
    formatted_address: buildAddressFromTags(tags),
    formatted_phone_number: phone,
    website: website,
    opening_hours: openingHours ? { weekday_text: [openingHours] } : null,
    rating: null, // OSM normalmente no trae rating
    photos: null, // OSM no trae fotos
    types,
    geometry: { location: { lat, lng: lon } },
  };
}

// ✅ Nominatim: texto -> coordenadas
async function geocodeBarrioOSM(barrio) {
  const url =
    "https://nominatim.openstreetmap.org/search?" +
    new URLSearchParams({
      q: `${barrio} 日本`,
      format: "json",
      limit: "1",
    });

  const res = await fetch(url, {
    headers: { Accept: "application/json" },
  });

  if (!res.ok) return null;

  const data = await res.json();
  if (!data.length) return null;

  return { lat: Number(data[0].lat), lng: Number(data[0].lon) };
}

// ✅ Overpass: buscar alrededor de un punto
async function overpassAround(lat, lng, radiusMeters, selectedCategory) {
  const filter = overpassCategoryMap[selectedCategory] || "";

  const query = `
[out:json][timeout:25];
(
  node${filter}(around:${radiusMeters},${lat},${lng});
  way${filter}(around:${radiusMeters},${lat},${lng});
  relation${filter}(around:${radiusMeters},${lat},${lng});
);
out center tags;
`;

  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    body: query,
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
  });

  if (!res.ok) return [];

  const json = await res.json();
  return (json.elements || []).map(overpassElementToPlace);
}

// (Opcional) Grid: lo dejamos, pero YA NO lo usamos
function generarGridOSM(center, size) {
  const grid = [];
  const latStep = 0.003;
  const lngStep = 0.003;
  const offset = Math.floor(size / 2);

  for (let i = -offset; i <= offset; i++) {
    for (let j = -offset; j <= offset; j++) {
      grid.push({
        lat: center.lat + i * latStep,
        lng: center.lng + j * lngStep,
      });
    }
  }
  return grid;
}

function eliminarDuplicadosPorPlaceIdOSM(resultados) {
  const mapa = new Map();
  resultados.forEach((r) => {
    if (!mapa.has(r.place_id)) mapa.set(r.place_id, r);
  });
  return Array.from(mapa.values());
}

// ===================================
// ✅ FUNCIÓN PRINCIPAL (Overpass)
// ===================================
async function buscarNegocios(prefecture, selectedCities) {
  console.log(
    `🔄 Buscando (OSM) en ${prefecture}, ciudades: ${selectedCities.join(", ")}`
  );

  const loadingMessage = document.getElementById("loading-message");
  loadingMessage.style.display = "block";

  const selectedCategory = document.getElementById("business-type").value;

  allResults = [];
  ciudadesTerminadas = 0;

  for (const barrio of selectedCities) {
    const location = await geocodeBarrioOSM(barrio);

    if (!location) {
      console.warn(`⚠️ No pude geocodificar ${barrio}`);
      continue;
    }

    // ✅ 1 sola llamada a Overpass por ciudad (evita 429)
    const batch = await overpassAround(
      location.lat,
      location.lng,
      RADIUS_METERS,
      selectedCategory
    );

    batch.forEach((p) => (p.neighborhood = barrio));
    allResults.push(...batch);

    // ✅ pequeña pausa para ser “amable” con Overpass
    await new Promise((r) => setTimeout(r, 1200));
  }

  const unicos = eliminarDuplicadosPorPlaceIdOSM(allResults);
  console.log("✅ Total resultados únicos (OSM):", unicos.length);

  if (typeof actualizarListaCategorias === "function") {
    actualizarListaCategorias(unicos);
  }

  mostrarResultados(unicos);
  loadingMessage.style.display = "none";
}

// ===============================
// ✅ Mostrar resultados en pantalla
// ===============================
function mostrarResultados(results) {
  window.negociosData = results;

  const businessList = document.getElementById("business-list");
  const resultCount = document.getElementById("result-count");
  const downloadButton = document.getElementById("download-excel");

  businessList.innerHTML = "";
  resultCount.textContent = `🔍 検索結果: ${results.length} 件`;
  downloadButton.disabled = results.length === 0;

  results.forEach((place) => {
    const li = document.createElement("li");

    // 📍 Coordenadas (UNA sola vez)
const loc = place.geometry?.location;

// 🗺 Mini mapa como imagen (cambiamos de proveedor)
const imageUrl =
  loc?.lat && loc?.lng
    ? `https://tile.openstreetmap.org/17/${Math.floor(
        (loc.lng + 180) / 360 * Math.pow(2, 17)
      )}/${Math.floor(
        (1 -
          Math.log(
            Math.tan((loc.lat * Math.PI) / 180) +
              1 / Math.cos((loc.lat * Math.PI) / 180)
          ) /
            Math.PI) /
          2 *
          Math.pow(2, 17)
      )}.png`
    : "https://via.placeholder.com/400x250?text=No+Map";



    // 🔗 Link a OpenStreetMap
    const osmUrl =
      loc?.lat && loc?.lng
        ? `https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=18/${loc.lat}/${loc.lng}`
        : "#";

    // Categorías basado en place.types (tags OSM)
    let category = "カテゴリなし";
    if (place.types?.length > 0) {
      category = place.types
        .map((type) => categoriasTraducidas[type] || type.replace(/_/g, " "))
        .join(" / ");
    }

    const telefono = place.formatted_phone_number
      ? `<strong>📞 電話番号:</strong> ${place.formatted_phone_number}`
      : "📵 電話番号なし";

    const website = place.website
      ? `<a href="${place.website}" target="_blank">🔗 公式ウェブサイト</a>`
      : "🌐 ウェブサイトなし";

    let horario = "⏳ 営業時間情報なし";
    if (place.opening_hours?.weekday_text) {
      horario = `<details><summary>📅 営業時間</summary><ul>`;
      place.opening_hours.weekday_text.forEach((day) => {
        horario += `<li>${day}</li>`;
      });
      horario += `</ul></details>`;
    }

    // Rating: oculto si no existe
    const rating = place.rating ? `⭐ ${place.rating} / 5<br>` : "";

    li.innerHTML = `
      <img src="${imageUrl}" alt="${place.name}の地図" class="business-image"><br>
      <strong>${place.name || "名称不明"}</strong><br>
      📍 住所: ${place.formatted_address || "住所不明"}<br>
      🏢 カテゴリ: ${category}<br>
      ${rating}
      ${telefono}<br>
      ${website}<br>
      ${horario}<br>
      <a href="${osmUrl}" target="_blank" ${
        osmUrl === "#" ? "style='display:none;'" : ""
      }>
        🗺 OpenStreetMapで表示
      </a>
    `;

    businessList.appendChild(li);
  });

  console.log("✅ Resultados mostrados correctamente (OSM)");
}

