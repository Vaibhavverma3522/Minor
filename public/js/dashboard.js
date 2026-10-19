const message = document.querySelector("#dashboard-message");
const results = document.querySelector("#listing-results");

function addText(parent, tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function showLogin() {
  message.replaceChildren(
    document.createTextNode("Log in to see spots you have listed. "),
  );
  const link = document.createElement("a");
  link.href = "login.html?next=dashboard.html";
  link.textContent = "Log in";
  message.append(link);
}

async function loadDashboard() {
  try {
    const userResponse = await fetch("/api/auth/me");
    if (!userResponse.ok) return showLogin();
    const { user } = (await userResponse.json()).data;
    if (!user.roles.includes("host")) {
      message.textContent = "Enable host mode when you list your first spot.";
      return;
    }

    const summaryResponse = await fetch("/api/bookings/host-summary");
    if (summaryResponse.ok) {
      const { data } = await summaryResponse.json();
      document.querySelector("#upcoming-bookings").textContent =
        data.upcoming_bookings || 0;
      document.querySelector("#active-bookings").textContent =
        data.active_bookings || 0;
      document.querySelector("#approved-spaces").textContent =
        data.approved_spaces || 0;
      document.querySelector("#host-rating").textContent =
        `${Number(data.host_rating_avg).toFixed(1)} ★ (${data.host_rating_count} review${data.host_rating_count === 1 ? "" : "s"})`;
      document.querySelector("#host-proceeds").textContent =
        `₹${data.recorded_proceeds || 0}`;
      document.querySelector("#host-metrics").hidden = false;
    }

    const response = await fetch("/api/listings/mine");
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Could not load your listings.");
    const listings = result.data.listings;
    if (!listings.length) {
      message.textContent =
        "You have not listed a spot yet. Add one and it will appear here.";
      return;
    }
    message.textContent = `${listings.length} parking ${listings.length === 1 ? "spot" : "spots"} listed by ${user.name}.`;
    for (const listing of listings) {
      const card = document.createElement("article");
      card.className = "card listing-card";
      const photoPath = listing.photos?.[0]?.path;
      if (photoPath) {
        const photo = document.createElement("img");
        photo.className = "dashboard-listing-photo";
        photo.src = photoPath;
        photo.alt = `Photo of ${listing.title}`;
        card.append(photo);
      }
      const content = document.createElement("div");
      addText(content, "h2", listing.title);
      addText(
        content,
        "p",
        `${listing.address}, ${listing.city} ${listing.pincode}`,
        "muted",
      );
      addText(
        content,
        "p",
        `Capacity: ${listing.capacity} · ₹${listing.hourly_price} per hour`,
      );
      const statusLabel =
        listing.status === "pending"
          ? "Pending review"
          : listing.status[0].toUpperCase() + listing.status.slice(1);
      addText(
        content,
        "span",
        statusLabel,
        `status-badge status-${listing.status}`,
      );
      if (listing.status === "rejected" && listing.rejection_reason)
        addText(
          content,
          "p",
          `Review feedback: ${listing.rejection_reason}`,
          "muted",
        );
      if (listing.status === "approved") {
        const view = document.createElement("a");
        view.className = "btn dashboard-view";
        view.href = `listing.html?id=${listing.id}`;
        view.textContent = "View listing";
        content.append(view);
      }
      card.append(content);
      results.append(card);
    }
    if (new URLSearchParams(location.search).has("created")) {
      message.textContent =
        "Your spot was saved and is now listed below as pending review.";
    }
    if (new URLSearchParams(location.search).has("photoError")) {
      message.textContent =
        "Your spot was saved, but its photos could not be uploaded. Open List a Spot to add them again.";
    }
  } catch (error) {
    message.textContent =
      error.message || "Could not connect to SPOTT. Refresh and try again.";
  }
}

loadDashboard();
