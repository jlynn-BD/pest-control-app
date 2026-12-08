import fs from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { prisma } from "./prisma";
import { HttpError } from "../middleware/error-handler";
import { logStorage, recordStorageActivity } from "./storageLog";
import { formatBytes, maxFileBytes, maxTotalBytes } from "./storageLimits";
import { emailAdmins } from "./securityAlerts";

// Where photos, signatures, site-map images and report PDFs live.
//
// With the four R2_* variables set (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
// R2_BUCKET) files are kept in Cloudflare R2: new files are written ONLY there, and reads
// look there first, then fall back to the database (and the old disk folder) for files
// not migrated yet (npm run storage:migrate). Without them everything stays in Postgres
// (the StoredFile table), exactly as before, so deploying this code before the keys
// exist changes nothing.
//
// The bucket is private: files are only ever served through the app's signed-in routes.
// Keys (file names) are the same in both places, e.g. reports/<inspectionId>/report-v2.pdf,
// photos/<findingId>/<photoId>.jpg, signatures/<inspectionId>/<id>.png,
// site-maps/<propertyId>/<id>.jpg - so every database reference keeps working.

const LEGACY_STORAGE_DIR = path.resolve(process.cwd(), process.env.STORAGE_DIR || "./storage");

export interface StoredObject {
  data: Buffer;
  contentType: string;
}

export interface StorageAdapter {
  readonly backend: "r2" | "database";
  save(buffer: Buffer, key: string): Promise<string>;
  read(key: string): Promise<StoredObject | null>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  // Removes every file whose key starts with `prefix` (except `except`); returns how many.
  deletePrefix(prefix: string, opts?: { except?: string }): Promise<number>;
}

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".pdf": "application/pdf",
};

export function contentTypeFor(key: string): string {
  return CONTENT_TYPES[path.extname(key).toLowerCase()] ?? "application/octet-stream";
}

export function safeKey(key: string): string {
  return path.normalize(key).replace(/^(\.\.[/\\])+/, "").replace(/^\/+/, "");
}

// The per-file cap applies to every save: uploads (also stopped earlier, see
// middleware/upload.ts) and files the server builds itself, such as report PDFs.
function checkFileSize(key: string, bytes: number): void {
  const limit = maxFileBytes();
  if (bytes <= limit) return;
  logStorage("warn", "storage.reject_size", { key, bytes, limit, result: "rejected" });
  void recordStorageActivity("storage.rejected_size", `File refused: ${formatBytes(bytes)} is over the ${formatBytes(limit)} limit (${key})`, { key, bytes, limit });
  throw new HttpError(413, `That file is too large (${formatBytes(bytes)}). The limit is ${formatBytes(limit)}.`);
}

function errorCode(err: unknown): string | null {
  const e = err as { code?: string; name?: string } | null;
  return e?.code ?? e?.name ?? null;
}

// ---- Database (the default, and the fallback for not-yet-migrated files) -----------------

async function readFromDatabase(k: string): Promise<{ obj: StoredObject; source: "database" | "disk" } | null> {
  const row = await prisma.storedFile.findUnique({ where: { key: k } });
  if (row) return { obj: { data: Buffer.from(row.data), contentType: row.contentType ?? contentTypeFor(k) }, source: "database" };
  try {
    const data = await fs.readFile(path.join(LEGACY_STORAGE_DIR, k));
    return { obj: { data, contentType: contentTypeFor(k) }, source: "disk" };
  } catch {
    return null;
  }
}

class DatabaseStorageAdapter implements StorageAdapter {
  readonly backend = "database" as const;

  async save(buffer: Buffer, key: string): Promise<string> {
    const k = safeKey(key);
    const started = Date.now();
    checkFileSize(k, buffer.length);
    const contentType = contentTypeFor(k);
    // A large file is a big write. If the database drops the connection part-way
    // (Prisma's P1017 "Server has closed the connection", or the database being
    // briefly unreachable) the save is tried again on a fresh connection instead of
    // failing the whole request - a finished report PDF was lost to this once.
    for (let attempt = 1; ; attempt++) {
      try {
        await prisma.storedFile.upsert({
          where: { key: k },
          create: { key: k, contentType, data: buffer },
          update: { contentType, data: buffer },
        });
        logStorage("info", "storage.save", { backend: "database", key: k, bytes: buffer.length, durationMs: Date.now() - started, attempt, result: "ok" });
        return key;
      } catch (err) {
        const code = errorCode(err);
        const transient = code === "P1017" || code === "P1001" || code === "P1002" || code === "P1008";
        if (!transient || attempt >= 3) {
          logStorage("error", "storage.save", { backend: "database", key: k, bytes: buffer.length, durationMs: Date.now() - started, attempt, result: "failed", errorCode: code });
          throw err;
        }
        logStorage("warn", "storage.save", { backend: "database", key: k, bytes: buffer.length, attempt, result: "retrying", errorCode: code });
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }

  async read(key: string): Promise<StoredObject | null> {
    const k = safeKey(key);
    const started = Date.now();
    const found = await readFromDatabase(k);
    if (!found) {
      logStorage("info", "storage.read", { backend: "database", key: k, durationMs: Date.now() - started, result: "missing" });
      return null;
    }
    if (found.source === "disk") {
      // Old on-disk files are copied into the database the first time they're read.
      await this.save(found.obj.data, k).catch(() => undefined);
    }
    logStorage("info", found.source === "disk" ? "storage.read_fallback" : "storage.read", {
      backend: "database",
      source: found.source,
      key: k,
      bytes: found.obj.data.length,
      durationMs: Date.now() - started,
      result: "ok",
    });
    return found.obj;
  }

  async exists(key: string): Promise<boolean> {
    return (await prisma.storedFile.count({ where: { key: safeKey(key) } })) > 0;
  }

  async delete(key: string): Promise<void> {
    const k = safeKey(key);
    const { count } = await prisma.storedFile.deleteMany({ where: { key: k } });
    logStorage("info", "storage.delete", { backend: "database", key: k, deleted: count, result: "ok" });
  }

  async deletePrefix(prefix: string, opts: { except?: string } = {}): Promise<number> {
    const p = safeKey(prefix);
    const { count } = await prisma.storedFile.deleteMany({
      where: { key: { startsWith: p }, ...(opts.except ? { NOT: { key: safeKey(opts.except) } } : {}) },
    });
    logStorage("info", "storage.delete", { backend: "database", prefix: p, except: opts.except ?? null, deleted: count, result: "ok" });
    return count;
  }
}

// ---- R2 usage total and the storage cap ----------------------------------------------------

const USAGE_ID = "r2";

async function usageRow() {
  return prisma.storageUsage.upsert({ where: { id: USAGE_ID }, create: { id: USAGE_ID }, update: {} });
}

export async function storageUsage(): Promise<{ totalBytes: number; objectCount: number; capBytes: number }> {
  const row = await usageRow();
  return { totalBytes: Number(row.totalBytes), objectCount: row.objectCount, capBytes: maxTotalBytes() };
}

// Reserves room for `delta` more bytes, or refuses the write when it would pass the cap.
async function reserveSpace(key: string, delta: number, newObject: boolean): Promise<void> {
  const cap = maxTotalBytes();
  const row = await usageRow();
  const total = Number(row.totalBytes);
  if (total + delta > cap) {
    logStorage("warn", "storage.reject_quota", { key, bytes: delta, totalBytes: total, capBytes: cap, result: "rejected" });
    void recordStorageActivity(
      "storage.rejected_quota",
      `File refused: storage is full (${formatBytes(total)} of ${formatBytes(cap)} used; this file needs ${formatBytes(delta)}) (${key})`,
      { key, bytes: delta, totalBytes: total, capBytes: cap }
    );
    await warnAt(100, total, cap);
    throw new HttpError(507, "Storage is full, so this file couldn't be saved. Please contact the office so space can be freed up.");
  }
  await prisma.storageUsage.update({
    where: { id: USAGE_ID },
    data: { totalBytes: { increment: BigInt(delta) }, objectCount: { increment: newObject ? 1 : 0 } },
  });
}

async function adjustUsage(deltaBytes: number, deltaObjects: number): Promise<void> {
  if (deltaBytes === 0 && deltaObjects === 0) return;
  await prisma.storageUsage.update({
    where: { id: USAGE_ID },
    data: { totalBytes: { increment: BigInt(deltaBytes) }, objectCount: { increment: deltaObjects } },
  });
}

// Admins hear once when the bucket passes 80% of the cap, and once when it is full. The
// warnings re-arm when usage drops back under 70%.
async function warnAt(level: 80 | 100, total: number, cap: number): Promise<void> {
  const field = level === 80 ? "warnedAt80" : "warnedAt100";
  const claimed = await prisma.storageUsage.updateMany({ where: { id: USAGE_ID, [field]: null }, data: { [field]: new Date() } });
  if (claimed.count === 0) return;
  const pct = Math.round((total / cap) * 100);
  const summary =
    level === 80
      ? `File storage is ${pct}% full (${formatBytes(total)} of ${formatBytes(cap)}).`
      : `File storage is full (${formatBytes(total)} of ${formatBytes(cap)}): new photos, signatures and reports can't be saved.`;
  logStorage("warn", "storage.quota_warning", { threshold: level, totalBytes: total, capBytes: cap, percent: pct });
  void recordStorageActivity("storage.quota_warning", summary, { threshold: level, totalBytes: total, capBytes: cap, percent: pct });
  void emailAdmins(
    level === 80 ? "File storage is 80% full" : "File storage is full",
    `${summary}\n\nThe limit is R2_MAX_TOTAL_BYTES in Render's environment settings. Free up space (old test records) or raise the limit before it runs out.`
  );
}

async function checkThresholds(): Promise<void> {
  const row = await usageRow();
  const total = Number(row.totalBytes);
  const cap = maxTotalBytes();
  if (total >= cap) await warnAt(100, total, cap);
  else if (total >= cap * 0.8) await warnAt(80, total, cap);
  else if (total < cap * 0.7 && (row.warnedAt80 || row.warnedAt100)) {
    await prisma.storageUsage.update({ where: { id: USAGE_ID }, data: { warnedAt80: null, warnedAt100: null } });
  }
}

// ---- R2 ------------------------------------------------------------------------------------

export interface R2Object {
  key: string;
  size: number;
  etag: string | null;
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } } | null;
  return e?.name === "NoSuchKey" || e?.name === "NotFound" || e?.$metadata?.httpStatusCode === 404;
}

export class R2StorageAdapter implements StorageAdapter {
  readonly backend = "r2" as const;
  private readonly client: S3Client;
  readonly bucket: string;

  constructor(cfg: { endpoint: string; accessKeyId: string; secretAccessKey: string; bucket: string }) {
    this.bucket = cfg.bucket;
    this.client = new S3Client({
      region: "auto",
      endpoint: cfg.endpoint,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      forcePathStyle: true,
      maxAttempts: 3, // retries dropped connections and R2's own temporary errors
      // Cloudflare's guidance for current AWS SDKs: only send/check checksums where S3
      // requires them.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async head(key: string): Promise<R2Object | null> {
    try {
      const out = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { key, size: Number(out.ContentLength ?? 0), etag: out.ETag ? out.ETag.replace(/"/g, "") : null };
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  // A plain upload with no checks, for the migration script (which does its own).
  async putRaw(key: string, buffer: Buffer, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: buffer, ContentType: contentType, ContentLength: buffer.length }));
  }

  // A cheap "can we reach the bucket with these keys" check, logged at start-up.
  async ping(): Promise<void> {
    await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, MaxKeys: 1 }));
  }

  async list(prefix = ""): Promise<R2Object[]> {
    const out: R2Object[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix || undefined, ContinuationToken: token }));
      for (const o of page.Contents ?? []) if (o.Key) out.push({ key: o.Key, size: Number(o.Size ?? 0), etag: o.ETag ? o.ETag.replace(/"/g, "") : null });
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return out;
  }

  async save(buffer: Buffer, key: string): Promise<string> {
    const k = safeKey(key);
    const started = Date.now();
    checkFileSize(k, buffer.length);
    const existing = await this.head(k);
    const delta = buffer.length - (existing?.size ?? 0);
    if (delta > 0) await reserveSpace(k, delta, !existing);
    try {
      await this.putRaw(k, buffer, contentTypeFor(k));
    } catch (err) {
      if (delta > 0) await adjustUsage(-delta, existing ? 0 : -1).catch(() => undefined);
      logStorage("error", "storage.save", { backend: "r2", key: k, bytes: buffer.length, durationMs: Date.now() - started, result: "failed", errorCode: errorCode(err) });
      // Never falls back to the database: once R2 is in use, files only go there.
      throw new HttpError(502, "The file couldn't be saved right now. Please try again in a moment.");
    }
    if (delta <= 0) await adjustUsage(delta, existing ? 0 : 1);
    logStorage("info", "storage.save", { backend: "r2", key: k, bytes: buffer.length, replaced: Boolean(existing), durationMs: Date.now() - started, result: "ok" });
    await checkThresholds().catch(() => undefined);
    return key;
  }

  async read(key: string): Promise<StoredObject | null> {
    const k = safeKey(key);
    const started = Date.now();
    let r2Error: string | null = null;
    try {
      const out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: k }));
      const bytes = await out.Body!.transformToByteArray();
      const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      logStorage("info", "storage.read", { backend: "r2", key: k, bytes: data.length, durationMs: Date.now() - started, result: "ok" });
      return { data, contentType: out.ContentType ?? contentTypeFor(k) };
    } catch (err) {
      if (!isNotFound(err)) {
        r2Error = errorCode(err);
        logStorage("error", "storage.read", { backend: "r2", key: k, durationMs: Date.now() - started, result: "failed", errorCode: r2Error });
      }
    }
    // Not in R2 (yet): a file from before the move still lives in the database.
    const found = await readFromDatabase(k);
    if (found) {
      logStorage("info", "storage.read_fallback", { backend: "r2", source: found.source, key: k, bytes: found.obj.data.length, durationMs: Date.now() - started, result: "ok" });
      return found.obj;
    }
    if (r2Error) throw new HttpError(502, "The file couldn't be loaded right now. Please try again in a moment.");
    logStorage("info", "storage.read", { backend: "r2", key: k, durationMs: Date.now() - started, result: "missing" });
    return null;
  }

  async exists(key: string): Promise<boolean> {
    const k = safeKey(key);
    if (await this.head(k)) return true;
    return (await prisma.storedFile.count({ where: { key: k } })) > 0;
  }

  async delete(key: string): Promise<void> {
    const k = safeKey(key);
    const existing = await this.head(k);
    if (existing) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: k }));
      await adjustUsage(-existing.size, -1);
    }
    const { count } = await prisma.storedFile.deleteMany({ where: { key: k } });
    logStorage("info", "storage.delete", { backend: "r2", key: k, bytes: existing?.size ?? 0, deletedFromR2: Boolean(existing), deletedFromDatabase: count, result: "ok" });
    await checkThresholds().catch(() => undefined);
  }

  async deletePrefix(prefix: string, opts: { except?: string } = {}): Promise<number> {
    const p = safeKey(prefix);
    const except = opts.except ? safeKey(opts.except) : null;
    const objects = (await this.list(p)).filter((o) => o.key !== except);
    let bytes = 0;
    for (const o of objects) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: o.key }));
      bytes += o.size;
    }
    if (objects.length) await adjustUsage(-bytes, -objects.length);
    const { count } = await prisma.storedFile.deleteMany({ where: { key: { startsWith: p }, ...(except ? { NOT: { key: except } } : {}) } });
    logStorage("info", "storage.delete", { backend: "r2", prefix: p, except, deletedFromR2: objects.length, bytes, deletedFromDatabase: count, result: "ok" });
    await checkThresholds().catch(() => undefined);
    return objects.length + count;
  }

  // Sets the running total to what the bucket really holds (fixes any drift).
  async recountUsage(): Promise<{ totalBytes: number; objectCount: number }> {
    const objects = await this.list();
    const totalBytes = objects.reduce((n, o) => n + o.size, 0);
    await usageRow();
    await prisma.storageUsage.update({ where: { id: USAGE_ID }, data: { totalBytes: BigInt(totalBytes), objectCount: objects.length } });
    await checkThresholds().catch(() => undefined);
    return { totalBytes, objectCount: objects.length };
  }
}

function r2FromEnv(): R2StorageAdapter | null {
  const endpoint = process.env.R2_ENDPOINT?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) return null;
  return new R2StorageAdapter({ endpoint: endpoint.replace(/\/+$/, ""), accessKeyId, secretAccessKey, bucket });
}

const r2 = r2FromEnv();
export const storage: StorageAdapter = r2 ?? new DatabaseStorageAdapter();
// The R2 adapter itself (for the migration / verify scripts), or null when not configured.
export const r2Storage: R2StorageAdapter | null = r2;
