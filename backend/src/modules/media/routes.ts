import { Router } from "express";
import { generateId } from "../../lib/id";
import { storage } from "../../lib/storage";
import { asyncHandler, HttpError } from "../../middleware/error-handler";
import { requireAuth } from "../../middleware/auth";
import { upload } from "../../middleware/upload";
import { documentExt } from "../../lib/uploadExt";
import { logStorage } from "../../lib/storageLog";

export const mediaRouter = Router();
mediaRouter.use(requireAuth);

mediaRouter.post(
  "/upload",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "No file uploaded");
    const id = generateId();
    const ext = documentExt(req.file.originalname);
    const key = `uploads/${id}${ext}`;
    await storage.save(req.file.buffer, key);
    res.status(201).json({ id, url: `/api/media/file/${key}` });
  })
);

// Who may open which file. Admins and office may open any. A technician may open the
// files of any inspection (the team rule: a technician sent to a property can see what a
// crewmate found there before, including the photos and report - read only; changing a
// past inspection is blocked elsewhere) and property site plans. Anything else - generic
// uploads, unknown kinds of file - is refused.
const STAFF_ROLES = new Set(["ADMIN", "OFFICE"]);
const TECHNICIAN_READABLE = new Set(["photos", "checklist-photos", "signatures", "inspection-photos", "reports", "site-maps"]);

export function mayReadFile(role: string | undefined, key: string): boolean {
  if (role && STAFF_ROLES.has(role)) return true;
  return role === "TECHNICIAN" && TECHNICIAN_READABLE.has(key.split("/")[0] ?? "");
}

// Wildcard file-serving route, auth-gated (never a public static dir since
// photos/signatures can contain customer PII).
mediaRouter.get(
  "/file/*",
  asyncHandler(async (req, res) => {
    const key = (req.params as unknown as { 0: string })[0];
    if (!key || key.includes("..")) throw new HttpError(400, "Invalid file key");
    if (!mayReadFile(req.user?.role, key)) {
      logStorage("warn", "storage.read_denied", { key, result: "denied" });
      throw new HttpError(403, "You don't have access to that file.");
    }
    const file = await storage.read(key);
    if (!file) throw new HttpError(404, "File not found");
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(file.data);
  })
);
