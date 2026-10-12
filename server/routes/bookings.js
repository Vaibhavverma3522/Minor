const express = require("express");
const db = require("../db");
const { authenticate } = require("../middleware/auth");
const { calculatePrice } = require("../services/pricing");
const {
  getRemainingCapacity,
  isWithinOpenHours,
} = require("../services/availability");

const router = express.Router();
router.use(authenticate);

function validWindow(startValue, endValue) {
  const startDate = new Date(startValue);
  const endDate = new Date(endValue);
  if (
    !Number.isFinite(startDate.getTime()) ||
    !Number.isFinite(endDate.getTime()) ||
    endDate <= startDate
  )
    return null;
  return { start: startDate.toISOString(), end: endDate.toISOString() };
}

function getBookableListing(id) {
  return db
    .prepare("SELECT * FROM listings WHERE id = ? AND status = 'approved'")
    .get(id);
}

function hasOpenHours(listing, start, end) {
  const availability_rules = db
    .prepare(
      "SELECT weekday, start_time, end_time FROM availability_rules WHERE listing_id = ?",
    )
    .all(listing.id);
  const blackout_dates = db
    .prepare("SELECT date FROM blackout_dates WHERE listing_id = ?")
    .all(listing.id)
    .map((row) => row.date);
  return isWithinOpenHours({ availability_rules, blackout_dates }, start, end);
}

function verifyDriverVehicle(vehicleId, userId) {
  if (!vehicleId) return null;
  const vehicle = db
    .prepare("SELECT id, type FROM vehicles WHERE id = ? AND owner_id = ?")
    .get(vehicleId, userId);
  return vehicle || false;
}

function quoteFor(userId, body) {
  const listingId = Number(body.listingId);
  const count = Number(body.vehiclesCount || 1);
  const window = validWindow(body.start, body.end);
  if (!Number.isInteger(listingId) || listingId < 1)
    return { error: "Choose a valid parking listing." };
  if (!window || Date.parse(window.start) <= Date.now())
    return { error: "Choose a future start time and a valid end time." };
  if (!Number.isInteger(count) || count < 1 || count > 20)
    return { error: "Vehicle count must be from 1 to 20." };
  const listing = getBookableListing(listingId);
  if (!listing) return { error: "This parking listing is not available." };
  if (listing.owner_id === userId)
    return { error: "You cannot book your own listing." };
  const vehicle = verifyDriverVehicle(
    body.vehicleId ? Number(body.vehicleId) : null,
    userId,
  );
  if (vehicle === false) return { error: "Choose one of your own vehicles." };
  if (!vehicle)
    return { error: "Add and select one of your vehicles before booking." };
  if (!JSON.parse(listing.vehicle_types).includes(vehicle.type))
    return {
      error: "This listing does not support the selected vehicle type.",
    };
  if (!hasOpenHours(listing, window.start, window.end))
    return { error: "The requested time is outside this host’s availability." };
  const remaining = getRemainingCapacity(listingId, window.start, window.end);
  if (count > remaining)
    return {
      error: `Only ${remaining} vehicle space(s) remain for that time.`,
    };
  try {
    return {
      listing,
      window,
      count,
      vehicleId: vehicle.id,
      remaining,
      price: calculatePrice(listing, window.start, window.end),
    };
  } catch (error) {
    return { error: error.message };
  }
}

router.post("/quote", (req, res) => {
  const quote = quoteFor(req.user.id, req.body);
  if (quote.error)
    return res.status(400).json({ ok: false, error: quote.error });
  res.json({
    ok: true,
    data: {
      listingId: quote.listing.id,
      start: quote.window.start,
      end: quote.window.end,
      vehiclesCount: quote.count,
      remainingCapacity: quote.remaining,
      price: quote.price,
    },
  });
});

router.post("/", (req, res) => {
  const initialQuote = quoteFor(req.user.id, req.body);
  if (initialQuote.error)
    return res.status(400).json({ ok: false, error: initialQuote.error });
  try {
    const create = db.transaction(() => {
      const quote = quoteFor(req.user.id, req.body);
      if (quote.error) throw new Error(quote.error);
      const { listing, window, count, vehicleId, price } = quote;
      const result = db
        .prepare(
          `INSERT INTO bookings
        (listing_id, driver_id, vehicle_id, vehicles_count, start_time, end_time, status, parking_fee, service_fee, total_amount)
        VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?)`,
        )
        .run(
          listing.id,
          req.user.id,
          vehicleId,
          count,
          window.start,
          window.end,
          price.parkingFee,
          price.serviceFee,
          price.totalAmount,
        );
      const bookingId = Number(result.lastInsertRowid);
      db.prepare(
        "INSERT INTO payments (booking_id, amount, platform_fee, host_payout, status) VALUES (?, ?, ?, ?, 'paid')",
      ).run(bookingId, price.totalAmount, price.serviceFee, price.hostPayout);
      db.prepare(
        "INSERT INTO parking_sessions (booking_id, status) VALUES (?, 'scheduled')",
      ).run(bookingId);
      return bookingId;
    });
    const bookingId = create.immediate();
    res.status(201).json({ ok: true, data: { bookingId } });
  } catch (error) {
    if (error.code === "SQLITE_BUSY")
      return res
        .status(409)
        .json({
          ok: false,
          error:
            "Another driver just booked this capacity. Please request a new quote.",
        });
    res
      .status(409)
      .json({
        ok: false,
        error: error.message || "This parking time is no longer available.",
      });
  }
});

router.get("/", (req, res) => {
  const scope = req.query.scope === "host" ? "host" : "driver";
  if (scope === "host" && !req.user.roles.includes("host"))
    return res
      .status(403)
      .json({ ok: false, error: "Host access is required." });
  const where = scope === "host" ? "l.owner_id = ?" : "b.driver_id = ?";
  const bookings = db
    .prepare(
      `SELECT b.*, l.title AS listing_title, l.address, l.city, l.lat, l.lng,
      l.entry_instructions, l.rules, u.name AS host_name, d.name AS driver_name,
      d.rating_avg AS driver_rating_avg, d.rating_count AS driver_rating_count
    FROM bookings b JOIN listings l ON l.id = b.listing_id JOIN users u ON u.id = l.owner_id
      JOIN users d ON d.id = b.driver_id
    WHERE ${where} ORDER BY b.start_time`,
    )
    .all(req.user.id);
  res.json({ ok: true, data: { bookings } });
});

router.get("/host-summary", (req, res) => {
  if (!req.user.roles.includes("host"))
    return res
      .status(403)
      .json({ ok: false, error: "Host access is required." });
  const now = new Date().toISOString();
  const activity = db
    .prepare(
      `SELECT
    SUM(CASE WHEN b.status = 'confirmed' AND b.start_time >= ? THEN 1 ELSE 0 END) AS upcoming_bookings,
    SUM(CASE WHEN b.status = 'active' THEN 1 ELSE 0 END) AS active_bookings
    FROM bookings b JOIN listings l ON l.id = b.listing_id WHERE l.owner_id = ?`,
    )
    .get(now, req.user.id);
  const financials = db
    .prepare(
      `SELECT COALESCE(SUM(p.host_payout), 0) AS recorded_proceeds
    FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN listings l ON l.id = b.listing_id
    WHERE l.owner_id = ? AND p.status = 'paid'`,
    )
    .get(req.user.id);
  const capacity = db
    .prepare(
      "SELECT COALESCE(SUM(capacity), 0) AS approved_spaces FROM listings WHERE owner_id = ? AND status = 'approved'",
    )
    .get(req.user.id);
  const hostRating = db
    .prepare("SELECT rating_avg, rating_count FROM users WHERE id = ?")
    .get(req.user.id);
  res.json({
    ok: true,
    data: {
      ...activity,
      ...financials,
      ...capacity,
      host_rating_avg: hostRating.rating_avg,
      host_rating_count: hostRating.rating_count,
    },
  });
});

router.get("/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1)
    return res.status(404).json({ ok: false, error: "Booking not found." });
  const booking = db
    .prepare(
      `SELECT b.*, l.title AS listing_title, l.address, l.city, l.lat, l.lng,
      l.entry_instructions, l.rules, l.owner_id, u.name AS host_name,
      u.rating_avg AS host_rating_avg, u.rating_count AS host_rating_count,
      d.name AS driver_name, d.rating_avg AS driver_rating_avg, d.rating_count AS driver_rating_count
    FROM bookings b JOIN listings l ON l.id = b.listing_id JOIN users u ON u.id = l.owner_id
      JOIN users d ON d.id = b.driver_id WHERE b.id = ?`,
    )
    .get(id);
  if (
    !booking ||
    (booking.driver_id !== req.user.id && booking.owner_id !== req.user.id)
  )
    return res.status(404).json({ ok: false, error: "Booking not found." });
  booking.session = db
    .prepare("SELECT * FROM parking_sessions WHERE booking_id = ?")
    .get(id);
  booking.reviews = db
    .prepare(
      "SELECT reviewer_id, target_listing_id, target_user_id, rating, comment FROM reviews WHERE booking_id = ?",
    )
    .all(id);
  res.json({ ok: true, data: { booking, viewer_id: req.user.id } });
});

router.post("/:id/cancel", (req, res) => {
  const id = Number(req.params.id);
  const booking = db
    .prepare("SELECT * FROM bookings WHERE id = ? AND driver_id = ?")
    .get(id, req.user.id);
  if (!booking || booking.status !== "confirmed")
    return res
      .status(404)
      .json({ ok: false, error: "Confirmed booking not found." });
  const refunded =
    Date.parse(booking.start_time) - Date.now() > 2 * 60 * 60 * 1000;
  const cancel = db.transaction(() => {
    const result = db
      .prepare(
        "UPDATE bookings SET status = 'cancelled' WHERE id = ? AND driver_id = ? AND status = 'confirmed'",
      )
      .run(id, req.user.id);
    if (result.changes !== 1)
      throw new Error(
        "Booking status changed. Reload your booking and try again.",
      );
    if (refunded)
      db.prepare(
        "UPDATE payments SET status = 'refunded' WHERE booking_id = ? AND status = 'paid'",
      ).run(id);
  });
  try {
    cancel.immediate();
  } catch (error) {
    return res.status(409).json({ ok: false, error: error.message });
  }
  res.json({ ok: true, data: { bookingId: id, refunded } });
});

router.post("/:id/start", (req, res) => {
  const id = Number(req.params.id);
  const booking = db
    .prepare("SELECT * FROM bookings WHERE id = ? AND driver_id = ?")
    .get(id, req.user.id);
  if (!booking || booking.status !== "confirmed")
    return res
      .status(404)
      .json({ ok: false, error: "Confirmed booking not found." });
  const now = Date.now();
  if (
    now < Date.parse(booking.start_time) - 15 * 60 * 1000 ||
    now >= Date.parse(booking.end_time)
  ) {
    return res
      .status(400)
      .json({
        ok: false,
        error: "Parking can start from 15 minutes before the booking time.",
      });
  }
  const activate = db.transaction(() => {
    const current = db
      .prepare(
        "SELECT start_time, end_time FROM bookings WHERE id = ? AND driver_id = ? AND status = 'confirmed'",
      )
      .get(id, req.user.id);
    if (
      !current ||
      Date.now() < Date.parse(current.start_time) - 15 * 60 * 1000 ||
      Date.now() >= Date.parse(current.end_time)
    )
      throw new Error(
        "Parking can start from 15 minutes before the booking time.",
      );
    const result = db
      .prepare(
        "UPDATE bookings SET status = 'active' WHERE id = ? AND driver_id = ? AND status = 'confirmed'",
      )
      .run(id, req.user.id);
    if (result.changes !== 1)
      throw new Error(
        "Booking status changed. Reload your booking and try again.",
      );
    db.prepare(
      "UPDATE parking_sessions SET status = 'active', check_in = ? WHERE booking_id = ? AND status = 'scheduled'",
    ).run(new Date().toISOString(), id);
  });
  try {
    activate.immediate();
  } catch (error) {
    return res.status(409).json({ ok: false, error: error.message });
  }
  res.json({ ok: true, data: { bookingId: id, status: "active" } });
});

router.post("/:id/end", (req, res) => {
  const id = Number(req.params.id);
  const booking = db
    .prepare(
      "SELECT * FROM bookings WHERE id = ? AND driver_id = ? AND status = 'active'",
    )
    .get(id, req.user.id);
  if (!booking)
    return res
      .status(404)
      .json({ ok: false, error: "Active booking not found." });
  const finish = db.transaction(() => {
    const result = db
      .prepare(
        "UPDATE bookings SET status = 'completed' WHERE id = ? AND driver_id = ? AND status = 'active'",
      )
      .run(id, req.user.id);
    if (result.changes !== 1)
      throw new Error(
        "Booking status changed. Reload your booking and try again.",
      );
    db.prepare(
      "UPDATE parking_sessions SET status = 'completed', check_out = ? WHERE booking_id = ?",
    ).run(new Date().toISOString(), id);
  });
  try {
    finish.immediate();
  } catch (error) {
    return res.status(409).json({ ok: false, error: error.message });
  }
  res.json({ ok: true, data: { bookingId: id, status: "completed" } });
});

router.post("/:id/extend", (req, res) => {
  const id = Number(req.params.id);
  const hours = Number(req.body.hours);
  if (![1, 2].includes(hours))
    return res
      .status(400)
      .json({ ok: false, error: "Choose an extension of one or two hours." });
  const booking = db
    .prepare(
      "SELECT * FROM bookings WHERE id = ? AND driver_id = ? AND status IN ('confirmed', 'active')",
    )
    .get(id, req.user.id);
  if (!booking)
    return res
      .status(404)
      .json({ ok: false, error: "Extendable booking not found." });
  const remainingMs = Date.parse(booking.end_time) - Date.now();
  if (remainingMs < 0 || remainingMs > 30 * 60 * 1000)
    return res
      .status(400)
      .json({
        ok: false,
        error: "Extensions open during the final 30 minutes of parking.",
      });
  const listing = getBookableListing(booking.listing_id);
  if (!listing)
    return res
      .status(400)
      .json({
        ok: false,
        error: "This listing is not available for extension.",
      });
  const newEnd = new Date(
    Date.parse(booking.end_time) + hours * 3_600_000,
  ).toISOString();
  if (!hasOpenHours(listing, booking.start_time, newEnd))
    return res
      .status(409)
      .json({
        ok: false,
        error: "The host is not available for that extension.",
      });
  if (
    getRemainingCapacity(listing.id, booking.end_time, newEnd, db, id) <
    booking.vehicles_count
  ) {
    return res
      .status(409)
      .json({
        ok: false,
        error: "Capacity is not available for that extension.",
      });
  }
  let updatedPrice;
  try {
    updatedPrice = calculatePrice(listing, booking.start_time, newEnd);
  } catch (error) {
    return res.status(400).json({ ok: false, error: error.message });
  }
  const parkingExtra = updatedPrice.parkingFee - booking.parking_fee;
  const feeExtra = updatedPrice.serviceFee - booking.service_fee;
  const extend = db.transaction(() => {
    // Recheck inside the write transaction so an extension cannot claim the same last capacity twice.
    const current = db
      .prepare(
        "SELECT end_time, status FROM bookings WHERE id = ? AND driver_id = ?",
      )
      .get(id, req.user.id);
    if (
      !current ||
      !["confirmed", "active"].includes(current.status) ||
      current.end_time !== booking.end_time
    )
      throw new Error("Booking changed. Reload it before extending.");
    const currentRemainingMs = Date.parse(current.end_time) - Date.now();
    if (currentRemainingMs < 0 || currentRemainingMs > 30 * 60 * 1000)
      throw new Error(
        "Extensions are available during the final 30 minutes of parking.",
      );
    if (
      getRemainingCapacity(listing.id, booking.end_time, newEnd, db, id) <
      booking.vehicles_count
    )
      throw new Error("Capacity is not available for that extension.");
    db.prepare(
      "UPDATE bookings SET end_time = ?, parking_fee = ?, service_fee = ?, total_amount = ? WHERE id = ?",
    ).run(
      newEnd,
      updatedPrice.parkingFee,
      updatedPrice.serviceFee,
      updatedPrice.totalAmount,
      id,
    );
    db.prepare(
      "INSERT INTO payments (booking_id, amount, platform_fee, host_payout, status) VALUES (?, ?, ?, ?, 'paid')",
    ).run(id, parkingExtra + feeExtra, feeExtra, parkingExtra);
  });
  try {
    extend.immediate();
  } catch (error) {
    return res
      .status(409)
      .json({
        ok: false,
        error: error.message || "Capacity changed. Request another extension.",
      });
  }
  res.json({
    ok: true,
    data: {
      bookingId: id,
      end: newEnd,
      addedHours: hours,
      addedAmount: parkingExtra + feeExtra,
      totalAmount: updatedPrice.totalAmount,
    },
  });
});

function createReview(req, res, target) {
  const id = Number(req.params.id);
  const rating = Number(req.body.rating);
  const comment = String(req.body.comment || "")
    .trim()
    .slice(0, 1000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return res
      .status(400)
      .json({ ok: false, error: "Choose a rating from 1 to 5." });
  if (!Number.isInteger(id) || id < 1)
    return res
      .status(404)
      .json({ ok: false, error: "Completed booking not found." });
  const booking = db
    .prepare(
      `SELECT b.*, l.owner_id FROM bookings b JOIN listings l ON l.id = b.listing_id
    WHERE b.id = ? AND b.status = 'completed'`,
    )
    .get(id);
  if (!booking)
    return res
      .status(404)
      .json({ ok: false, error: "Completed booking not found." });
  let targetListingId = null;
  let targetUserId = null;
  if (target === "listing" && booking.driver_id === req.user.id)
    targetListingId = booking.listing_id;
  else if (target === "host" && booking.driver_id === req.user.id)
    targetUserId = booking.owner_id;
  else if (target === "driver" && booking.owner_id === req.user.id)
    targetUserId = booking.driver_id;
  else
    return res
      .status(403)
      .json({
        ok: false,
        error:
          "Only a participant in this completed booking can leave that review.",
      });
  const saveReview = db.transaction(() => {
    db.prepare(
      "INSERT INTO reviews (booking_id, reviewer_id, target_listing_id, target_user_id, rating, comment) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, req.user.id, targetListingId, targetUserId, rating, comment);
    if (targetListingId !== null) {
      const summary = db
        .prepare(
          "SELECT COUNT(*) AS count, AVG(rating) AS average FROM reviews WHERE target_listing_id = ?",
        )
        .get(targetListingId);
      db.prepare(
        "UPDATE listings SET rating_count = ?, rating_avg = ? WHERE id = ?",
      ).run(summary.count, summary.average, targetListingId);
    } else {
      const summary = db
        .prepare(
          "SELECT COUNT(*) AS count, AVG(rating) AS average FROM reviews WHERE target_user_id = ?",
        )
        .get(targetUserId);
      db.prepare(
        "UPDATE users SET rating_count = ?, rating_avg = ? WHERE id = ?",
      ).run(summary.count, summary.average, targetUserId);
    }
  });
  try {
    saveReview.immediate();
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
      return res
        .status(409)
        .json({ ok: false, error: "You already reviewed this booking." });
    return res
      .status(500)
      .json({ ok: false, error: "Could not save your review." });
  }
  res
    .status(201)
    .json({
      ok: true,
      data: {
        bookingId: id,
        rating,
        target: targetListingId !== null ? "listing" : target,
      },
    });
}

router.post("/:id/reviews", (req, res) => createReview(req, res, "listing"));
router.post("/:id/host-review", (req, res) => createReview(req, res, "host"));
router.post("/:id/driver-review", (req, res) =>
  createReview(req, res, "driver"),
);

module.exports = router;
