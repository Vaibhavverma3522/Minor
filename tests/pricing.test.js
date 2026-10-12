const test = require("node:test");
const assert = require("node:assert/strict");
const { calculatePrice } = require("../server/services/pricing");

test("hourly pricing rounds partial hours up and adds the service fee", () => {
  const listing = { hourly_price: 40, min_hours: 1, max_hours: 168 };
  const quote = calculatePrice(
    listing,
    "2026-10-13T00:00:00Z",
    "2026-10-13T01:01:00Z",
  );
  assert.equal(quote.billableHours, 2);
  assert.equal(quote.parkingFee, 80);
  assert.equal(quote.serviceFee, 8);
  assert.equal(quote.totalAmount, 88);
});

test("daily rates apply to full 24-hour blocks and hourly rates to the remainder", () => {
  const listing = {
    hourly_price: 40,
    daily_price: 500,
    min_hours: 1,
    max_hours: 168,
  };
  const quote = calculatePrice(
    listing,
    "2026-10-13T00:00:00Z",
    "2026-10-14T01:00:00Z",
  );
  assert.equal(quote.dailyBlocks, 1);
  assert.equal(quote.hourlyRemainder, 1);
  assert.equal(quote.parkingFee, 540);
  assert.equal(quote.serviceFee, 54);
  assert.equal(quote.hostPayout, 540);
});

test("pricing rejects windows outside a listing duration limit", () => {
  assert.throws(
    () =>
      calculatePrice(
        { hourly_price: 40, min_hours: 2, max_hours: 4 },
        "2026-10-13T00:00:00Z",
        "2026-10-13T01:00:00Z",
      ),
    /Minimum booking duration/,
  );
});
