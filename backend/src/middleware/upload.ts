import multer, { MulterError } from "multer";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { HttpError } from "./error-handler";
import { bindContext } from "../lib/requestContext";
import { logStorage, recordStorageActivity } from "../lib/storageLog";
import { formatBytes, uploadLimitBytes } from "../lib/storageLimits";

// Uploads (field photos, site-plan images) arrive into memory and are then written
// through the storage layer, so all file writes go through one place.
//
// Too-large uploads are refused with HTTP 413 and logged (storage.reject_size, plus an
// activity-log entry): first from the request's declared size, before reading the body,
// then by the parser's own limit while it reads. The limit is MAX_FILE_BYTES, but never
// more than what is safe to hold in the server's memory (see lib/storageLimits.ts).

const MULTIPART_OVERHEAD = 1024 * 1024; // form boundaries and fields around the file

function refuse(req: Request, bytes: number | null, limit: number, stage: "declared" | "received"): HttpError {
  const key = `upload:${req.originalUrl.split("?")[0]}`;
  logStorage("warn", "storage.reject_size", { key, bytes, limit, stage, result: "rejected" });
  void recordStorageActivity(
    "storage.rejected_size",
    `Upload refused: ${bytes ? formatBytes(bytes) : "file"} is over the ${formatBytes(limit)} limit (${req.method} ${req.originalUrl.split("?")[0]})`,
    { key, bytes, limit, stage }
  );
  return new HttpError(413, `That file is too large. The limit is ${formatBytes(limit)}.`);
}

function single(field: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const limit = uploadLimitBytes();
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > limit + MULTIPART_OVERHEAD) return next(refuse(req, declared, limit, "declared"));
    const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: limit } }).single(field);
    parser(
      req,
      res,
      bindContext((err?: unknown) => {
        if (err instanceof MulterError && err.code === "LIMIT_FILE_SIZE") return next(refuse(req, null, limit, "received"));
        next(err);
      })
    );
  };
}

export const upload = { single };
