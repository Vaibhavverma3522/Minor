# SPOTT Project Instructions

SPOTT is a peer-to-peer parking marketplace. Read `docs/PRODUCT_CONTEXT.md` before making product changes. The marketplace model is location + time + capacity + price; listings have shared capacity, not individually numbered slots.

## Stack and layout

- Backend: Node.js, Express, SQLite through `better-sqlite3`; password hashes use bcrypt.
- Frontend: semantic HTML, CSS, and vanilla JavaScript; no build step.
- Maps: Leaflet and OpenStreetMap; geocoding uses Nominatim politely.
- Currency: integer whole rupees; demo city: Varanasi, Uttar Pradesh.
- `/public`: static pages, `css/`, `js/`, and `images/`.
- `/server`: Express app, database schema, routes, middleware, and services.
- `/docs`: product context and API documentation.

## Design

Keep the existing dark glass style and SPOTT branding. Define shared tokens once in `public/css/base.css`; page styles belong in small page-specific stylesheets. Use relative asset paths. Keep layouts usable from 360px up. Labels, semantic elements, keyboard focus, and readable contrast are required.

## Data and safety rules

- Validate user input on both client and server. Use parameterized SQL only.
- Never store plain-text passwords or trust client-provided user ids, prices, or totals.
- API responses use `{ ok: true, data }` or `{ ok: false, error }`.
- Store times as ISO 8601 UTC strings and interpret listing hours in `Asia/Kolkata`.
- Account roles are `driver` and `host`; listings move through `draft`, `pending`, `approved`, `rejected`, or `suspended`.
- Only approved listings are searchable. Booking states are `confirmed`, `active`, `completed`, and `cancelled`.
- Availability uses half-open `[start, end)` windows. Subtract vehicles in overlapping confirmed/active bookings. Capacity checks and booking inserts must share one transaction.
- Price is `ceil(hours) × hourly_price`; service fee is 10% rounded; host payout equals parking fee. Respect listing minimum and maximum duration and open hours.
- Stay within MVP scope. Defer subscriptions, dynamic pricing, QR/geofence check-in, EV charging logic, and other items listed in `Features to Defer`.

Keep functions small, explain why in comments, and avoid unused code or new dependencies without documenting their purpose. Update setup/API documentation when behavior changes.
