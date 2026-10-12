const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });
const Database = require("better-sqlite3");

const projectRoot = path.resolve(__dirname, "..");
const databasePath = process.env.DATABASE_PATH
  ? path.resolve(projectRoot, process.env.DATABASE_PATH)
  : path.join(projectRoot, "data", "spott.db");

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(fs.readFileSync(path.join(__dirname, "db", "schema.sql"), "utf8"));
const listingColumns = db
  .prepare("PRAGMA table_info(listings)")
  .all()
  .map((column) => column.name);
if (!listingColumns.includes("rejection_reason")) {
  db.exec(
    "ALTER TABLE listings ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''",
  );
}
const userColumns = db
  .prepare("PRAGMA table_info(users)")
  .all()
  .map((column) => column.name);
if (!userColumns.includes("rating_avg"))
  db.exec("ALTER TABLE users ADD COLUMN rating_avg REAL NOT NULL DEFAULT 0");
if (!userColumns.includes("rating_count"))
  db.exec(
    "ALTER TABLE users ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0",
  );
if (!userColumns.includes("active_mode"))
  db.exec(
    "ALTER TABLE users ADD COLUMN active_mode TEXT NOT NULL DEFAULT 'driver' CHECK (active_mode IN ('driver', 'host'))",
  );
const reviewColumns = db
  .prepare("PRAGMA table_info(reviews)")
  .all()
  .map((column) => column.name);
if (!reviewColumns.includes("target_user_id"))
  db.exec(
    "ALTER TABLE reviews ADD COLUMN target_user_id INTEGER REFERENCES users(id)",
  );
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_booking_reviewer_user
  ON reviews(booking_id, reviewer_id, target_user_id) WHERE target_user_id IS NOT NULL`);

module.exports = db;
