import { prisma } from "./prisma";
import { generateId } from "./id";
import { currentContext } from "./requestContext";

// Every file operation is logged as one JSON line (Render's Logs show them; search
// "storage." to follow what happened). Lines carry the key, size, outcome, timing and
// who/which request - never file contents, secrets, keys or tokens.
//
// Events: storage.save, storage.read, storage.read_fallback, storage.read_denied,
// storage.delete, storage.reject_size, storage.reject_quota, storage.quota_warning,
// storage.migrate, storage.purge, storage.verify.
export type StorageLevel = "info" | "warn" | "error";

export function logStorage(level: StorageLevel, event: string, fields: Record<string, unknown>): void {
  const ctx = currentContext();
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    event,
    ...fields,
    userId: ctx?.userId ?? null,
    role: ctx?.role ?? null,
    requestId: ctx?.requestId ?? null,
  });
  // eslint-disable-next-line no-console
  if (level === "error") console.error(line);
  // eslint-disable-next-line no-console
  else if (level === "warn") console.warn(line);
  // eslint-disable-next-line no-console
  else console.log(line);
}

// Rejections and storage warnings also go into the activity log, so admins see them in
// the app (Settings -> Activity log) without reading server logs. Best-effort.
export async function recordStorageActivity(action: string, summary: string, details: Record<string, unknown>): Promise<void> {
  const ctx = currentContext();
  const key = typeof details.key === "string" ? details.key : null;
  try {
    await prisma.activityLog.create({
      data: {
        id: generateId(),
        actorId: ctx?.userId ?? null,
        actorName: ctx?.name || "System",
        actorRole: ctx?.role ?? null,
        action,
        entityType: "StoredFile",
        entityId: key,
        entityLabel: key,
        summary: summary.slice(0, 500),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        details: details as any,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
      },
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("AUDIT WRITE FAILED", action, err instanceof Error ? err.message : err);
  }
}
