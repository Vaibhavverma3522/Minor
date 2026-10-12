const db = require("../db");
const token = require("../services/auth-token");

function cookieValue(header, name) {
  for (const item of (header || "").split(";")) {
    const [key, ...rest] = item.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function authenticate(req, res, next) {
  const userId = token.verify(cookieValue(req.headers.cookie, "spott_session"));
  if (!userId)
    return res
      .status(401)
      .json({ ok: false, error: "Please log in to continue." });
  const user = db
    .prepare(
      "SELECT id, name, email, phone, roles, active_mode, rating_avg, rating_count FROM users WHERE id = ?",
    )
    .get(userId);
  if (!user)
    return res
      .status(401)
      .json({ ok: false, error: "Please log in to continue." });
  try {
    user.roles = JSON.parse(user.roles);
  } catch {
    user.roles = ["driver"];
  }
  req.user = user;
  next();
}

function requireHost(req, res, next) {
  if (!req.user?.roles.includes("host"))
    return res
      .status(403)
      .json({
        ok: false,
        error: "Switch to host access to manage parking listings.",
      });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user?.roles.includes("admin"))
    return res
      .status(403)
      .json({ ok: false, error: "Administrator access is required." });
  next();
}

function setSession(res, userId, remember = false) {
  const age = remember ? 60 * 60 * 24 * 30 : 60 * 60 * 12;
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `spott_session=${encodeURIComponent(token.sign(userId, age))}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${age}${secure}`,
  );
}

function clearSession(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `spott_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`,
  );
}

module.exports = {
  authenticate,
  requireHost,
  requireAdmin,
  setSession,
  clearSession,
};
