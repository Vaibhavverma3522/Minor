const toggle = document.querySelector('#mode-toggle');
const registrationFields = document.querySelectorAll('.registration-field');
let registering = false;
toggle.addEventListener('click', () => {
  registering = !registering;
  registrationFields.forEach((field) => {
    field.hidden = !registering;
    const input = field.querySelector('input');
    if (input.type !== 'checkbox') input.required = registering;
  });
  document.querySelector('#form-title').textContent = registering ? 'Create your SPOTT account' : 'Welcome to SPOTT';
  document.querySelector('#form-intro').textContent = registering ? 'Create an account to find or list parking.' : 'Log in to manage your parking.';
  document.querySelector('#submit-label').textContent = registering ? 'Create Account' : 'Log In';
  document.querySelector('#mode-prompt').textContent = registering ? 'Already have an account?' : 'New to SPOTT?';
  toggle.textContent = registering ? 'Log in' : 'Create an account';
  document.querySelector('.login-only').hidden = registering;
  document.querySelector('#password').autocomplete = registering ? 'new-password' : 'current-password';
});

const form = document.querySelector('#account-form');
const message = document.querySelector('#form-message');
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.querySelector('#submit-label');
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = registering ? 'Creating account…' : 'Logging in…';
  message.textContent = '';
  const body = {
    email: form.elements.email.value,
    password: form.elements.password.value,
  };
  if (registering) {
    body.name = form.elements.name.value;
    body.phone = form.elements.phone.value;
    body.host = form.elements.host.checked;
  } else {
    body.remember = form.elements.remember.checked;
  }
  try {
    const response = await fetch(`/api/auth/${registering ? 'register' : 'login'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not sign in.');
    const next = new URLSearchParams(location.search).get('next');
    let safeNext = '';
    if (next) {
      try {
        const destination = new URL(next, location.origin);
        const page = destination.pathname.split('/').pop();
        const allowedPage = ['add-location.html', 'admin.html', 'booking.html', 'bookings.html', 'dashboard.html', 'index.html'].includes(page);
        const allowedListing = page === 'listing.html' && /^\d+$/.test(destination.searchParams.get('id') || '');
        if (destination.origin === location.origin && (allowedPage || allowedListing)) safeNext = destination.pathname + destination.search + destination.hash;
      } catch {}
    }
    location.assign(safeNext || (result.data.user.active_mode === 'host' ? 'dashboard.html' : 'index.html'));
  } catch (error) {
    message.textContent = error.message || 'Connection problem. Please try again.';
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});
