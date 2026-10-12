const crypto = require("node:crypto");

const secret =
  process.env.SPOTT_JWT_SECRET ||
  "local-development-secret-change-before-deploying";
if (process.env.NODE_ENV === "production" && !process.env.SPOTT_JWT_SECRET) {
  throw new Error("SPOTT_JWT_SECRET must be set in production.");
}

function sign(userId, maxAgeSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: String(userId), iat: now, exp: now + maxAgeSeconds })}`;
  const signature = crypto
    .createHmac("sha256", secret)
    .update(content)
    .digest("base64url");
  return `${content}.${signature}`;
}

function verify(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const content = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac("sha256", secret).update(content).digest();
  let actual;
  try {
    actual = Buffer.from(parts[2], "base64url");
  } catch {
    return null;
  }
  if (
    actual.length !== expected.length ||
    !crypto.timingSafeEqual(actual, expected)
  )
    return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    return payload.exp > Math.floor(Date.now() / 1000)
      ? Number(payload.sub)
      : null;
  } catch {
    return null;
  }
}

module.exports = { sign, verify };
