const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");

const projectRoot = path.resolve(__dirname, "..");
let tempDirectory;
let databasePath;
let baseUrl;
let secondBaseUrl;
const serverProcesses = [];
let serverOutput = "";

async function getFreePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) =>
    listener.listen(0, "127.0.0.1", resolve).once("error", reject),
  );
  const { port } = listener.address();
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function api(route, options = {}) {
  const headers = {};
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.cookie) headers.Cookie = options.cookie;
  const response = await fetch(`${options.baseUrl || baseUrl}${route}`, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const payload = await response.json();
  return {
    response,
    payload,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

async function login(email, password = "spott-demo-2026") {
  const result = await api("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(result.response.status, 200, result.payload.error);
  return result.cookie;
}

test.before(async () => {
  tempDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "spott-marketplace-test-"),
  );
  databasePath = path.join(tempDirectory, "spott.sqlite");
  const env = {
    ...process.env,
    DATABASE_PATH: databasePath,
    UPLOAD_DIRECTORY: path.join(tempDirectory, "uploads"),
    PORT: String(await getFreePort()),
    NODE_ENV: "test",
    SPOTT_JWT_SECRET: "test-only-secret-with-enough-entropy",
  };
  const seed = spawnSync(process.execPath, ["server/db/seed.js"], {
    cwd: projectRoot,
    env,
    encoding: "utf8",
  });
  assert.equal(seed.status, 0, seed.stderr || seed.stdout);
  baseUrl = `http://127.0.0.1:${env.PORT}`;
  const launch = async (serverEnv) => {
    const child = spawn(process.execPath, ["server/index.js"], {
      cwd: projectRoot,
      env: serverEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    serverProcesses.push(child);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      serverOutput += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      serverOutput += chunk;
    });
    const url = `http://127.0.0.1:${serverEnv.PORT}`;
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null)
        throw new Error(`Test server exited early. ${serverOutput}`);
      try {
        if ((await fetch(`${url}/api/health`)).ok) return url;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Test server did not become ready. ${serverOutput}`);
  };
  baseUrl = await launch(env);
  secondBaseUrl = await launch({ ...env, PORT: String(await getFreePort()) });
});

test.after(async () => {
  for (const process of serverProcesses) {
    if (process.exitCode === null) {
      process.kill("SIGTERM");
      await once(process, "exit");
    }
  }
  if (tempDirectory) fs.rmSync(tempDirectory, { recursive: true, force: true });
});

test("host listing to driver booking, completion, review, and payout summary", async () => {
  const health = await api("/api/health");
  assert.equal(health.payload.data.status, "ready");
  const host = await login("host@spott.test");

  const invalid = await api("/api/listings", {
    method: "POST",
    cookie: host,
    body: {
      title: "Bad hours",
      propertyType: "driveway",
      address: "A 1",
      city: "Varanasi",
      pincode: "221001",
      capacity: 1,
      hourlyPrice: 40,
      lat: 25.3176,
      lng: 83.0054,
      availability: [null],
    },
  });
  assert.equal(invalid.response.status, 400);

  const blackoutDate = new Date(Date.now() + 72 * 60 * 60_000 + 330 * 60_000)
    .toISOString()
    .slice(0, 10);
  const availability = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    startTime: "00:00",
    endTime: "23:59",
  }));
  const created = await api("/api/listings", {
    method: "POST",
    cookie: host,
    body: {
      title: "Test Motorcycle Space",
      propertyType: "driveway",
      address: "A 1, Test Road",
      city: "Varanasi",
      pincode: "221001",
      capacity: 1,
      hourlyPrice: 40,
      dailyPrice: 500,
      minHours: 1,
      maxHours: 168,
      lat: 25.3176,
      lng: 83.0054,
      surface: "concrete",
      vehicleTypes: ["motorcycle"],
      amenities: ["covered"],
      rules: "Keep the gate clear.",
      entryInstructions: "Call on arrival.",
      availability,
      blackoutDates: [blackoutDate],
    },
  });
  assert.equal(created.response.status, 201, created.payload.error);
  const listingId = created.payload.data.listing.id;
  assert.deepEqual(created.payload.data.listing.vehicle_types, ["motorcycle"]);
  assert.equal(created.payload.data.listing.daily_price, 500);

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XuoAAAAASUVORK5CYII=",
    "base64",
  );
  const imageForm = new FormData();
  imageForm.append(
    "photos",
    new Blob([png], { type: "image/png" }),
    "spot.png",
  );
  let response = await fetch(`${baseUrl}/api/listings/${listingId}/photos`, {
    method: "POST",
    headers: { Cookie: host },
    body: imageForm,
  });
  let payload = await response.json();
  assert.equal(response.status, 201, payload.error);
  const photoPath = payload.data.photos[0];
  assert.match(photoPath, /^\/uploads\//);

  let result = await api("/api/listings/mine", { cookie: host });
  const ownListing = result.payload.data.listings.find(
    (listing) => listing.id === listingId,
  );
  assert.ok(ownListing && ownListing.status === "pending");
  const photoId = ownListing.photos[0].id;
  const admin = await login("admin@spott.test");
  result = await api(`/api/admin/listings/${listingId}/moderate`, {
    method: "POST",
    cookie: admin,
    body: { status: "approved" },
  });
  assert.equal(result.response.status, 200, result.payload.error);
  result = await api(`/api/listings/${listingId}`);
  assert.equal(result.payload.data.listing.availability_rules.length, 7);
  assert.equal(
    result.payload.data.listing.entry_instructions,
    "Call on arrival.",
  );
  response = await fetch(`${baseUrl}${photoPath}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /image\/png/);

  const start = new Date(Date.now() + 5 * 60_000).toISOString();
  const end = new Date(Date.now() + 65 * 60_000).toISOString();
  const search = new URL("/api/listings/search", baseUrl);
  Object.entries({
    lat: 25.3176,
    lng: 83.0054,
    start,
    end,
    vehicle: "motorcycle",
    radius: 5000,
  }).forEach(([key, value]) => search.searchParams.set(key, value));
  result = await api(search.pathname + search.search);
  assert.ok(
    result.payload.data.listings.some((listing) => listing.id === listingId),
  );

  const driver = await login("driver@spott.test");
  const vehicles = await api("/api/vehicles/mine", { cookie: driver });
  const car = vehicles.payload.data.vehicles.find(
    (vehicle) => vehicle.type === "car",
  );
  assert.ok(car);
  const unsupported = await api("/api/bookings/quote", {
    method: "POST",
    cookie: driver,
    body: { listingId, start, end, vehicleId: car.id, vehiclesCount: 1 },
  });
  assert.equal(unsupported.response.status, 400);
  assert.match(unsupported.payload.error, /does not support/);

  let vehicle = await api("/api/vehicles", {
    method: "POST",
    cookie: driver,
    body: { type: "motorcycle", label: "Test bike" },
  });
  assert.equal(vehicle.response.status, 201, vehicle.payload.error);
  const bookingBody = {
    listingId,
    start,
    end,
    vehicleId: vehicle.payload.data.vehicle.id,
    vehiclesCount: 1,
  };
  const booked = await api("/api/bookings", {
    method: "POST",
    cookie: driver,
    body: bookingBody,
  });
  assert.equal(booked.response.status, 201, booked.payload.error);
  const bookingId = booked.payload.data.bookingId;

  const second = await api("/api/auth/register", {
    method: "POST",
    body: {
      name: "Second Driver",
      email: "second.test@spott.test",
      phone: "+919876543219",
      password: "test-password-123",
      host: false,
    },
  });
  assert.equal(second.response.status, 201, second.payload.error);
  vehicle = await api("/api/vehicles", {
    method: "POST",
    cookie: second.cookie,
    body: { type: "motorcycle", label: "Second bike" },
  });
  assert.equal(vehicle.response.status, 201, vehicle.payload.error);
  const secondVehicleId = vehicle.payload.data.vehicle.id;
  const full = await api("/api/bookings/quote", {
    method: "POST",
    cookie: second.cookie,
    body: { ...bookingBody, vehicleId: secondVehicleId },
  });
  assert.equal(full.response.status, 400);
  assert.match(full.payload.error, /Only 0/);

  const raceStart = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
  const raceEnd = new Date(Date.parse(raceStart) + 60 * 60_000).toISOString();
  const raceBody = {
    listingId,
    start: raceStart,
    end: raceEnd,
    vehiclesCount: 1,
  };
  const contenders = await Promise.all([
    api("/api/bookings", {
      method: "POST",
      cookie: driver,
      body: { ...raceBody, vehicleId: bookingBody.vehicleId },
    }),
    api("/api/bookings", {
      method: "POST",
      cookie: second.cookie,
      body: { ...raceBody, vehicleId: secondVehicleId },
      baseUrl: secondBaseUrl,
    }),
  ]);
  assert.equal(
    contenders.filter((contender) => contender.response.status === 201).length,
    1,
    "two server processes cannot book the same final capacity",
  );
  assert.equal(
    contenders.filter((contender) => contender.response.status !== 201).length,
    1,
  );

  result = await api(`/api/bookings/${bookingId}/start`, {
    method: "POST",
    cookie: host,
  });
  assert.equal(
    result.response.status,
    404,
    "the host cannot start the driver parking session",
  );

  result = await api(`/api/bookings/${bookingId}/start`, {
    method: "POST",
    cookie: driver,
  });
  assert.equal(result.response.status, 200, result.payload.error);
  const Database = require("better-sqlite3");
  const fixtureDb = new Database(databasePath);
  const nearEnd = new Date(Date.now() + 20 * 60_000).toISOString();
  fixtureDb
    .prepare("UPDATE bookings SET end_time = ? WHERE id = ?")
    .run(nearEnd, bookingId);
  fixtureDb.close();
  const extensions = await Promise.all([
    api(`/api/bookings/${bookingId}/extend`, {
      method: "POST",
      cookie: driver,
      body: { hours: 1 },
    }),
    api(`/api/bookings/${bookingId}/extend`, {
      method: "POST",
      cookie: driver,
      body: { hours: 1 },
    }),
  ]);
  assert.equal(
    extensions.filter((extension) => extension.response.status === 200).length,
    1,
    "only one competing extension succeeds",
  );
  assert.equal(
    extensions.filter((extension) => extension.response.status !== 200).length,
    1,
  );
  result = await api(`/api/bookings/${bookingId}/end`, {
    method: "POST",
    cookie: driver,
  });
  assert.equal(result.response.status, 200, result.payload.error);
  result = await api(`/api/bookings/${bookingId}/reviews`, {
    method: "POST",
    cookie: driver,
    body: { rating: 5, comment: "A good test." },
  });
  assert.equal(result.response.status, 201, result.payload.error);
  result = await api(`/api/bookings/${bookingId}/host-review`, {
    method: "POST",
    cookie: driver,
    body: { rating: 4, comment: "Host was helpful." },
  });
  assert.equal(result.response.status, 201, result.payload.error);
  result = await api(`/api/bookings/${bookingId}/host-review`, {
    method: "POST",
    cookie: driver,
    body: { rating: 4 },
  });
  assert.equal(
    result.response.status,
    409,
    "duplicate host reviews are rejected",
  );
  result = await api(`/api/bookings/${bookingId}`, { cookie: host });
  assert.equal(result.response.status, 200, result.payload.error);
  assert.equal(result.payload.data.booking.reviews.length, 2);
  result = await api(`/api/bookings/${bookingId}/driver-review`, {
    method: "POST",
    cookie: host,
    body: { rating: 5, comment: "Careful driver." },
  });
  assert.equal(result.response.status, 201, result.payload.error);
  result = await api(`/api/listings/${listingId}`);
  assert.equal(result.payload.data.listing.host_rating_avg, 4);
  assert.equal(result.payload.data.listing.host_reviews.length, 1);
  assert.equal(result.payload.data.listing.reviews.length, 1);
  result = await api(`/api/bookings/${bookingId}`, { cookie: host });
  assert.equal(result.payload.data.booking.reviews.length, 3);
  result = await api("/api/bookings/host-summary", { cookie: host });
  assert.ok(result.payload.data.recorded_proceeds >= 40);
  assert.equal(result.payload.data.host_rating_avg, 4);
  assert.equal(result.payload.data.host_rating_count, 1);

  const localTomorrow = new Date(
    Date.now() + 330 * 60_000 + 2 * 24 * 60 * 60_000,
  )
    .toISOString()
    .slice(0, 10);
  const cancelStart = new Date(`${localTomorrow}T10:00:00+05:30`).toISOString();
  const cancelEnd = new Date(
    Date.parse(cancelStart) + 60 * 60_000,
  ).toISOString();
  search.searchParams.set("start", cancelStart);
  search.searchParams.set("end", cancelEnd);
  search.searchParams.set("vehicle", "car");
  result = await api(search.pathname + search.search);
  assert.ok(
    result.payload.data.listings.length,
    "seeded car listings are available for the cancellation scenario",
  );
  const cancelListing = result.payload.data.listings[0];
  const cancelQuote = await api("/api/bookings", {
    method: "POST",
    cookie: driver,
    body: {
      listingId: cancelListing.id,
      start: cancelStart,
      end: cancelEnd,
      vehicleId: car.id,
      vehiclesCount: 1,
    },
  });
  assert.equal(cancelQuote.response.status, 201, cancelQuote.payload.error);
  result = await api(
    `/api/bookings/${cancelQuote.payload.data.bookingId}/cancel`,
    { method: "POST", cookie: driver },
  );
  assert.equal(result.response.status, 200, result.payload.error);
  assert.equal(result.payload.data.refunded, true);

  const blockedStart = new Date(`${blackoutDate}T10:00:00+05:30`).toISOString();
  const blockedEnd = new Date(
    Date.parse(blockedStart) + 60 * 60_000,
  ).toISOString();
  search.searchParams.set("start", blockedStart);
  search.searchParams.set("end", blockedEnd);
  result = await api(search.pathname + search.search);
  assert.ok(
    !result.payload.data.listings.some((listing) => listing.id === listingId),
    "blackout dates exclude the listing from search",
  );

  result = await api(`/api/listings/${listingId}/photos/${photoId}`, {
    method: "DELETE",
    cookie: host,
  });
  assert.equal(result.response.status, 200, result.payload.error);
  result = await api("/api/auth/logout", { method: "POST", cookie: driver });
  assert.equal(result.response.status, 200);
  assert.match(result.response.headers.get("set-cookie"), /Max-Age=0/);
  result = await api("/api/auth/me", { cookie: result.cookie });
  assert.equal(
    result.response.status,
    401,
    "logout clears the authenticated session",
  );
});
