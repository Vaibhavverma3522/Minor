const listingId = Number(new URLSearchParams(location.search).get("id"));
const message = document.querySelector("#listing-message");
const details = document.querySelector("#listing-details");
const reviewPanel = document.querySelector("#reviews");
const quoteForm = document.querySelector("#quote-form");
const quoteResult = document.querySelector("#quote-result");
let listingData = null;
let quotePayload = null;

function createText(parent, tag, value, className = "") {
  const item = document.createElement(tag);
  item.textContent = value;
  if (className) item.className = className;
  parent.append(item);
  return item;
}
function formatTime(value) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}
function localFields(date) {
  const shifted = new Date(
    new Date(date).getTime() + 330 * 60_000,
  ).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}
function toUtc(date, time) {
  return new Date(`${date}T${time}:00+05:30`).toISOString();
}

function renderListing(listing) {
  details.replaceChildren();
  if (listing.photos.length) {
    const gallery = document.createElement("div");
    gallery.className = "listing-gallery";
    for (const [index, photo] of listing.photos.entries()) {
      const image = document.createElement("img");
      image.src = photo;
      image.alt = `${listing.title} photo ${index + 1}`;
      gallery.append(image);
    }
    details.append(gallery);
  }
  createText(details, "p", listing.property_type, "muted");
  createText(details, "h1", listing.title);
  createText(
    details,
    "p",
    `${listing.address}, ${listing.city} ${listing.pincode}`,
    "listing-address",
  );
  createText(
    details,
    "p",
    `★ ${Number(listing.rating_avg).toFixed(1)} · ${listing.rating_count} parking review(s) · Hosted by ${listing.host_name} · Host ★ ${Number(listing.host_rating_avg).toFixed(1)} (${listing.host_rating_count} review(s))`,
  );
  createText(details, "h2", "Parking details");
  createText(
    details,
    "p",
    `${listing.capacity} vehicle spaces · ${listing.covered ? "Covered" : "Open"} · ${listing.surface} surface`,
  );
  createText(details, "p", `Vehicles: ${listing.vehicle_types.join(", ")}`);
  createText(
    details,
    "p",
    `₹${listing.hourly_price} per hour${listing.daily_price ? ` · ₹${listing.daily_price} per 24 hours` : ""} · Minimum ${listing.min_hours} hour(s) · Maximum ${listing.max_hours} hour(s)`,
  );
  if (listing.rules) createText(details, "p", `Rules: ${listing.rules}`);
  if (listing.entry_instructions)
    createText(details, "p", `Entry: ${listing.entry_instructions}`);
  const openHours = listing.availability_rules
    .map(
      (rule) =>
        `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][rule.weekday]} ${rule.start_time}–${rule.end_time}`,
    )
    .join(" · ");
  createText(
    details,
    "p",
    openHours ? `Available: ${openHours}` : "Availability not provided.",
  );
  const tags = document.createElement("div");
  tags.className = "listing-tags";
  for (const amenity of listing.amenities)
    createText(tags, "span", amenity, "listing-tag");
  details.append(tags);
  const mapElement = document.createElement("div");
  mapElement.id = "listing-map";
  mapElement.setAttribute("aria-label", "Map location of the parking listing");
  details.append(mapElement);
  const map = L.map(mapElement).setView([listing.lat, listing.lng], 16);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  }).addTo(map);
  L.marker([listing.lat, listing.lng])
    .addTo(map)
    .bindPopup(listing.title)
    .openPopup();
}

function renderReviews(reviews, hostReviews) {
  reviewPanel.replaceChildren();
  for (const [heading, list] of [
    ["Parking spot", reviews],
    ["Host", hostReviews],
  ]) {
    createText(reviewPanel, "h3", heading);
    if (!list.length) {
      createText(reviewPanel, "p", "No reviews yet.", "muted");
      continue;
    }
    for (const review of list) {
      const item = document.createElement("article");
      item.className = "review-item";
      createText(
        item,
        "strong",
        `★ ${review.rating}/5 · ${review.reviewer_name}`,
      );
      createText(item, "p", review.comment || "No written comment.");
      createText(item, "small", formatTime(review.created_at), "muted");
      reviewPanel.append(item);
    }
  }
}

async function loadVehicles() {
  try {
    const response = await fetch("/api/vehicles/mine");
    if (response.status === 401) {
      document.querySelector(".add-vehicle").hidden = true;
      const prompt = document.createElement("p");
      prompt.className = "login-prompt";
      prompt.append(
        document.createTextNode("Log in to add a vehicle and book this spot. "),
      );
      const link = document.createElement("a");
      link.href = `login.html?next=${encodeURIComponent(`listing.html?id=${listingId}`)}`;
      link.textContent = "Log in";
      prompt.append(link);
      quoteResult.replaceChildren(prompt);
      return;
    }
    if (!response.ok) throw new Error("Could not load your saved vehicles.");
    const result = await response.json();
    for (const vehicle of result.data.vehicles) {
      const option = document.createElement("option");
      option.value = vehicle.id;
      option.textContent = `${vehicle.label} · ${vehicle.type}${vehicle.registration_number ? ` · ${vehicle.registration_number}` : ""}`;
      document.querySelector("#vehicle-select").append(option);
    }
  } catch (error) {
    quoteResult.textContent =
      error.message || "Could not load your saved vehicles.";
  }
}

async function loadListing() {
  if (!Number.isInteger(listingId) || listingId < 1) {
    message.textContent = "No listing was selected.";
    return;
  }
  try {
    const response = await fetch(`/api/listings/${listingId}`);
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not load this listing.");
    listingData = result.data.listing;
    document.title = `${listingData.title} | SPOTT`;
    renderListing(listingData);
    renderReviews(listingData.reviews, listingData.host_reviews);
    message.textContent = "";
    const start = new URLSearchParams(location.search).get("start");
    const end = new URLSearchParams(location.search).get("end");
    if (start) {
      const fields = localFields(start);
      document.querySelector("#booking-date").value = fields.date;
      document.querySelector("#booking-start").value = fields.time;
    } else {
      const now = new Date();
      const next = new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000);
      const fields = localFields(next.toISOString());
      document.querySelector("#booking-date").value = fields.date;
      document.querySelector("#booking-start").value = fields.time;
    }
    if (end)
      document.querySelector("#booking-end").value = localFields(end).time;
    else {
      const [hour, minute] = document
        .querySelector("#booking-start")
        .value.split(":")
        .map(Number);
      document.querySelector("#booking-end").value =
        `${String((hour + 2) % 24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    }
    loadVehicles();
  } catch (error) {
    message.textContent = error.message;
  }
}

quoteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  quoteResult.replaceChildren();
  const start = toUtc(
    document.querySelector("#booking-date").value,
    document.querySelector("#booking-start").value,
  );
  let end = toUtc(
    document.querySelector("#booking-date").value,
    document.querySelector("#booking-end").value,
  );
  if (Date.parse(end) <= Date.parse(start))
    end = new Date(Date.parse(end) + 24 * 60 * 60_000).toISOString();
  quotePayload = {
    listingId,
    start,
    end,
    vehicleId: document.querySelector("#vehicle-select").value || null,
    vehiclesCount: 1,
  };
  try {
    const response = await fetch("/api/bookings/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(quotePayload),
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401) {
        const link = createText(quoteResult, "a", "Log in to book this spot");
        link.href = `login.html?next=${encodeURIComponent(`listing.html?id=${listingId}`)}`;
        return;
      }
      throw new Error(result.error || "Could not quote that time.");
    }
    const price = result.data.price;
    const breakdown = document.createElement("div");
    breakdown.className = "price-breakdown";
    const line = (label, amount, total = false) => {
      const row = document.createElement("p");
      row.className = `price-line${total ? " price-total" : ""}`;
      createText(row, "span", label);
      createText(row, "span", `₹${amount}`);
      breakdown.append(row);
    };
    line("Parking fee", price.parkingFee);
    line("Service fee", price.serviceFee);
    line("Total", price.totalAmount, true);
    const pay = document.createElement("button");
    pay.type = "button";
    pay.className = "btn btn-primary full-width";
    pay.textContent = `Confirm & pay ₹${price.totalAmount} (simulated)`;
    pay.addEventListener("click", () => createBooking(pay));
    quoteResult.append(breakdown, pay);
  } catch (error) {
    createText(quoteResult, "p", error.message, "inline-message");
  }
});

async function createBooking(button) {
  button.disabled = true;
  button.textContent = "Processing…";
  try {
    const response = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(quotePayload),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not confirm the booking.");
    location.assign(`booking.html?id=${result.data.bookingId}`);
  } catch (error) {
    createText(quoteResult, "p", error.message, "inline-message");
    button.disabled = false;
    button.textContent = "Try payment again";
  }
}

document
  .querySelector("#vehicle-form")
  .addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const response = await fetch("/api/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: form.elements["vehicle-label"].value,
          type: form.elements["vehicle-type"].value,
          registrationNumber: form.elements["vehicle-registration"].value,
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not save vehicle.");
      const option = document.createElement("option");
      option.value = result.data.vehicle.id;
      option.textContent = `${result.data.vehicle.label} · ${result.data.vehicle.type}`;
      option.selected = true;
      document.querySelector("#vehicle-select").append(option);
      form.reset();
    } catch (error) {
      createText(quoteResult, "p", error.message, "inline-message");
    }
  });

loadListing();
