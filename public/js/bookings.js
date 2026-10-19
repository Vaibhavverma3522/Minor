const list = document.querySelector("#booking-list");
const info = document.querySelector("#bookings-message");
const scopeSelect = document.querySelector("#booking-scope");
const tabButtons = [...document.querySelectorAll("[data-tab]")];
let allBookings = [];
let activeTab = "upcoming";

function format(date) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(date));
}
function element(tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function render() {
  list.replaceChildren();
  const now = Date.now();
  const filtered = allBookings.filter((booking) => {
    if (activeTab === "cancelled") return booking.status === "cancelled";
    if (activeTab === "active") return booking.status === "active";
    if (activeTab === "past")
      return (
        ["completed"].includes(booking.status) ||
        (booking.status === "confirmed" && Date.parse(booking.end_time) < now)
      );
    return (
      booking.status === "confirmed" && Date.parse(booking.end_time) >= now
    );
  });
  if (!filtered.length) {
    const empty = element(
      "article",
      "No bookings in this section.",
      "card empty-state",
    );
    list.append(empty);
    return;
  }
  for (const booking of filtered) {
    const card = document.createElement("article");
    card.className = "card listing-card";
    card.append(element("h2", booking.listing_title));
    card.append(element("p", `${booking.address}, ${booking.city}`, "muted"));
    card.append(
      element(
        "p",
        `${format(booking.start_time)} – ${format(booking.end_time)}`,
      ),
    );
    card.append(
      element(
        "p",
        `${booking.vehicles_count} vehicle(s) · ₹${booking.total_amount} · ${booking.status}`,
      ),
    );
    const link = document.createElement("a");
    link.className = "btn";
    link.href = `booking.html?id=${booking.id}`;
    link.textContent = "Open booking";
    card.append(link);
    list.append(card);
  }
}

async function loadBookings() {
  info.textContent = "Loading bookings…";
  try {
    const response = await fetch(`/api/bookings?scope=${scopeSelect.value}`);
    const result = await response.json();
    if (response.status === 401) {
      info.replaceChildren(
        document.createTextNode("Log in to see your bookings. "),
      );
      const link = document.createElement("a");
      link.href = "login.html?next=bookings.html";
      link.textContent = "Log in";
      info.append(link);
      list.replaceChildren();
      return;
    }
    if (!response.ok)
      throw new Error(result.error || "Could not load bookings.");
    allBookings = result.data.bookings;
    info.textContent = `${allBookings.length} booking(s)`;
    render();
  } catch (error) {
    info.textContent = error.message || "Could not load bookings.";
    list.replaceChildren();
  }
}

tabButtons.forEach((button) =>
  button.addEventListener("click", () => {
    activeTab = button.dataset.tab;
    tabButtons.forEach((item) =>
      item.classList.toggle("active", item === button),
    );
    render();
  }),
);
scopeSelect.addEventListener("change", loadBookings);
if (new URLSearchParams(location.search).get("scope") === "host")
  scopeSelect.value = "host";
loadBookings();
