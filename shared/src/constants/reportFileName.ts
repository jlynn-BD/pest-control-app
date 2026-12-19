// What every inspection report PDF is called: "Inspection Report – Smith – 2026".

const SUFFIX = /^(jr|sr|ii|iii|iv|v|md|phd)\.?$/i;
// Words that belong to the surname that follows them: "Van Dyke", "dela Cruz".
const PARTICLE = /^(da|de|del|dela|den|der|di|du|la|le|san|santa|st\.?|van|von)$/i;

function lastName(fullName: string): string {
  // "Jane Doe (rental)" -> "Jane Doe"; "John Smith, Jr." -> "John Smith".
  const parts = fullName.replace(/\([^)]*\)/g, " ").split(",").map((p) => p.trim()).filter((p) => p && !SUFFIX.test(p));
  // "Smith, John" is written surname first.
  if (parts.length > 1) return parts[0];
  const words = (parts[0] ?? "").split(/\s+/).filter((w) => /[^\d\W]|[^\x00-\x7f]/.test(w) && !SUFFIX.test(w));
  if (words.length === 0) return fullName.trim();
  let start = words.length - 1;
  while (start > 1 && PARTICLE.test(words[start - 1])) start--;
  return words.slice(start).join(" ");
}

// A business has no last name, so a commercial customer's whole name is used.
export function reportTitle(customer: { name: string; type?: string | null }, year: number): string {
  const name = customer.type === "COMMERCIAL" ? customer.name : lastName(customer.name);
  // Characters a file name can't hold.
  const safe = name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return ["Inspection Report", safe, String(year)].filter(Boolean).join(" \u2013 ");
}
