import "dotenv/config";
import express from "express";
import cors from "cors";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { auditRequests } from "./middleware/audit";
import { blockEditsToCompletedInspections } from "./lib/inspectionLock";
import { scopeTechnicians } from "./lib/technicianScope";
import { verifyPhotoLink } from "./lib/mediaLinks";
import { storage } from "./lib/storage";
import { requestContext } from "./lib/requestContext";
import { r2Storage, storageUsage } from "./lib/storage";
import { formatBytes } from "./lib/storageLimits";
import { auditRouter } from "./modules/audit/routes";
import { authRouter } from "./modules/auth/routes";
import { usersRouter } from "./modules/users/routes";
import { customersRouter, contactsRouter } from "./modules/customers/routes";
import { propertiesRouter } from "./modules/properties/routes";
import { placesRouter } from "./modules/places/routes";
import { templatesRouter } from "./modules/templates/routes";
import { appointmentsRouter } from "./modules/appointments/routes";
import { inspectionsRouter, inspectionPhotosRouter } from "./modules/inspections/routes";
import { findingsOnInspectionRouter, findingsRouter } from "./modules/findings/routes";
import { checklistResponsesOnInspectionRouter, checklistResponsesRouter } from "./modules/checklist/routes";
import { estimateDraftOnInspectionRouter, estimatesRouter } from "./modules/estimates/routes";
import { recommendationsOnInspectionRouter, recommendationsRouter } from "./modules/recommendations/routes";
import { signaturesOnInspectionRouter } from "./modules/signatures/routes";
import { followUpsOnInspectionRouter, followUpsRouter } from "./modules/followups/routes";
import { mediaRouter } from "./modules/media/routes";
import { syncRouter } from "./modules/sync/routes";
import { reportsRouter } from "./modules/reports/routes";

const app = express();

// Render terminates TLS in front of the API and forwards the real client
// address in X-Forwarded-For; trusting exactly one hop makes req.ip (used by
// the sign-in rate limiter and audit log) the caller, not Render's proxy.
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(requestContext);
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  next();
});

// The API uses bearer tokens (no cookies), so CORS isn't the main defence,
// but there's no reason to answer browsers from arbitrary sites: only the
// deployed web app, local development, and native apps (which send no Origin).
const allowedOrigins = (process.env.CORS_ORIGINS || "https://pestapp-web.onrender.com").split(",").map((o) => o.trim()).filter(Boolean);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) callback(null, true);
      else callback(null, false);
    },
  })
);
app.use(express.json({ limit: "5mb" }));

// "build" is the git commit Render deployed (handy for confirming a deploy went live).
app.get("/api/health", (req, res) => res.json({ status: "ok", time: new Date().toISOString(), build: (process.env.RENDER_GIT_COMMIT || "local").slice(0, 7) }));

// Photo links inside emailed reports: signed, expiring, photos only, no login
// (the customer has none). Must come before anything that requires one.
app.get("/api/public/photo/:token", async (req, res, next) => {
  try {
    const key = verifyPhotoLink(req.params.token);
    if (!key) return res.status(404).json({ error: "This link is not valid or has expired." });
    const file = await storage.read(key);
    if (!file) return res.status(404).json({ error: "Photo not found." });
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.send(file.data);
  } catch (err) {
    next(err);
  }
});

app.use("/api", auditRequests);
app.use("/api", blockEditsToCompletedInspections);
app.use("/api", scopeTechnicians);
app.use("/api/auth", authRouter);
app.use("/api/audit", auditRouter);
app.use("/api/users", usersRouter);
app.use("/api/customers", customersRouter);
app.use("/api/contacts", contactsRouter);
app.use("/api/properties", propertiesRouter);
app.use("/api/places", placesRouter);
app.use("/api/templates", templatesRouter);
app.use("/api/appointments", appointmentsRouter);
app.use("/api/inspections/:inspectionId/findings", findingsOnInspectionRouter);
app.use("/api/inspections/:inspectionId/checklist-responses", checklistResponsesOnInspectionRouter);
app.use("/api/inspections/:inspectionId/estimate-draft", estimateDraftOnInspectionRouter);
app.use("/api/estimates", estimatesRouter);
app.use("/api/inspections/:inspectionId/recommendations", recommendationsOnInspectionRouter);
app.use("/api/inspections/:inspectionId/signatures", signaturesOnInspectionRouter);
app.use("/api/inspections/:inspectionId/followups", followUpsOnInspectionRouter);
app.use("/api/inspections", inspectionsRouter);
app.use("/api/inspection-photos", inspectionPhotosRouter);
app.use("/api/findings", findingsRouter);
app.use("/api/checklist-responses", checklistResponsesRouter);
app.use("/api/recommendations", recommendationsRouter);
app.use("/api/followups", followUpsRouter);
app.use("/api/media", mediaRouter);
app.use("/api/sync", syncRouter);
// Mounted last and deliberately broad ("/api", not a specific resource
// path) since its own routes mix two prefixes (/inspections/:id/report...
// and /reports/:id/download). reportsRouter.use(requireAuth) has no path
// restriction, so it runs for every request that reaches this mount - if
// this were registered earlier in the stack (as it was until this fix), it
// would intercept and 401 requests to any path not yet claimed by a
// preceding router (e.g. a typo'd or removed route) instead of letting
// them fall through to notFoundHandler's proper 404.
app.use("/api", reportsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 4000;
app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Pest control API listening on http://localhost:${PORT}`);
  // Which storage files go to, logged once at start-up so it is clear in Render's logs.
  if (storage.backend === "r2" && r2Storage) {
    // Also checks the bucket can be reached with the keys in Render, so a typo in the
    // R2 settings shows up here at once ("r2Reachable": false + the error code).
    Promise.all([storageUsage(), r2Storage.ping().then(() => null, (err) => err?.name ?? err?.code ?? "error")])
      .then(([u, r2Error]) =>
        // eslint-disable-next-line no-console
        (r2Error ? console.error : console.log)(
          JSON.stringify({ time: new Date().toISOString(), level: r2Error ? "error" : "info", event: "storage.start", backend: "r2", r2Reachable: !r2Error, errorCode: r2Error, totalBytes: u.totalBytes, objects: u.objectCount, capBytes: u.capBytes, used: `${formatBytes(u.totalBytes)} of ${formatBytes(u.capBytes)}` })
        )
      )
      // eslint-disable-next-line no-console
      .catch((err) => console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", event: "storage.start", backend: "r2", result: "usage-unavailable", errorCode: err?.code ?? err?.name ?? null })));
  } else {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ time: new Date().toISOString(), level: "info", event: "storage.start", backend: "database" }));
  }
});
