const form = document.querySelector("#addLocationForm");
const message = document.querySelector("#access-message");
const becomeHost = document.querySelector("#become-host");
const saveButton = document.querySelector("#save-listing");
const photoInput = document.querySelector("#photos");
const previewContainer = document.querySelector("#photo-previews");
let selectedPhotos = [];
const selectedBlackouts = [];
const blackoutDateInput = document.querySelector("#blackout-date");
const blackoutList = document.querySelector("#blackout-days");
blackoutDateInput.min = new Date(Date.now() + 330 * 60_000)
  .toISOString()
  .slice(0, 10);
const latInput = document.querySelector("#latitude");
const lngInput = document.querySelector("#longitude");
const hostMap = L.map("host-map").setView(
  [Number(latInput.value), Number(lngInput.value)],
  14,
);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
}).addTo(hostMap);
const pin = L.marker([Number(latInput.value), Number(lngInput.value)], {
  draggable: true,
}).addTo(hostMap);
pin.on("dragend", () => {
  const point = pin.getLatLng();
  latInput.value = point.lat.toFixed(6);
  lngInput.value = point.lng.toFixed(6);
});
function syncPin() {
  const lat = Number(latInput.value);
  const lng = Number(lngInput.value);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    pin.setLatLng([lat, lng]);
    hostMap.setView([lat, lng]);
  }
}
latInput.addEventListener("change", syncPin);
lngInput.addEventListener("change", syncPin);

photoInput.addEventListener("change", () => {
  const added = [...photoInput.files];
  if (selectedPhotos.length + added.length > 6) {
    message.textContent = "Choose no more than 6 photos.";
    photoInput.value = "";
    return;
  }
  if (
    added.some(
      (file) =>
        file.size > 3 * 1024 * 1024 ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.type),
    )
  ) {
    message.textContent =
      "Photos must be JPEG, PNG, or WebP and 3 MB or smaller.";
    photoInput.value = "";
    return;
  }
  selectedPhotos.push(...added);
  renderPreviews();
  photoInput.value = "";
});

function renderPreviews() {
  previewContainer.replaceChildren();
  selectedPhotos.forEach((file, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "photo-preview";
    const image = document.createElement("img");
    image.src = URL.createObjectURL(file);
    image.alt = `Parking photo ${index + 1}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      selectedPhotos.splice(index, 1);
      renderPreviews();
    });
    wrapper.append(image, remove);
    previewContainer.append(wrapper);
  });
}

function renderBlackouts() {
  blackoutList.replaceChildren();
  selectedBlackouts.forEach((date) => {
    const chip = document.createElement("span");
    chip.className = "blackout-chip";
    const text = document.createElement("span");
    text.textContent = date;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove closed date ${date}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      selectedBlackouts.splice(selectedBlackouts.indexOf(date), 1);
      renderBlackouts();
    });
    chip.append(text, remove);
    blackoutList.append(chip);
  });
}

document.querySelector("#add-blackout").addEventListener("click", () => {
  const date = blackoutDateInput.value;
  if (!date) {
    message.textContent = "Choose a date to mark as closed.";
    return;
  }
  if (selectedBlackouts.length >= 60) {
    message.textContent = "Add no more than 60 closed dates.";
    return;
  }
  if (selectedBlackouts.includes(date)) {
    message.textContent = "That date is already marked closed.";
    return;
  }
  selectedBlackouts.push(date);
  selectedBlackouts.sort();
  blackoutDateInput.value = "";
  message.textContent = "";
  renderBlackouts();
});

document.querySelector("#find-location").addEventListener("click", async () => {
  const query = [
    form.elements.address.value,
    form.elements.city.value,
    form.elements.pincode.value,
  ]
    .filter(Boolean)
    .join(", ");
  message.textContent = "Looking up this address…";
  try {
    const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not find address.");
    latInput.value = result.data.lat;
    lngInput.value = result.data.lng;
    syncPin();
    message.textContent = `Map pin found. Drag it to refine the location. ${result.attribution || ""}`;
  } catch (error) {
    message.textContent = error.message;
  }
});

function showSignInPrompt() {
  message.replaceChildren(
    document.createTextNode(
      "Log in with a host account to save your parking spot. ",
    ),
  );
  const link = document.createElement("a");
  link.href = "login.html?next=add-location.html";
  link.textContent = "Log in or create an account";
  message.append(link);
}

async function loadHostAccess() {
  try {
    const response = await fetch("/api/auth/me");
    if (!response.ok) return showSignInPrompt();
    const { user } = (await response.json()).data;
    if (user.roles.includes("host")) {
      form.hidden = false;
    } else {
      message.textContent = `Signed in as ${user.name}. Enable host mode to list a spot.`;
      becomeHost.hidden = false;
    }
  } catch {
    message.textContent = "Could not connect to SPOTT. Refresh and try again.";
  }
}

becomeHost.addEventListener("click", async () => {
  becomeHost.disabled = true;
  try {
    const response = await fetch("/api/auth/become-host", { method: "POST" });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not enable host mode.");
    becomeHost.hidden = true;
    message.textContent = "Host mode is ready. Add your parking spot below.";
    form.hidden = false;
  } catch (error) {
    message.textContent = error.message;
    becomeHost.disabled = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  saveButton.textContent = "Saving…";
  message.textContent = "";
  const body = {
    title: form.elements["spot-name"].value,
    propertyType: form.elements["spot-type"].value,
    hourlyPrice: Number(form.elements.price.value),
    dailyPrice: form.elements["daily-price"].value
      ? Number(form.elements["daily-price"].value)
      : null,
    minHours: Number(form.elements["min-hours"].value),
    maxHours: Number(form.elements["max-hours"].value),
    capacity: Number(form.elements.capacity.value),
    address: form.elements.address.value,
    city: form.elements.city.value,
    pincode: form.elements.pincode.value,
    lat: Number(form.elements.latitude.value),
    lng: Number(form.elements.longitude.value),
    vehicleTypes: [
      ...form.querySelectorAll('input[name="vehicleType"]:checked'),
    ].map((input) => input.value),
    amenities: [...form.querySelectorAll('input[name="amenity"]:checked')].map(
      (input) => input.value,
    ),
    surface: form.elements.surface.value,
    rules: form.elements.rules.value,
    entryInstructions: form.elements["entry-instructions"].value,
    availability: [...document.querySelectorAll(".hours-row")]
      .filter((row) => row.querySelector('input[type="checkbox"]').checked)
      .map((row) => ({
        weekday: Number(row.dataset.weekday),
        startTime: row.querySelectorAll('input[type="time"]')[0].value,
        endTime: row.querySelectorAll('input[type="time"]')[1].value,
      })),
    blackoutDates: selectedBlackouts,
  };
  try {
    const response = await fetch("/api/listings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not save this spot.");
    const listingId = result.data.listing.id;
    let photoError = false;
    if (selectedPhotos.length) {
      try {
        const upload = new FormData();
        selectedPhotos.forEach((photo) => upload.append("photos", photo));
        const photoResponse = await fetch(`/api/listings/${listingId}/photos`, {
          method: "POST",
          body: upload,
        });
        const photoResult = await photoResponse.json();
        photoError = !photoResponse.ok;
        if (photoError)
          message.textContent =
            photoResult.error ||
            "Spot saved, but photos could not be uploaded.";
      } catch {
        photoError = true;
      }
    }
    location.assign(
      `dashboard.html?created=1${photoError ? "&photoError=1" : ""}`,
    );
  } catch (error) {
    message.textContent =
      error.message || "Connection problem. Please try again.";
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Save Spot";
  }
});

loadHostAccess();
