const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT || 4173);
const INTERVAL_SECONDS = Number(process.env.INTERVAL_SECONDS || 30);
const ANSWER = process.env.TIME_ENIGMA_ANSWER;
const TARGET_URL = process.env.TIME_ENIGMA_TARGET_URL;
const SERVER_SECRET = process.env.TIME_ENIGMA_SERVER_SECRET;
const PUZZLE_ID = process.env.TIME_ENIGMA_PUZZLE_ID || "HAWKLINK-TIME-ENIGMA-001";
const PAGE_TITLE = process.env.TIME_ENIGMA_TITLE || "t-30";
const HIDDEN_COMMENT = process.env.TIME_ENIGMA_HIDDEN_COMMENT || "waste";
const TWEET_TIME = process.env.TIME_ENIGMA_TWEET_TIME || "2026-06-20T00:30:00+09:00";

if (!ANSWER || !TARGET_URL || !SERVER_SECRET) {
  console.error("Missing required env vars:");
  console.error("- TIME_ENIGMA_ANSWER");
  console.error("- TIME_ENIGMA_TARGET_URL");
  console.error("- TIME_ENIGMA_SERVER_SECRET");
  process.exit(1);
}

const publicDir = path.join(__dirname, "public");
const solveAttempts = new Map();

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  res.end(data);
}

function text(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  res.end(body);
}

function currentSlot() {
  return Math.floor(Date.now() / (INTERVAL_SECONDS * 1000));
}

function secondsLeft(slot) {
  const next = (slot + 1) * INTERVAL_SECONDS * 1000;
  return Math.max(0, Math.ceil((next - Date.now()) / 1000));
}

const SERVER_START_SLOT = currentSlot();

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest();
}

function b64url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function timingSafeEqualString(a, b) {
  const left = Buffer.from(a.normalize("NFKC").trim().toLowerCase());
  const right = Buffer.from(b.normalize("NFKC").trim().toLowerCase());
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function derivePublicCipherKey(slot) {
  return crypto.pbkdf2Sync(
    SERVER_SECRET,
    `${PUZZLE_ID}:public:${slot}`,
    310000,
    32,
    "sha256"
  );
}

function publicResetCount(slot) {
  return Math.max(0, slot - SERVER_START_SLOT);
}

function compactTime(value) {
  return value.replace(/[^0-9]/g, "").slice(0, 12);
}

function foldClues(resetCount) {
  const parts = [
    PAGE_TITLE,
    Number(resetCount).toString(36),
    compactTime(TWEET_TIME),
    HIDDEN_COMMENT.split("").reverse().join(""),
  ];
  return parts.join(":");
}

function derivePuzzleKey(resetCount) {
  return sha256(foldClues(resetCount));
}

function derivePrizeKey(answer, slot) {
  return crypto.pbkdf2Sync(
    `${SERVER_SECRET}:${answer.normalize("NFKC").trim().toLowerCase()}`,
    `${PUZZLE_ID}:prize:${slot}`,
    360000,
    32,
    "sha256"
  );
}

function encryptWith(key, payload, aad, iv = crypto.randomBytes(12)) {
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: b64url(iv),
    data: b64url(encrypted),
    tag: b64url(tag),
  };
}

function makeCipher() {
  const slot = currentSlot();
  const resetCount = publicResetCount(slot);
  const key = derivePuzzleKey(resetCount);
  const iv = sha256(`${PUZZLE_ID}:iv:${foldClues(resetCount)}`).subarray(0, 12);
  const prize = {
    message: "実はこの曲でした。",
    warning: "don't waste your time",
    url: TARGET_URL,
  };
  const encrypted = encryptWith(key, prize, `${PUZZLE_ID}:r${Number(resetCount).toString(36)}`, iv);
  const visible = [encrypted.iv, encrypted.data, encrypted.tag].join(".");
  return {
    cipher: visible,
    secondsLeft: secondsLeft(slot),
    resetCount,
    intervalSeconds: INTERVAL_SECONDS,
    algorithms: ["SHA-256", "AES-256-GCM"],
  };
}

function makeProof(slot) {
  return b64url(
    crypto
      .createHmac("sha256", SERVER_SECRET)
      .update(`${PUZZLE_ID}:${slot}:${ANSWER.normalize("NFKC").trim().toLowerCase()}`)
      .digest()
  );
}

function makePrize(slot) {
  const key = derivePrizeKey(ANSWER, slot);
  const encrypted = encryptWith(
    key,
    {
      message: "実はこの曲でした。",
      warning: "don't waste your time",
      url: TARGET_URL,
    },
    `${PUZZLE_ID}:${slot}:prize`
  );
  return {
    slot,
    proof: makeProof(slot),
    prize: [slot, encrypted.iv, encrypted.data, encrypted.tag].join("."),
    url: TARGET_URL,
  };
}

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown")
    .split(",")[0]
    .trim();
}

function checkRateLimit(req) {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const maxAttempts = 12;
  const ip = clientIp(req);
  const attempts = (solveAttempts.get(ip) || []).filter((timestamp) => now - timestamp < windowMs);
  attempts.push(now);
  solveAttempts.set(ip, attempts);
  return attempts.length <= maxAttempts;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 8192) {
        req.destroy();
        reject(new Error("Body too large"));
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(publicDir, pathname));
  if (!filePath.startsWith(publicDir)) {
    text(res, 403, "Forbidden");
    return;
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    text(res, 404, "Not found");
    return;
  }
  const ext = path.extname(filePath);
  const type = ext === ".html" ? "text/html; charset=utf-8" : "text/plain; charset=utf-8";
  text(res, 200, fs.readFileSync(filePath), type);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === "GET" && url.pathname === "/healthz") {
      json(res, 200, {
        ok: true,
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/cipher") {
      json(res, 200, makeCipher());
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/solve") {
      if (!checkRateLimit(req)) {
        json(res, 429, {
          ok: false,
          message: "too many attempts",
        });
        return;
      }
      const body = JSON.parse(await readBody(req) || "{}");
      const answer = String(body.answer || "");
      if (!timingSafeEqualString(answer, ANSWER)) {
        json(res, 401, {
          ok: false,
          message: "wrong answer",
        });
        return;
      }
      json(res, 200, {
        ok: true,
        ...makePrize(currentSlot()),
      });
      return;
    }
    if (req.method === "GET") {
      serveStatic(req, res);
      return;
    }
    text(res, 405, "Method not allowed");
  } catch (error) {
    json(res, 500, {
      ok: false,
      message: "server error",
    });
  }
});

server.listen(PORT, () => {
  console.log(`Time Enigma server: http://localhost:${PORT}`);
});
