const form = document.querySelector("#parking-search");
const resultContainer = document.querySelector("#results");
const statusLine = document.querySelector("#search-message");
const params = new URLSearchParams(location.search);
const map = L.map("map").setView([25.3176, 83.0054], 13);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
}).addTo(map);
const markers = L.layerGroup().addTo(map);
let requestNumber = 0;

function istInputDate(date) {
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
function istInputTime(date) {
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(11, 16);
}
function initializeWindow() {
  const now = new Date();
  const roundedHour = new Date(
    Math.ceil(now.getTime() / 3_600_000) * 3_600_000,
  );
  const end = new Date(roundedHour.getTime() + 2 * 3_600_000);
  document.querySelector("#search-date").value =
    params.get("date") || istInputDate(roundedHour);
  document.querySelector("#start-time").value =
    params.get("from") || istInputTime(roundedHour);
  document.querySelector("#end-time").value =
    params.get("to") || istInputTime(end);
  for (const field of form.elements) {
    if (field.name && params.has(field.name))
      field.value = params.get(field.name);
  }
  document.querySelector("#destination").value = params.get("q") || "Varanasi";
}

function toUtc(date, time) {
  const value = new Date(`${date}T${time}:00+05:30`);
  if (!Number.isFinite(value.getTime()))
    throw new Error("Choose a valid date and time.");
  return value.toISOString();
}

async function geocode(query) {
  const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Could not find that location.");
  return result.data;
}

function clearResults() {
  resultContainer.replaceChildren();
  markers.clearLayers();
}

function createResultCard(listing, start, end) {
  const card = document.createElement("article");
  card.className = "card result-card";
  card.tabIndex = 0;
  const title = document.createElement("h2");
  title.textContent = listing.title;
  card.append(title);
  const meta = document.createElement("div");
  meta.className = "result-meta";
  for (const text of [
    `${(listing.distanceMeters / 1000).toFixed(1)} km away`,
    `${listing.remainingCapacity}/${listing.capacity} spaces`,
    `★ ${Number(listing.rating_avg).toFixed(1)}`,
    listing.covered ? "Covered" : listing.property_type,
  ]) {
    const span = document.createElement("span");
    span.textContent = text;
    meta.append(span);
  }
  card.append(meta);
  const bottom = document.createElement("div");
  bottom.className = "result-bottom";
  const price = document.createElement("span");
  price.className = "result-price";
  price.textContent = `₹${listing.price.totalAmount}`;
  const view = document.createElement("a");
  view.className = "btn";
  view.href = `listing.html?id=${listing.id}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
  view.textContent = "View";
  bottom.append(price, view);
  card.append(bottom);
  card.addEventListener("mouseenter", () =>
    markers.eachLayer((marker) =>
      marker.setOpacity(marker.options.listingId === listing.id ? 1 : 0.55),
    ),
  );
  card.addEventListener("mouseleave", () =>
    markers.eachLayer((marker) => marker.setOpacity(1)),
  );
  return card;
}

async function runSearch(event) {
  event?.preventDefault();
  const currentRequest = ++requestNumber;
  clearResults();
  statusLine.textContent = "Finding the destination and checking availability…";
  try {
    const query = document.querySelector("#destination").value.trim();
    if (query.length < 3)
      throw new Error("Enter a destination with at least 3 characters.");
    const place = await geocode(query);
    const start = toUtc(
      document.querySelector("#search-date").value,
      document.querySelector("#start-time").value,
    );
    let end = toUtc(
      document.querySelector("#search-date").value,
      document.querySelector("#end-time").value,
    );
    if (Date.parse(end) <= Date.parse(start))
      end = new Date(Date.parse(end) + 24 * 60 * 60_000).toISOString();
    const searchParams = new URLSearchParams({
      lat: place.lat,
      lng: place.lng,
      start,
      end,
      vehicle: form.elements.vehicle.value,
      radius: form.elements.radius.value,
      sort: form.elements.sort.value,
    });
    if (form.elements.minPrice.value)
      searchParams.set("minPrice", form.elements.minPrice.value);
    if (form.elements.maxPrice.value)
      searchParams.set("maxPrice", form.elements.maxPrice.value);
    if (form.elements.covered.checked) searchParams.set("covered", "true");
    const shareParams = new URLSearchParams({
      q: query,
      date: form.elements.date.value,
      from: form.elements.from.value,
      to: form.elements.to.value,
      vehicle: form.elements.vehicle.value,
      radius: form.elements.radius.value,
      sort: form.elements.sort.value,
    });
    if (form.elements.minPrice.value)
      shareParams.set("minPrice", form.elements.minPrice.value);
    if (form.elements.maxPrice.value)
      shareParams.set("maxPrice", form.elements.maxPrice.value);
    if (form.elements.covered.checked) shareParams.set("covered", "true");
    history.replaceState(null, "", `search.html?${shareParams}`);
    const response = await fetch(`/api/listings/search?${searchParams}`);
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Search could not be completed.");
    if (currentRequest !== requestNumber) return;
    map.setView([place.lat, place.lng], 14);
    if (!result.data.listings.length) {
      const empty = document.createElement("div");
      empty.className = "card empty-state";
      empty.textContent =
        "No parking found. Try a wider distance or another time.";
      resultContainer.append(empty);
      statusLine.textContent = `No spots near ${place.label}.`;
      return;
    }
    for (const listing of result.data.listings) {
      resultContainer.append(createResultCard(listing, start, end));
      const marker = L.marker([listing.lat, listing.lng], {
        listingId: listing.id,
      }).addTo(markers);
      const popup = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = listing.title;
      const price = document.createElement("p");
      price.textContent = `₹${listing.price.totalAmount} total`;
      const link = document.createElement("a");
      link.href = `listing.html?id=${listing.id}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
      link.textContent = "View parking";
      popup.append(name, price, link);
      marker.bindPopup(popup);
      marker.on("click", () => {
        const card = [...resultContainer.children].find(
          (item) => item.querySelector("h2")?.textContent === listing.title,
        );
        card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
    statusLine.textContent = `${result.data.listings.length} available spot(s) near ${place.label}.`;
  } catch (error) {
    if (currentRequest !== requestNumber) return;
    const card = document.createElement("div");
    card.className = "card empty-state";
    card.textContent = error.message || "Search failed. Please try again.";
    resultContainer.append(card);
    statusLine.textContent = "Search could not be completed.";
  }
}

initializeWindow();
form.addEventListener("submit", runSearch);
runSearch();
