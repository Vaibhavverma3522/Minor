const db = require("../db");

function getRemainingCapacity(
  listingId,
  start,
  end,
  database = db,
  excludeBookingId = null,
) {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    endMs <= startMs
  ) {
    throw new Error("A valid time window is required.");
  }
  const listing = database
    .prepare("SELECT capacity FROM listings WHERE id = ?")
    .get(listingId);
  if (!listing) return 0;

  // Half-open windows overlap only when each starts before the other's end.
  const query =
    excludeBookingId === null
      ? `SELECT COALESCE(SUM(vehicles_count), 0) AS count FROM bookings
       WHERE listing_id = ? AND status IN ('confirmed', 'active') AND start_time < ? AND end_time > ?`
      : `SELECT COALESCE(SUM(vehicles_count), 0) AS count FROM bookings
       WHERE listing_id = ? AND id != ? AND status IN ('confirmed', 'active') AND start_time < ? AND end_time > ?`;
  const args =
    excludeBookingId === null
      ? [
          listingId,
          new Date(endMs).toISOString(),
          new Date(startMs).toISOString(),
        ]
      : [
          listingId,
          excludeBookingId,
          new Date(endMs).toISOString(),
          new Date(startMs).toISOString(),
        ];
  const occupied = database.prepare(query).get(...args).count;
  return Math.max(0, listing.capacity - occupied);
}

function istParts(date) {
  const values = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(values.map(({ type, value }) => [type, value]));
}

function localDateKey(parts) {
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function weekdayForLocalDate(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}
function minuteOfDay(parts) {
  return (
    Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60
  );
}

function isWithinOpenHours(listing, start, end) {
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (
    !Number.isFinite(startDate.getTime()) ||
    !Number.isFinite(endDate.getTime()) ||
    endDate <= startDate
  )
    return false;
  const rules = listing.availability_rules || listing.availabilityRules || [];
  if (!rules.length) return false;
  const blackouts = new Set(
    listing.blackout_dates || listing.blackoutDates || [],
  );

  let cursor = startDate;
  while (cursor < endDate) {
    const parts = istParts(cursor);
    const dateKey = localDateKey(parts);
    if (blackouts.has(dateKey)) return false;

    const [year, month, day] = dateKey.split("-").map(Number);
    const nextMidnight = new Date(
      Date.UTC(year, month - 1, day + 1) - (5 * 60 + 30) * 60_000,
    );
    const segmentEnd = new Date(
      Math.min(endDate.getTime(), nextMidnight.getTime()),
    );
    const from = minuteOfDay(parts);
    const endParts = istParts(segmentEnd);
    const to =
      localDateKey(endParts) === dateKey ? minuteOfDay(endParts) : 1440;
    const weekday = weekdayForLocalDate(dateKey);
    const intervals = rules
      .filter((rule) => Number(rule.weekday) === weekday)
      .map((rule) => [
        Number(rule.start_time.slice(0, 2)) * 60 +
          Number(rule.start_time.slice(3, 5)),
        Number(rule.end_time.slice(0, 2)) * 60 +
          Number(rule.end_time.slice(3, 5)),
      ])
      .sort((a, b) => a[0] - b[0]);

    let coveredUntil = from;
    for (const [open, close] of intervals) {
      if (open > coveredUntil) break;
      if (close > coveredUntil) coveredUntil = close;
      if (coveredUntil >= to) break;
    }
    if (coveredUntil < to) return false;
    cursor = segmentEnd;
  }
  return true;
}

module.exports = { getRemainingCapacity, isWithinOpenHours };
