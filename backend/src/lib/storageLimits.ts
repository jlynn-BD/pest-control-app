// Size limits for stored files.
//
//   MAX_FILE_BYTES       the largest single file that may be stored (default 1 GB).
//   R2_MAX_TOTAL_BYTES   the most the R2 bucket may hold in total (default 10 GB). R2 has
//                        no hard quota of its own, so the app enforces this one.
//
// Uploads are also held in the server's memory while they arrive, and the server has
// 512 MB, so an upload is never allowed past UPLOAD_MEMORY_LIMIT_BYTES whatever
// MAX_FILE_BYTES says. Allowing bigger uploads would need them streamed straight to
// storage instead.

const GB = 1024 ** 3;
export const UPLOAD_MEMORY_LIMIT_BYTES = 15 * 1024 * 1024;

function envBytes(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function maxFileBytes(): number {
  return envBytes("MAX_FILE_BYTES", GB);
}

export function maxTotalBytes(): number {
  return envBytes("R2_MAX_TOTAL_BYTES", 10 * GB);
}

export function uploadLimitBytes(): number {
  return Math.min(maxFileBytes(), UPLOAD_MEMORY_LIMIT_BYTES);
}

export function formatBytes(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} bytes`;
}
