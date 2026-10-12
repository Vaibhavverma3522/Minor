const express = require("express");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const db = require("../db");
const { authenticate, requireHost } = require("../middleware/auth");
const { uploadPhotos, imageExtension } = require("../middleware/photo-upload");
const { calculatePrice } = require("../services/pricing");
const {
  getRemainingCapacity,
  isWithinOpenHours,
} = require("../services/availability");

const router = express.Router();
const projectRoot = path.resolve(__dirname, "..", "..");
const uploadDirectory = process.env.UPLOAD_DIRECTORY
  ? path.resolve(projectRoot, process.env.UPLOAD_DIRECTORY)
  : path.join(projectRoot, "uploads");
const allowedTypes = new Set([
  "driveway",
  "garage",
  "commercial",
  "open-plot",
  "private-lot",
]);
const allowedAmenities = new Set(["covered", "cctv", "accessible"]);
const allowedVehicleTypes = new Set(["car", "motorcycle", "van", "truck"]);

function distanceMeters(latA, lngA, latB, lngB) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = radians(latB - latA);
  const dLng = radians(lngB - lngA);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(latA)) * Math.cos(radians(latB)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

router.get("/search", (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const start = String(req.query.start || "");
  const end = String(req.query.end || "");
  const radius = Math.min(
    50_000,
    Math.max(100, Number(req.query.radius) || 5000),
  );
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    return res
      .status(400)
      .json({
        ok: false,
        error: "A valid destination latitude and longitude are required.",
      });
  }
  if (
    !Number.isFinite(Date.parse(start)) ||
    !Number.isFinite(Date.parse(end)) ||
    Date.parse(end) <= Date.parse(start)
  ) {
    return res
      .status(400)
      .json({ ok: false, error: "Choose a valid parking start and end time." });
  }
  const requestedVehicle = String(req.query.vehicle || "car");
  const minPrice =
    req.query.minPrice === undefined ? 0 : Number(req.query.minPrice);
  const maxPrice =
    req.query.maxPrice === undefined ? Infinity : Number(req.query.maxPrice);
  const minRating = Number(req.query.minRating) || 0;
  if (
    !Number.isFinite(minPrice) ||
    minPrice < 0 ||
    (!Number.isFinite(maxPrice) && maxPrice !== Infinity) ||
    maxPrice < minPrice
  ) {
    return res
      .status(400)
      .json({ ok: false, error: "Price filter is invalid." });
  }

  const candidates = db
    .prepare("SELECT * FROM listings WHERE status = 'approved'")
    .all();
  const rulesQuery = db.prepare(
    "SELECT weekday, start_time, end_time FROM availability_rules WHERE listing_id = ? ORDER BY weekday, start_time",
  );
  const blackoutsQuery = db.prepare(
    "SELECT date FROM blackout_dates WHERE listing_id = ?",
  );
  const results = [];
  for (const listing of candidates) {
    const distance = distanceMeters(lat, lng, listing.lat, listing.lng);
    if (distance > radius || listing.rating_avg < minRating) continue;
    if (req.query.covered === "true" && listing.covered !== 1) continue;
    if (req.query.covered === "false" && listing.covered !== 0) continue;
    if (
      requestedVehicle &&
      !JSON.parse(listing.vehicle_types).includes(requestedVehicle)
    )
      continue;
    const rules = rulesQuery.all(listing.id);
    const blackouts = blackoutsQuery.all(listing.id).map((row) => row.date);
    if (
      !isWithinOpenHours(
        { availability_rules: rules, blackout_dates: blackouts },
        start,
        end,
      )
    )
      continue;
    const remainingCapacity = getRemainingCapacity(listing.id, start, end);
    if (remainingCapacity <= 0) continue;
    let price;
    try {
      price = calculatePrice(listing, start, end);
    } catch {
      continue;
    }
    if (price.totalAmount < minPrice || price.totalAmount > maxPrice) continue;
    results.push({
      ...listing,
      amenities: JSON.parse(listing.amenities),
      vehicle_types: JSON.parse(listing.vehicle_types),
      distanceMeters: Math.round(distance),
      remainingCapacity,
      price,
    });
  }

  const sort = String(req.query.sort || "nearest");
  if (sort === "cheapest")
    results.sort((a, b) => a.price.totalAmount - b.price.totalAmount);
  else if (sort === "best-rated")
    results.sort(
      (a, b) =>
        b.rating_avg - a.rating_avg || a.distanceMeters - b.distanceMeters,
    );
  else results.sort((a, b) => a.distanceMeters - b.distanceMeters);
  res.json({ ok: true, data: { listings: results } });
});

router.get("/mine", authenticate, requireHost, (req, res) => {
  const listings = db
    .prepare(
      "SELECT * FROM listings WHERE owner_id = ? ORDER BY created_at DESC, id DESC",
    )
    .all(req.user.id)
    .map((listing) => ({
      ...listing,
      amenities: JSON.parse(listing.amenities),
      vehicle_types: JSON.parse(listing.vehicle_types),
      photos: db
        .prepare(
          "SELECT id, path FROM listing_photos WHERE listing_id = ? ORDER BY id",
        )
        .all(listing.id),
    }));
  res.json({ ok: true, data: { listings } });
});

router.post("/", authenticate, requireHost, (req, res) => {
  const title = String(req.body.title || "").trim();
  const propertyType = String(req.body.propertyType || "");
  const address = String(req.body.address || "").trim();
  const city = String(req.body.city || "").trim();
  const pincode = String(req.body.pincode || "").trim();
  const capacity = Number(req.body.capacity);
  const hourlyPrice = Number(req.body.hourlyPrice);
  const dailyPrice =
    req.body.dailyPrice === "" ||
    req.body.dailyPrice === undefined ||
    req.body.dailyPrice === null
      ? null
      : Number(req.body.dailyPrice);
  const minHours = Number(req.body.minHours ?? 1);
  const maxHours = Number(req.body.maxHours ?? 168);
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  if (title.length < 3 || title.length > 100)
    return res
      .status(400)
      .json({
        ok: false,
        error: "Spot title must be between 3 and 100 characters.",
      });
  if (!allowedTypes.has(propertyType))
    return res
      .status(400)
      .json({ ok: false, error: "Choose a valid property type." });
  if (!address || address.length > 200 || !city || city.length > 100)
    return res
      .status(400)
      .json({ ok: false, error: "Enter a valid street address and city." });
  if (!/^\d{5,6}$/.test(pincode))
    return res
      .status(400)
      .json({ ok: false, error: "Enter a valid PIN code." });
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500)
    return res
      .status(400)
      .json({ ok: false, error: "Capacity must be from 1 to 500 vehicles." });
  if (!Number.isInteger(hourlyPrice) || hourlyPrice < 1 || hourlyPrice > 50000)
    return res
      .status(400)
      .json({ ok: false, error: "Hourly price must be from ₹1 to ₹50,000." });
  if (
    dailyPrice !== null &&
    (!Number.isInteger(dailyPrice) || dailyPrice < 1 || dailyPrice > 500000)
  )
    return res
      .status(400)
      .json({ ok: false, error: "Daily price must be from ₹1 to ₹5,00,000." });
  if (
    !Number.isInteger(minHours) ||
    !Number.isInteger(maxHours) ||
    minHours < 1 ||
    maxHours > 168 ||
    minHours > maxHours
  )
    return res
      .status(400)
      .json({
        ok: false,
        error:
          "Booking duration must be between 1 and 168 hours, with the minimum no greater than the maximum.",
      });
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    return res
      .status(400)
      .json({
        ok: false,
        error: "Enter valid map coordinates for the parking location.",
      });
  }
  const vehicleTypes = Array.isArray(req.body.vehicleTypes)
    ? [...new Set(req.body.vehicleTypes)]
    : ["car"];
  if (
    !vehicleTypes.length ||
    vehicleTypes.some((type) => !allowedVehicleTypes.has(type))
  )
    return res
      .status(400)
      .json({
        ok: false,
        error: "Choose at least one supported vehicle type.",
      });
  const surface = String(req.body.surface || "paved");
  if (!["paved", "concrete", "gravel", "grass", "other"].includes(surface))
    return res
      .status(400)
      .json({ ok: false, error: "Choose a valid parking surface." });
  const rules = String(req.body.rules || "").trim();
  const entryInstructions = String(req.body.entryInstructions || "").trim();
  if (rules.length > 1000 || entryInstructions.length > 1000)
    return res
      .status(400)
      .json({
        ok: false,
        error:
          "Rules and arrival instructions must be 1,000 characters or fewer.",
      });
  const availability =
    req.body.availability === undefined
      ? Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          startTime: "05:00",
          endTime: "23:00",
        }))
      : req.body.availability;
  if (
    !Array.isArray(availability) ||
    !availability.length ||
    availability.length > 7
  )
    return res
      .status(400)
      .json({ ok: false, error: "Set opening hours for at least one day." });
  const weekdays = new Set();
  for (const window of availability) {
    if (!window || typeof window !== "object" || Array.isArray(window))
      return res
        .status(400)
        .json({
          ok: false,
          error: "One of the opening-hour entries is invalid.",
        });
    const weekday = Number(window.weekday);
    if (
      !Number.isInteger(weekday) ||
      weekday < 0 ||
      weekday > 6 ||
      weekdays.has(weekday) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(window.startTime) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(window.endTime) ||
      window.startTime >= window.endTime
    ) {
      return res
        .status(400)
        .json({
          ok: false,
          error: "Each open day needs one valid opening and closing time.",
        });
    }
    weekdays.add(weekday);
  }
  const blackoutDates = req.body.blackoutDates ?? [];
  if (!Array.isArray(blackoutDates) || blackoutDates.length > 60)
    return res
      .status(400)
      .json({ ok: false, error: "Choose no more than 60 closed dates." });
  const uniqueBlackouts = [...new Set(blackoutDates)];
  if (
    uniqueBlackouts.some(
      (date) =>
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) ||
        new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date,
    )
  ) {
    return res
      .status(400)
      .json({ ok: false, error: "One or more closed dates are invalid." });
  }
  const amenities = Array.isArray(req.body.amenities)
    ? req.body.amenities.filter((item) => allowedAmenities.has(item))
    : [];
  try {
    const createListing = db.transaction(() => {
      const result = db
        .prepare(
          `INSERT INTO listings
        (owner_id, title, property_type, description, address, city, pincode, lat, lng,
         capacity, vehicle_types, hourly_price, daily_price, min_hours, max_hours, covered, surface,
         amenities, rules, status, entry_instructions)
        VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          req.user.id,
          title,
          propertyType,
          address,
          city,
          pincode,
          lat,
          lng,
          capacity,
          JSON.stringify(vehicleTypes),
          hourlyPrice,
          dailyPrice,
          minHours,
          maxHours,
          amenities.includes("covered") ? 1 : 0,
          surface,
          JSON.stringify(amenities),
          rules,
          entryInstructions,
        );
      const listingId = Number(result.lastInsertRowid);
      const addHours = db.prepare(
        "INSERT INTO availability_rules (listing_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)",
      );
      for (const window of availability)
        addHours.run(
          listingId,
          Number(window.weekday),
          window.startTime,
          window.endTime,
        );
      const addBlackout = db.prepare(
        "INSERT INTO blackout_dates (listing_id, date) VALUES (?, ?)",
      );
      for (const date of uniqueBlackouts) addBlackout.run(listingId, date);
      return listingId;
    });
    const listingId = createListing();
    const listing = db
      .prepare("SELECT * FROM listings WHERE id = ?")
      .get(listingId);
    res
      .status(201)
      .json({
        ok: true,
        data: {
          listing: {
            ...listing,
            amenities: JSON.parse(listing.amenities),
            vehicle_types: JSON.parse(listing.vehicle_types),
          },
        },
      });
  } catch {
    res
      .status(500)
      .json({
        ok: false,
        error: "Could not save this spot. Please try again.",
      });
  }
});

router.get("/:id", (req, res) => {
  const listingId = Number(req.params.id);
  if (!Number.isInteger(listingId) || listingId < 1)
    return res
      .status(404)
      .json({ ok: false, error: "Parking listing not found." });
  const listing = db
    .prepare(
      "SELECT l.*, u.name AS host_name, u.verification_status AS host_verification, u.rating_avg AS host_rating_avg, u.rating_count AS host_rating_count FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ? AND l.status = 'approved'",
    )
    .get(listingId);
  if (!listing)
    return res
      .status(404)
      .json({ ok: false, error: "Parking listing not found." });
  listing.amenities = JSON.parse(listing.amenities);
  listing.vehicle_types = JSON.parse(listing.vehicle_types);
  listing.availability_rules = db
    .prepare(
      "SELECT weekday, start_time, end_time FROM availability_rules WHERE listing_id = ? ORDER BY weekday, start_time",
    )
    .all(listing.id);
  listing.photos = db
    .prepare("SELECT path FROM listing_photos WHERE listing_id = ?")
    .all(listing.id)
    .map((photo) => photo.path);
  listing.reviews = db
    .prepare(
      `SELECT r.rating, r.comment, r.created_at, u.name AS reviewer_name
    FROM reviews r JOIN users u ON u.id = r.reviewer_id WHERE r.target_listing_id = ? ORDER BY r.created_at DESC LIMIT 50`,
    )
    .all(listing.id);
  listing.host_reviews = db
    .prepare(
      `SELECT r.rating, r.comment, r.created_at, u.name AS reviewer_name
    FROM reviews r JOIN users u ON u.id = r.reviewer_id WHERE r.target_user_id = ? ORDER BY r.created_at DESC LIMIT 50`,
    )
    .all(listing.owner_id);
  res.json({ ok: true, data: { listing } });
});

router.post(
  "/:id/photos",
  authenticate,
  requireHost,
  (req, res, next) => {
    uploadPhotos.array("photos", 6)(req, res, (error) => {
      if (!error) return next();
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "Each photo must be 3 MB or smaller."
          : error.code === "LIMIT_FILE_COUNT"
            ? "Upload no more than 6 photos."
            : error.message;
      res
        .status(400)
        .json({ ok: false, error: message || "Could not process photos." });
    });
  },
  async (req, res) => {
    const listingId = Number(req.params.id);
    const listing = db
      .prepare("SELECT id FROM listings WHERE id = ? AND owner_id = ?")
      .get(listingId, req.user.id);
    if (!listing)
      return res
        .status(404)
        .json({ ok: false, error: "Your listing was not found." });
    const files = req.files || [];
    const currentCount = db
      .prepare(
        "SELECT COUNT(*) AS count FROM listing_photos WHERE listing_id = ?",
      )
      .get(listingId).count;
    if (currentCount + files.length > 6)
      return res
        .status(400)
        .json({
          ok: false,
          error: `This listing can have at most 6 photos; ${6 - currentCount} slot(s) remain.`,
        });
    const prepared = files.map((file) => ({
      file,
      extension: imageExtension(file.buffer),
    }));
    if (prepared.some(({ extension }) => !extension))
      return res
        .status(400)
        .json({
          ok: false,
          error: "A photo file did not contain a supported image.",
        });
    const directory = path.resolve(uploadDirectory, String(listingId));
    const saved = [];
    try {
      await fs.mkdir(directory, { recursive: true });
      for (const item of prepared) {
        const filename = `${crypto.randomUUID()}${item.extension}`;
        const filePath = path.join(directory, filename);
        await fs.writeFile(filePath, item.file.buffer, { flag: "wx" });
        saved.push({
          filePath,
          publicPath: `/uploads/${listingId}/${filename}`,
        });
      }
      const add = db.transaction(() => {
        const insert = db.prepare(
          "INSERT INTO listing_photos (listing_id, path) VALUES (?, ?)",
        );
        for (const photo of saved) insert.run(listingId, photo.publicPath);
      });
      add.immediate();
      res
        .status(201)
        .json({
          ok: true,
          data: { photos: saved.map(({ publicPath }) => publicPath) },
        });
    } catch {
      await Promise.all(
        saved.map(({ filePath }) => fs.rm(filePath, { force: true })),
      );
      res
        .status(500)
        .json({ ok: false, error: "Could not save those photos." });
    }
  },
);

router.delete(
  "/:id/photos/:photoId",
  authenticate,
  requireHost,
  async (req, res) => {
    const listingId = Number(req.params.id);
    const photoId = Number(req.params.photoId);
    const photo = db
      .prepare(
        `SELECT p.id, p.path FROM listing_photos p JOIN listings l ON l.id = p.listing_id
    WHERE p.id = ? AND p.listing_id = ? AND l.owner_id = ?`,
      )
      .get(photoId, listingId, req.user.id);
    if (!photo)
      return res.status(404).json({ ok: false, error: "Photo not found." });
    db.prepare("DELETE FROM listing_photos WHERE id = ?").run(photoId);
    const publicPrefix = `/uploads/${listingId}/`;
    const relativePhotoPath = photo.path.startsWith(publicPrefix)
      ? photo.path.slice(publicPrefix.length)
      : null;
    if (
      !relativePhotoPath ||
      path.basename(relativePhotoPath) !== relativePhotoPath
    )
      return res
        .status(500)
        .json({ ok: false, error: "Stored photo path is invalid." });
    const filePath = path.join(
      uploadDirectory,
      String(listingId),
      relativePhotoPath,
    );
    await fs.rm(filePath, { force: true }).catch(() => {});
    res.json({ ok: true, data: { deleted: photoId } });
  },
);

module.exports = router;
