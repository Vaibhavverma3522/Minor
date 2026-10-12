const nav = `<header class="site-header"><div class="nav-shell"><a class="brand" href="index.html" aria-label="SPOTT home"><img class="brand-mark" src="images/logo.png" alt=""><span class="brand-name">SPOTT</span></a><nav class="site-nav" aria-label="Main navigation"><a class="nav-link" href="index.html">Home</a><a class="nav-link" href="search.html">Find Parking</a><a class="nav-link" href="add-location.html">List a Spot</a><a class="nav-link" href="bookings.html">My Bookings</a><a class="nav-link" href="dashboard.html">Dashboard</a><a class="nav-link nav-login" id="login-link" href="login.html">Login</a><a class="nav-link" id="account-link" href="dashboard.html" hidden>Account</a><button class="nav-link" id="logout-link" type="button" hidden>Log out</button></nav></div></header>`;
const footer = `<footer class="site-footer"><div class="footer-inner"><span>© ${new Date().getFullYear()} SPOTT · Parking made easier.</span><div class="footer-links"><a href="mailto:hello@spott.example">Contact</a><a href="index.html#why">Why SPOTT</a></div></div></footer>`;
document.body.insertAdjacentHTML("afterbegin", nav);
document.body.insertAdjacentHTML("beforeend", footer);

const loginLink = document.querySelector('#login-link');
const accountLink = document.querySelector('#account-link');
const logoutLink = document.querySelector('#logout-link');
fetch('/api/auth/me').then(async (response) => {
  if (!response.ok) return;
  const { user } = (await response.json()).data;
  loginLink.hidden = true;
  accountLink.hidden = false;
  accountLink.title = `Signed in as ${user.name}`;
  logoutLink.hidden = false;
}).catch(() => {});
logoutLink.addEventListener('click', async () => {
  logoutLink.disabled = true;
  try {
    const response = await fetch('/api/auth/logout', { method: 'POST' });
    if (!response.ok) throw new Error('Could not log out. Please try again.');
    location.assign('index.html');
  } catch (error) {
    logoutLink.disabled = false;
    logoutLink.title = error.message;
  }
});
