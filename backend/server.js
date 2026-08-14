const path = require("path");
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const nodemailer = require("nodemailer");

const FRONTEND_PAGE = path.join(__dirname, "..", "frontend", "404.html");

const PORT = parseInt(process.env.PORT || "5050", 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
const RATE_LIMIT_WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS || "600000", 10); // 10 min
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || "5", 10);

const MAX_FIELD_LENGTH = {
  hostname: 255,
  name: 100,
  email: 255,
  message: 2000
};

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));
app.use(
  cors({
    origin: CORS_ORIGIN === "*" ? "*" : CORS_ORIGIN.split(",").map((o) => o.trim()),
    methods: ["GET", "POST"]
  })
);

const notifyLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop de requetes, merci de reessayer plus tard." }
});

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || "587", 10),
  secure: process.env.SMTP_PORT === "465",
  auth: process.env.SMTP_USER
    ? {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    : undefined
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncate(str, max) {
  return String(str).slice(0, max);
}

app.get("/", (req, res) => {
  res.sendFile(FRONTEND_PAGE);
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/notify", notifyLimiter, async (req, res) => {
  const body = req.body || {};

  // Honeypot: un bot qui remplit ce champ recoit une reponse 200 factice,
  // sans envoi d'email ni indication d'echec.
  if (body.website) {
    return res.status(200).json({ status: "ok" });
  }

  const hostname = truncate((body.hostname || "").trim(), MAX_FIELD_LENGTH.hostname);
  const name = truncate((body.name || "").trim(), MAX_FIELD_LENGTH.name);
  const email = truncate((body.email || "").trim(), MAX_FIELD_LENGTH.email);
  const message = truncate((body.message || "").trim(), MAX_FIELD_LENGTH.message);

  if (!message) {
    return res.status(400).json({ error: "Le champ message est obligatoire." });
  }

  const subject = `[Signalement] ${hostname || "hote inconnu"} indisponible`;
  const textBody = [
    `Hote signale : ${hostname || "(non renseigne)"}`,
    `Nom : ${name || "(non renseigne)"}`,
    `Email de contact : ${email || "(non renseigne)"}`,
    "",
    "Message :",
    message
  ].join("\n");

  const htmlBody = `
    <p><strong>Hote signale :</strong> ${escapeHtml(hostname) || "(non renseigne)"}</p>
    <p><strong>Nom :</strong> ${escapeHtml(name) || "(non renseigne)"}</p>
    <p><strong>Email de contact :</strong> ${escapeHtml(email) || "(non renseigne)"}</p>
    <p><strong>Message :</strong></p>
    <p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>
  `;

  try {
    await transporter.sendMail({
      from: process.env.MAIL_FROM,
      to: process.env.MAIL_TO,
      replyTo: email || undefined,
      subject,
      text: textBody,
      html: htmlBody
    });
    res.status(200).json({ status: "ok" });
  } catch (err) {
    console.error("Envoi email echoue:", err.message);
    res.status(502).json({ error: "Envoi de l'email echoue." });
  }
});

app.listen(PORT, () => {
  console.log(`Backend 404-page-notify demarre sur le port ${PORT}`);
});
