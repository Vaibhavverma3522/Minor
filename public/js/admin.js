const statusMessage = document.querySelector('#admin-message');
const pendingList = document.querySelector('#pending-listings');

function addText(parent, tag, value, className = '') {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

async function moderate(id, status, reason, button) {
  button.disabled = true;
  try {
    const response = await fetch(`/api/admin/listings/${id}/moderate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, reason }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not update listing.');
    button.closest('article').remove();
    statusMessage.textContent = `Listing ${status}.`;
  } catch (error) {
    statusMessage.textContent = error.message;
    button.disabled = false;
  }
}

async function loadPending() {
  try {
    const response = await fetch('/api/admin/listings/pending');
    const result = await response.json();
    if (response.status === 401) {
      statusMessage.replaceChildren(document.createTextNode('Sign in with an admin account to review listings. '));
      const link = document.createElement('a'); link.href = 'login.html?next=admin.html'; link.textContent = 'Log in'; statusMessage.append(link);
      return;
    }
    if (!response.ok) throw new Error(result.error || 'Could not load pending listings.');
    const listings = result.data.listings;
    statusMessage.textContent = listings.length ? `${listings.length} listing(s) need review.` : 'No pending listings.';
    for (const listing of listings) {
      const card = document.createElement('article');
      card.className = 'card listing-card';
      addText(card, 'h2', listing.title);
      addText(card, 'p', `${listing.address}, ${listing.city} ${listing.pincode}`, 'muted');
      addText(card, 'p', `Host: ${listing.host_name} · Capacity: ${listing.capacity} · ₹${listing.hourly_price}/hour`);
      const reason = document.createElement('textarea');
      reason.setAttribute('aria-label', `Rejection reason for ${listing.title}`);
      reason.placeholder = 'Reason required to reject';
      card.append(reason);
      const actions = document.createElement('div');
      actions.className = 'admin-actions';
      const approve = document.createElement('button');
      approve.type = 'button'; approve.className = 'btn btn-primary'; approve.textContent = 'Approve';
      approve.addEventListener('click', () => moderate(listing.id, 'approved', '', approve));
      const reject = document.createElement('button');
      reject.type = 'button'; reject.className = 'btn'; reject.textContent = 'Reject';
      reject.addEventListener('click', () => moderate(listing.id, 'rejected', reason.value, reject));
      actions.append(approve, reject);
      card.append(actions);
      pendingList.append(card);
    }
  } catch (error) {
    statusMessage.textContent = error.message || 'Could not load pending listings.';
  }
}

loadPending();
