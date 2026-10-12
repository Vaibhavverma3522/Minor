const express = require("express");
const db = require("../db");
const { authenticate, requireAdmin } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate, requireAdmin);

router.get("/listings/pending", (_req, res) => {
  const listings = db
    .prepare(
      "SELECT l.*, u.name AS host_name, u.email AS host_email FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.status = 'pending' ORDER BY l.created_at",
    )
    .all();
  res.json({
    ok: true,
    data: {
      listings: listings.map((listing) => ({
        ...listing,
        amenities: JSON.parse(listing.amenities),
      })),
    },
  });
});

router.post("/listings/:id/moderate", (req, res) => {
  const listingId = Number(req.params.id);
  const status = String(req.body.status || "");
  const reason = String(req.body.reason || "")
    .trim()
    .slice(0, 500);
  if (!Number.isInteger(listingId) || listingId < 1)
    return res.status(400).json({ ok: false, error: "Invalid listing id." });
  if (!["approved", "rejected"].includes(status))
    return res
      .status(400)
      .json({ ok: false, error: "Choose approved or rejected." });
  if (status === "rejected" && reason.length < 3)
    return res
      .status(400)
      .json({ ok: false, error: "Add a short reason for rejection." });
  const result = db
    .prepare(
      "UPDATE listings SET status = ?, rejection_reason = ? WHERE id = ? AND status = 'pending'",
    )
    .run(status, status === "rejected" ? reason : "", listingId);
  if (result.changes === 0)
    return res
      .status(404)
      .json({ ok: false, error: "Pending listing not found." });
  res.json({ ok: true, data: { id: listingId, status } });
});

module.exports = router;
