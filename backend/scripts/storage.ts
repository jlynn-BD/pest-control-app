// File storage maintenance for the move from Postgres to Cloudflare R2.
//
// Run from the backend folder (or Render's Shell for pestapp-backend), with the four
// R2_* variables set:
//
//   npm run storage:migrate -- --dry-run   list what would be copied (changes nothing)
//   npm run storage:migrate                copy every file in the StoredFile table to R2,
//                                          one at a time, checking each copy; deletes nothing
//   npm run storage:migrate -- --purge     delete StoredFile rows whose copy in R2 is
//                                          verified (same size and checksum), then confirm
//                                          the table is empty
//   npm run storage:verify                 check: no files left in the database, every file
//                                          the data points at exists in R2, and the usage
//                                          total matches the bucket
//   npm run storage:recount                reset the usage total from the bucket listing
//
// Safe to re-run: files already copied (same size and checksum) are skipped. Every step is
// logged as JSON lines (storage.migrate / storage.purge / storage.verify) and a summary is
// printed at the end. Exit code 1 when anything failed or is missing.
import crypto from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { r2Storage, type R2StorageAdapter } from "../src/lib/storage";
import { logStorage } from "../src/lib/storageLog";
import { formatBytes, maxTotalBytes } from "../src/lib/storageLimits";
import { contentTypeFor } from "../src/lib/storage";

const MEDIA_PREFIX = "/api/media/file/";
const args = new Set(process.argv.slice(3));
const command = process.argv[2];

function md5(data: Buffer): string {
  return crypto.createHash("md5").update(data).digest("hex");
}

function requireR2(): R2StorageAdapter {
  if (!r2Storage) {
    console.error("R2 is not configured: set R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET first.");
    process.exit(1);
  }
  return r2Storage;
}

// Every key in the StoredFile table, a page at a time (the file data is loaded one
// file at a time later, so memory stays low however much is stored).
async function* storedKeys(): AsyncGenerator<string> {
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.storedFile.findMany({
      select: { key: true },
      orderBy: { key: "asc" },
      take: 200,
      ...(cursor ? { cursor: { key: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) return;
    for (const row of page) yield row.key;
    cursor = page[page.length - 1].key;
  }
}

async function migrate(): Promise<number> {
  const r2 = requireR2();
  const dryRun = args.has("--dry-run");
  const cap = maxTotalBytes();
  let used = (await r2.recountUsage()).totalBytes;
  const totals = { copied: 0, skipped: 0, failed: 0, wouldCopy: 0, bytesCopied: 0, bytesWouldCopy: 0 };
  console.log(`${dryRun ? "DRY RUN - nothing will be written. " : ""}Bucket "${r2.bucket}" holds ${formatBytes(used)} of the ${formatBytes(cap)} cap.`);

  for await (const key of storedKeys()) {
    const row = await prisma.storedFile.findUnique({ where: { key } });
    if (!row) continue;
    const data = Buffer.from(row.data);
    const sum = md5(data);
    try {
      const existing = await r2.head(key);
      if (existing && existing.size === data.length && existing.etag === sum) {
        totals.skipped++;
        logStorage("info", "storage.migrate", { key, bytes: data.length, result: "skipped", reason: "already in R2" });
        continue;
      }
      if (dryRun) {
        totals.wouldCopy++;
        totals.bytesWouldCopy += data.length;
        logStorage("info", "storage.migrate", { key, bytes: data.length, result: "would-copy" });
        continue;
      }
      const growth = data.length - (existing?.size ?? 0);
      if (used + growth > cap) {
        totals.failed++;
        logStorage("error", "storage.migrate", { key, bytes: data.length, result: "failed", reason: "would pass the storage cap", totalBytes: used, capBytes: cap });
        console.error(`Stopped: copying ${key} would pass the ${formatBytes(cap)} cap (R2_MAX_TOTAL_BYTES). Nothing was deleted.`);
        break;
      }
      await r2.putRaw(key, data, row.contentType ?? contentTypeFor(key));
      const check = await r2.head(key);
      if (!check || check.size !== data.length || check.etag !== sum) throw Object.assign(new Error("copy did not verify"), { code: "VerifyFailed" });
      used += growth;
      totals.copied++;
      totals.bytesCopied += data.length;
      logStorage("info", "storage.migrate", { key, bytes: data.length, result: "copied" });
    } catch (err) {
      totals.failed++;
      logStorage("error", "storage.migrate", { key, bytes: data.length, result: "failed", errorCode: (err as { code?: string; name?: string })?.code ?? (err as Error)?.name ?? null });
    }
  }

  const after = dryRun ? null : await r2.recountUsage();
  logStorage(totals.failed ? "error" : "info", "storage.migrate", { result: "summary", dryRun, ...totals, bucketBytes: after?.totalBytes ?? used, capBytes: cap });
  console.log(
    dryRun
      ? `Would copy ${totals.wouldCopy} file(s) (${formatBytes(totals.bytesWouldCopy)}); ${totals.skipped} already in R2; ${totals.failed} could not be checked.`
      : `Copied ${totals.copied} file(s) (${formatBytes(totals.bytesCopied)}); ${totals.skipped} already in R2; ${totals.failed} failed. Bucket now holds ${formatBytes(after!.totalBytes)} of ${formatBytes(cap)}.`
  );
  if (!dryRun && totals.failed === 0) console.log("Next: run with --purge to remove the copied files from the database.");
  return totals.failed ? 1 : 0;
}

async function purge(): Promise<number> {
  const r2 = requireR2();
  const totals = { deleted: 0, kept: 0, bytesFreed: 0 };
  for await (const key of storedKeys()) {
    const row = await prisma.storedFile.findUnique({ where: { key } });
    if (!row) continue;
    const data = Buffer.from(row.data);
    const copy = await r2.head(key).catch(() => null);
    if (!copy || copy.size !== data.length || copy.etag !== md5(data)) {
      totals.kept++;
      logStorage("warn", "storage.purge", { key, bytes: data.length, result: "kept", reason: copy ? "R2 copy differs" : "not in R2" });
      continue;
    }
    await prisma.storedFile.delete({ where: { key } });
    totals.deleted++;
    totals.bytesFreed += data.length;
    logStorage("info", "storage.purge", { key, bytes: data.length, result: "deleted" });
  }
  const remaining = await prisma.storedFile.count();
  logStorage(remaining ? "error" : "info", "storage.purge", { result: "summary", ...totals, remaining });
  console.log(`Removed ${totals.deleted} file(s) from the database (${formatBytes(totals.bytesFreed)}); kept ${totals.kept} that are not safely in R2.`);
  console.log(remaining === 0 ? "The StoredFile table is empty: no files are stored in the database." : `${remaining} file(s) are still in the database - run the migration again, then purge.`);
  return remaining ? 1 : 0;
}

function keyFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith(MEDIA_PREFIX)) return url.slice(MEDIA_PREFIX.length);
  if (/^[a-z-]+\/[^\s]+$/i.test(url)) return url; // already a bare key
  return null;
}

async function verify(): Promise<number> {
  const r2 = requireR2();
  const problems: string[] = [];

  // (a) nothing left in the database
  const inDatabase = await prisma.storedFile.count();
  if (inDatabase) problems.push(`${inDatabase} file(s) are still stored in the database (StoredFile).`);

  // (b) every file the data points at exists in R2. Each reference carries the inspection
  // (or property) it belongs to, so a missing file can be traced to a job.
  const objects = await r2.list();
  const inBucket = new Set(objects.map((o) => o.key));
  type Ref = { where: string; url: string | null; inspectionId?: string | null; propertyId?: string | null };
  const refs: Ref[] = [];
  for (const p of await prisma.findingPhoto.findMany({ select: { id: true, fileUrl: true, finding: { select: { inspectionId: true } } } }))
    refs.push({ where: `Finding photo ${p.id}`, url: p.fileUrl, inspectionId: p.finding.inspectionId });
  for (const p of await prisma.checklistResponsePhoto.findMany({ select: { id: true, fileUrl: true, checklistResponse: { select: { inspectionId: true } } } }))
    refs.push({ where: `Checklist photo ${p.id}`, url: p.fileUrl, inspectionId: p.checklistResponse.inspectionId });
  for (const p of await prisma.inspectionPhoto.findMany({ select: { id: true, fileUrl: true, inspectionId: true } }))
    refs.push({ where: `Inspection photo ${p.id}`, url: p.fileUrl, inspectionId: p.inspectionId });
  for (const s of await prisma.signature.findMany({ select: { id: true, imageUrl: true, signerType: true, inspectionId: true } }))
    refs.push({ where: `${s.signerType === "CUSTOMER" ? "Customer" : "Technician"} signature ${s.id}`, url: s.imageUrl, inspectionId: s.inspectionId });
  for (const p of await prisma.property.findMany({ where: { siteMapImageUrl: { not: null } }, select: { id: true, siteMapImageUrl: true } }))
    refs.push({ where: `Site plan of property ${p.id}`, url: p.siteMapImageUrl, propertyId: p.id });
  for (const r of await prisma.report.findMany({ select: { id: true, inspectionId: true, version: true } }))
    refs.push({ where: `Report PDF v${r.version}`, url: `reports/${r.inspectionId}/report-v${r.version}.pdf`, inspectionId: r.inspectionId });

  let checked = 0;
  const missing: Ref[] = [];
  for (const ref of refs) {
    const key = keyFromUrl(ref.url);
    if (!key) {
      problems.push(`${ref.where}: unrecognised file reference "${String(ref.url).slice(0, 80)}"`);
      continue;
    }
    checked++;
    if (!inBucket.has(key)) missing.push(ref);
  }

  // Missing files, grouped by job. Files of removed records (deleted test records, removed
  // properties) are listed for information only; the others are problems to look at.
  let notes = 0;
  if (missing.length) {
    const inspectionIds = [...new Set(missing.map((m) => m.inspectionId).filter((x): x is string => Boolean(x)))];
    const inspections = new Map(
      (
        await prisma.inspection.findMany({
          where: { id: { in: inspectionIds } },
          select: { id: true, status: true, createdAt: true, completedAt: true, deletedAt: true, customer: { select: { name: true } }, property: { select: { addressLine1: true, city: true } }, technician: { select: { firstName: true, lastName: true } } },
        })
      ).map((i) => [i.id, i])
    );
    const groups = new Map<string, Ref[]>();
    for (const m of missing) {
      const g = m.inspectionId ? `i:${m.inspectionId}` : `p:${m.propertyId ?? "?"}`;
      groups.set(g, [...(groups.get(g) ?? []), m]);
    }
    console.log(`\nFiles the data points at but that exist nowhere (not in R2, and not in the database before the move):`);
    for (const [g, list] of groups) {
      const insp = g.startsWith("i:") ? inspections.get(g.slice(2)) : undefined;
      const removed = Boolean(insp?.deletedAt);
      const label = insp
        ? `${(insp.completedAt ?? insp.createdAt).toISOString().slice(0, 10)}  ${insp.customer.name} - ${insp.property.addressLine1}, ${insp.property.city}  (${insp.status.toLowerCase()}, ${insp.technician.firstName} ${insp.technician.lastName}, inspection ${insp.id})`
        : g.startsWith("p:")
          ? `Property ${g.slice(2)}`
          : `Inspection ${g.slice(2)} (no longer in the database)`;
      console.log(`  ${removed ? "[removed record - for information] " : ""}${label}`);
      for (const m of list) console.log(`      missing: ${m.where} - ${keyFromUrl(m.url)}`);
      if (removed) notes += list.length;
      else for (const m of list) problems.push(`${m.where}: ${keyFromUrl(m.url)} is missing (${label})`);
    }
    console.log("");
  }

  // (c) the running total matches the bucket
  const bucketBytes = objects.reduce((n, o) => n + o.size, 0);
  const usage = await prisma.storageUsage.findUnique({ where: { id: "r2" } });
  const counted = Number(usage?.totalBytes ?? 0);
  if (counted !== bucketBytes || (usage?.objectCount ?? 0) !== objects.length) {
    problems.push(`Usage total says ${formatBytes(counted)} in ${usage?.objectCount ?? 0} file(s) but the bucket holds ${formatBytes(bucketBytes)} in ${objects.length} - run npm run storage:recount.`);
  }

  logStorage(problems.length ? "error" : "info", "storage.verify", {
    result: problems.length ? "problems" : "ok",
    filesInDatabase: inDatabase,
    referencesChecked: checked,
    objectsInBucket: objects.length,
    bucketBytes,
    problems: problems.length,
    missingInRemovedRecords: notes,
  });
  console.log(`Checked ${checked} file reference(s) against ${objects.length} object(s) in R2 (${formatBytes(bucketBytes)} of ${formatBytes(maxTotalBytes())}).`);
  if (problems.length) {
    console.log(`${problems.length} problem(s):`);
    for (const p of problems.slice(0, 200)) console.log(`  - ${p}`);
    if (problems.length > 200) console.log(`  ... and ${problems.length - 200} more`);
    return 1;
  }
  console.log("All good: no files in the database, every referenced file is in R2, and the usage total matches.");
  return 0;
}

async function recount(): Promise<number> {
  const r2 = requireR2();
  const u = await r2.recountUsage();
  logStorage("info", "storage.verify", { result: "recounted", bucketBytes: u.totalBytes, objectsInBucket: u.objectCount });
  console.log(`Usage reset from the bucket: ${u.objectCount} file(s), ${formatBytes(u.totalBytes)} of ${formatBytes(maxTotalBytes())}.`);
  return 0;
}

async function main() {
  let code: number;
  if (command === "migrate") code = args.has("--purge") ? await purge() : await migrate();
  else if (command === "verify") code = await verify();
  else if (command === "recount") code = await recount();
  else {
    console.error("Usage: npm run storage:migrate [-- --dry-run | -- --purge] | storage:verify | storage:recount");
    code = 1;
  }
  await prisma.$disconnect();
  process.exit(code);
}

main().catch(async (err) => {
  logStorage("error", "storage.migrate", { result: "crashed", errorCode: (err as { code?: string })?.code ?? (err as Error)?.name ?? null, message: (err as Error)?.message?.slice(0, 200) ?? null });
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
