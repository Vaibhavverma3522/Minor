const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const Database = require('better-sqlite3');

const projectRoot = path.resolve(__dirname, '..');
const databasePath = process.env.DATABASE_PATH
  ? path.resolve(projectRoot, process.env.DATABASE_PATH)
  : path.join(projectRoot, 'data', 'spott.db');

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8'));
const listingColumns = db.prepare('PRAGMA table_info(listings)').all().map((column) => column.name);
if (!listingColumns.includes('rejection_reason')) {
  db.exec("ALTER TABLE listings ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''");
}

module.exports = db;
