const bookingId = Number(new URLSearchParams(location.search).get('id'));
const message = document.querySelector('#booking-message');
const detail = document.querySelector('#booking-details');
const actions = document.querySelector('#booking-actions');
function node(parent, tag, text, className = '') { const item = document.createElement(tag); item.textContent = text; if (className) item.className = className; parent.append(item); return item; }
function fmt(value) { return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value)); }
function button(label, action) { const item = document.createElement('button'); item.type = 'button'; item.className = 'btn'; item.textContent = label; item.addEventListener('click', action); actions.append(item); return item; }
async function post(path, body = {}) { const response = await fetch(`/api/bookings/${bookingId}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Request failed.'); return result.data; }

function render(booking, viewerId) {
  detail.replaceChildren();
  node(detail, 'h1', booking.listing_title);
  node(detail, 'p', `${booking.address}, ${booking.city}`,'listing-address');
  node(detail, 'p', `Status: ${booking.status} · Booking #${booking.id}`);
  node(detail, 'p', `${fmt(booking.start_time)} – ${fmt(booking.end_time)}`);
  node(detail, 'p', `${booking.vehicles_count} vehicle(s) · Parking ₹${booking.parking_fee} · Service ₹${booking.service_fee} · Total ₹${booking.total_amount}`);
  if (viewerId === booking.driver_id) {
    node(detail, 'p', `Host: ${booking.host_name} · ★ ${Number(booking.host_rating_avg).toFixed(1)} (${booking.host_rating_count} review(s))`);
  } else {
    node(detail, 'p', `Driver: ${booking.driver_name} · ★ ${Number(booking.driver_rating_avg).toFixed(1)} (${booking.driver_rating_count} review(s))`);
    node(detail, 'p', `Host: ${booking.host_name}`);
  }
  if (booking.entry_instructions) node(detail, 'p', `Entry instructions: ${booking.entry_instructions}`);
  if (booking.rules) node(detail, 'p', `Rules: ${booking.rules}`);
  if (booking.reviews.length) {
    node(detail, 'h2', 'Booking reviews');
    for (const review of booking.reviews) {
      const target = review.target_listing_id ? 'Parking spot' : review.target_user_id === booking.owner_id ? 'Host' : 'Driver';
      const author = review.reviewer_id === booking.driver_id ? booking.driver_name : booking.host_name;
      node(detail, 'p', `${target}: ★ ${review.rating}/5 · ${author}${review.comment ? ` — ${review.comment}` : ''}`, 'review-item');
    }
  }
  const directions = document.createElement('a'); directions.className = 'btn'; directions.href = `https://www.google.com/maps/dir/?api=1&destination=${booking.lat},${booking.lng}`; directions.target = '_blank'; directions.rel = 'noopener noreferrer'; directions.textContent = 'Get directions'; detail.append(directions);

  actions.replaceChildren();
  if (viewerId === booking.driver_id && booking.status === 'confirmed') {
    const now = Date.now();
    if (now >= Date.parse(booking.start_time) - 15 * 60_000 && now < Date.parse(booking.end_time)) button('Start parking', () => doAction('start'));
    button('Cancel booking', async () => { if (confirm('Cancel this booking?')) await doAction('cancel'); });
  }
  if (viewerId === booking.driver_id && booking.status === 'active') {
    button('End parking', () => doAction('end'));
    if (Date.parse(booking.end_time) - Date.now() <= 30 * 60_000 && Date.parse(booking.end_time) >= Date.now()) {
      button('Extend 1 hour', () => doAction('extend', { hours: 1 }));
      button('Extend 2 hours', () => doAction('extend', { hours: 2 }));
    }
  }
  if (booking.status === 'completed') {
    if (viewerId === booking.driver_id) {
      const listingReviewed = booking.reviews.some((review) => review.reviewer_id === viewerId && review.target_listing_id === booking.listing_id);
      const hostReviewed = booking.reviews.some((review) => review.reviewer_id === viewerId && review.target_user_id === booking.owner_id);
      if (!listingReviewed) renderReviewForm('Review the parking spot', 'reviews');
      if (!hostReviewed) renderReviewForm('Review the host', 'host-review');
    } else if (viewerId === booking.owner_id) {
      const driverReviewed = booking.reviews.some((review) => review.reviewer_id === viewerId && review.target_user_id === booking.driver_id);
      if (!driverReviewed) renderReviewForm('Review the driver', 'driver-review');
    }
  }
}

async function doAction(path, body) {
  try { const result = await post(path, body); message.textContent = result.refunded === false ? 'Booking cancelled. This booking is inside the no-refund window.' : 'Booking updated.'; await loadBooking(); }
  catch (error) { message.textContent = error.message; }
}

let reviewFormCount = 0;
function renderReviewForm(title, endpoint) {
  reviewFormCount += 1;
  const suffix = reviewFormCount;
  const form = document.createElement('form'); form.className = 'review-form';
  node(form, 'h2', title);
  const ratingWrap = document.createElement('div'); ratingWrap.className = 'input-group';
  const label = node(ratingWrap, 'label', 'Rating'); label.htmlFor = `review-rating-${suffix}`;
  const rating = document.createElement('select'); rating.id = `review-rating-${suffix}`; rating.required = true;
  for (let stars = 5; stars >= 1; stars -= 1) { const option = document.createElement('option'); option.value = stars; option.textContent = `${stars} star${stars === 1 ? '' : 's'}`; rating.append(option); }
  ratingWrap.append(rating); form.append(ratingWrap);
  const commentLabel = node(form, 'label', 'Comment'); commentLabel.htmlFor = `review-comment-${suffix}`;
  const comment = document.createElement('textarea'); comment.id = `review-comment-${suffix}`; comment.maxLength = 1000; form.append(comment);
  const submit = document.createElement('button'); submit.className = 'btn btn-primary'; submit.textContent = 'Submit review'; form.append(submit);
  form.addEventListener('submit', async (event) => { event.preventDefault(); submit.disabled = true; try { await post(endpoint, { rating: Number(rating.value), comment: comment.value }); message.textContent = 'Thanks for your review.'; await loadBooking(); } catch (error) { message.textContent = error.message; submit.disabled = false; } });
  actions.append(form);
}

async function loadBooking() {
  if (!Number.isInteger(bookingId) || bookingId < 1) { message.textContent = 'Choose a booking to view.'; return; }
  try {
    const response = await fetch(`/api/bookings/${bookingId}`);
    const result = await response.json();
    if (response.status === 401) {
      message.replaceChildren(document.createTextNode('Log in to open this booking. '));
      const link = document.createElement('a'); link.href = `login.html?next=${encodeURIComponent(`booking.html?id=${bookingId}`)}`; link.textContent = 'Log in'; message.append(link);
      return;
    }
    if (!response.ok) throw new Error(result.error || 'Could not load booking.');
    render(result.data.booking, result.data.viewer_id); message.textContent = '';
  }
  catch (error) { message.textContent = error.message; }
}
loadBooking();
