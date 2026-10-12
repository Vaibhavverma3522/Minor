const express = require("express");
const db = require("../db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

router.get("/mine", (req, res) => {
  const vehicles = db
    .prepare(
      "SELECT id, type, registration_number, label FROM vehicles WHERE owner_id = ? ORDER BY id DESC",
    )
    .all(req.user.id);
  res.json({ ok: true, data: { vehicles } });
});

router.post("/", (req, res) => {
  const type = String(req.body.type || "")
    .trim()
    .toLowerCase();
  const label = String(req.body.label || "")
    .trim()
    .slice(0, 60);
  const registration = String(req.body.registrationNumber || "")
    .trim()
    .toUpperCase()
    .slice(0, 20);
  if (!["car", "motorcycle", "van", "truck"].includes(type))
    return res
      .status(400)
      .json({ ok: false, error: "Choose a valid vehicle type." });
  if (label.length < 2)
    return res
      .status(400)
      .json({ ok: false, error: "Add a short vehicle label." });
  const result = db
    .prepare(
      "INSERT INTO vehicles (owner_id, type, registration_number, label) VALUES (?, ?, ?, ?)",
    )
    .run(req.user.id, type, registration || null, label);
  res
    .status(201)
    .json({
      ok: true,
      data: {
        vehicle: {
          id: Number(result.lastInsertRowid),
          type,
          registration_number: registration,
          label,
        },
      },
    });
});

module.exports = router;
