# SPOTT

SPOTT is a peer-to-peer parking marketplace MVP. Drivers can search approved parking spots, check availability and pricing, book a space, manage a parking session, and leave a review. Hosts can list spots, add photos, and track their listings. Admins can approve or reject new listings.

## Requirements

- Node.js 20 or newer
- npm

## Run locally

```sh
npm install
cp .env.example .env
npm run seed
npm start
```

Open <http://localhost:3000>. The SQLite database is created at `data/spott.db` on first run. `DATABASE_PATH` and `PORT` can be changed in `.env`. Set `SPOTT_JWT_SECRET` to a long random value before using the app beyond local development.

## Demo accounts

All seeded accounts use password `spott-demo-2026`.

| Role | Email |
| --- | --- |
| Driver | `driver@spott.test` |
| Host and driver | `host@spott.test` |
| Admin | `admin@spott.test` |

## Main flows

- **Drivers:** search by location, date, time, vehicle, distance, price, and covered parking; view a listing; get a quote; book; start/end parking; cancel eligible bookings; extend near the end; and review completed stays.
- **Hosts:** enable host access, list a parking spot with a map pin, capacity, price, amenities, and photos, then view its moderation status on the dashboard.
- **Admins:** sign in and review pending listings at `/admin.html`.

Bookings are checked against host availability and remaining capacity in a SQLite write transaction. Availability uses `Asia/Kolkata` local time and supports blackout dates. Pricing rounds partial hours up and adds a 10% service fee.

Payment is simulated for this MVP; no real payment is collected or transferred. Map tiles and geocoding use OpenStreetMap services.

## Commands

- `npm start` — start the server
- `npm run dev` — restart the server when backend files change
- `npm run seed` — add or update demo accounts and insert missing Varanasi sample data; existing user listings are retained

## Project layout

```text
public/                 App pages, shared styles/scripts, and served assets
server/index.js         Express app and static hosting
server/db.js            SQLite connection and schema initialization
server/db/schema.sql    Relational schema and indexes
server/db/seed.js       Repeatable demo data
server/routes/          Account, listing, booking, vehicle, geocoding, and admin APIs
server/services/        Availability, pricing, and session token helpers
docs/API.md             API route reference
docs/PRODUCT_CONTEXT.md Product requirements and scope
```

The root `index.html`, `login.html`, and `addLocation.html` are compatibility redirects to their canonical pages in `public/`. Root CSS files are compatibility imports; new frontend work belongs under `public/`.
