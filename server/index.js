const path = require("node:path");
const express = require("express");
const fs = require("node:fs");
const db = require("./db");
const authRoutes = require("./routes/auth");
const listingRoutes = require("./routes/listings");
const adminRoutes = require("./routes/admin");
const bookingRoutes = require("./routes/bookings");
const geocodeRoutes = require("./routes/geocode");
const vehicleRoutes = require("./routes/vehicles");

const app = express();
const port = Number(process.env.PORT) || 3000;
const projectRoot = path.resolve(__dirname, "..");
const publicDirectory = path.join(projectRoot, "public");
const uploadDirectory = process.env.UPLOAD_DIRECTORY
  ? path.resolve(projectRoot, process.env.UPLOAD_DIRECTORY)
  : path.join(projectRoot, "uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

const api = express.Router();
api.use("/auth", authRoutes);
api.use("/listings", listingRoutes);
api.use("/admin", adminRoutes);
api.use("/bookings", bookingRoutes);
api.use("/geocode", geocodeRoutes);
api.use("/vehicles", vehicleRoutes);
api.get("/health", (_req, res) => {
  try {
    db.prepare("SELECT 1").get();
    res.json({ ok: true, data: { status: "ready" } });
  } catch {
    res.status(503).json({ ok: false, error: "Database is unavailable." });
  }
});
api.use((_req, res) =>
  res.status(404).json({ ok: false, error: "API route not found." }),
);
app.use("/api", api);

app.use(
  "/uploads",
  express.static(uploadDirectory, { maxAge: "7d", immutable: true }),
);
app.use(express.static(publicDirectory));
app.use((_req, res) => res.sendFile(path.join(publicDirectory, "index.html")));

app.listen(port, () => {
  console.log(`SPOTT server listening at http://localhost:${port}`);
});
