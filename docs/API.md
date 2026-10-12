# API reference

All endpoints are under `/api`. Responses use `{ "ok": true, "data": ... }` on success and `{ "ok": false, "error": "..." }` on failure. Session-authenticated endpoints use an HTTP-only cookie set by login or registration.

## Health and accounts

- `GET /health` — checks database readiness.
- `POST /auth/register` — accepts `name`, `email`, `phone`, `password`, and optional boolean `host`.
- `POST /auth/login` — accepts `email`, `password`, and optional boolean `remember`.
- `GET /auth/me` — current user's profile and roles.
- `POST /auth/logout` — clears the session cookie.
- `POST /auth/become-host` — adds the host role to the current account.

## Listings

- `GET /listings/search` — public search. Requires `lat`, `lng`, `start`, and `end`; optional filters include `radius`, `vehicle`, `minPrice`, `maxPrice`, `minRating`, `covered`, and `sort` (`nearest`, `cheapest`, `best-rated`). Times should be ISO 8601 instants. Results include availability, distance, and a price quote.
- `GET /listings/:id` — public details for an approved listing, including photos, availability, and reviews.
- `GET /listings/mine` — host's own listings and photos (host session required).
- `POST /listings` — creates a pending host listing. JSON fields: `title`, `propertyType`, `address`, `city`, `pincode`, `capacity`, `hourlyPrice`, `lat`, and `lng`; optional `dailyPrice`, `minHours`, `maxHours`, `vehicleTypes`, `surface`, `rules`, `entryInstructions`, `availability` (array of `{ weekday, startTime, endTime }`, Sunday is `0`), `blackoutDates` (array of `YYYY-MM-DD` dates), and `amenities` (`covered`, `cctv`, `accessible`).
- `POST /listings/:id/photos` — uploads up to six JPEG, PNG, or WebP images, at most 3 MB each (host owner required).
- `DELETE /listings/:id/photos/:photoId` — deletes an uploaded photo (host owner required).

New listings receive daily 05:00–23:00 `Asia/Kolkata` availability by default. Driver search returns only approved listings.

## Vehicles

- `GET /vehicles/mine` — current user's saved vehicles.
- `POST /vehicles` — accepts `type` (`car`, `motorcycle`, `van`, `truck`), `label`, and optional `registrationNumber`.

## Bookings

All booking routes require a signed-in account. `start` and `end` are ISO 8601 timestamps.

- `POST /bookings/quote` — accepts `listingId`, `start`, `end`, and optional `vehicleId` and `vehiclesCount`.
- `POST /bookings` — rechecks availability and capacity transactionally and creates the booking.
- `GET /bookings?scope=driver|host` — lists the current user's bookings as driver, or bookings at their listings as host.
- `GET /bookings/host-summary` — host booking counts, approved space capacity, average rating, and recorded proceeds from simulated payment rows.
- `GET /bookings/:id` — booking details for its driver or host.
- `POST /bookings/:id/cancel` — cancels a confirmed booking; eligible cancellations are refunded in the simulated payment ledger.
- `POST /bookings/:id/start` — starts a confirmed session from 15 minutes before its scheduled start.
- `POST /bookings/:id/end` — completes an active parking session.
- `POST /bookings/:id/extend` — accepts `hours` of `1` or `2`; extensions are available during the final 30 minutes when time and capacity allow.
- `POST /bookings/:id/reviews` — accepts `rating` from 1 to 5 and optional `comment` for a completed booking.
- `POST /bookings/:id/host-review` — driver reviews the host for a completed booking.
- `POST /bookings/:id/driver-review` — host reviews the driver for a completed booking.

Payments are simulated: the API records payment state but does not contact a payment processor or move real money.

## Admin and geocoding

- `GET /admin/listings/pending` — lists submissions awaiting moderation (admin role required).
- `POST /admin/listings/:id/moderate` — accepts `status` (`approved` or `rejected`) and a rejection `reason` when rejecting (admin role required).
- `GET /geocode?q=...` — looks up a location through the server-side OpenStreetMap Nominatim proxy. Requests are cached and throttled.

Unmatched API paths return `404` with the standard error shape.
