// What the customer-facing report calls each checklist item and issue.
//
// The checklist statements the technician answers are worded as good news
// ("No unsealed entry points found", "Garage sealed and pest-free"). Printed beside
// "Needs attention" they contradict the finding, so the report never prints them.
// It uses a neutral title built from the section name ("Exterior Entry Points"),
// and lets the status and the technician's own words say what was found.

const AREA: Record<string, { name: string; letter: string }> = {
  EXTERIOR: { name: "Exterior", letter: "E" },
  FIRST_FLOOR: { name: "First Floor", letter: "F" },
  SECOND_FLOOR: { name: "Second Floor", letter: "S" },
  THIRD_FLOOR: { name: "Third Floor", letter: "T" },
  BASEMENT: { name: "Basement", letter: "B" },
  ATTIC: { name: "Attic", letter: "A" },
  CRAWLSPACE: { name: "Crawl Space", letter: "C" },
};

const titleCase = (text: string) => text.replace(/(^|[\s/(-])([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());

export function topicTitle(category: string, sectionName: string): string {
  const name = titleCase(sectionName.trim()).replace(/\//g, " & ");
  const area = AREA[category]?.name;
  // "Garage" needs no "Exterior" in front; "Basement Structure" already names its area.
  if (!area || /^garage\b/i.test(name) || name.toLowerCase().includes(area.toLowerCase())) return name;
  return `${area} ${name}`;
}

export const areaLetter = (category: string | null | undefined) => (category && AREA[category]?.letter) || "G";

// The area a hand-named site map level belongs to ("1st Floor" -> FIRST_FLOOR).
export function categoryOfLevel(levelName: string | null | undefined): string | null {
  const patterns: [string, RegExp][] = [
    ["EXTERIOR", /exterior|outside|yard/i],
    ["FIRST_FLOOR", /1st|first|main|ground/i],
    ["SECOND_FLOOR", /2nd|second/i],
    ["THIRD_FLOOR", /3rd|third/i],
    ["BASEMENT", /basement|cellar/i],
    ["ATTIC", /attic/i],
    ["CRAWLSPACE", /crawl/i],
  ];
  return patterns.find(([, re]) => re.test(levelName ?? ""))?.[0] ?? null;
}

// The app fills an issue's "Area / location" with the checklist statement. Swap that
// (and the placeholder) for the neutral title; anything the technician typed stays.
export function issueTitle(areaLocation: string, linkedTitle: string | undefined, titleByPrompt: Map<string, string>): string {
  const typed = areaLocation.trim();
  return titleByPrompt.get(typed) ?? (typed === "Checklist issue" && linkedTitle ? linkedTitle : typed);
}

export const NO_DETAILS = "Marked by the technician as needing attention. No written details were recorded.";

// "See E1 on the Site Map - Exterior and the supporting photo."
export function seeAlso(ref: string, mapTitle: string | null, photoCount: number): string | null {
  const photos = photoCount === 1 ? "the supporting photo" : "the supporting photos";
  if (mapTitle) return `See ${ref} on the ${mapTitle}${photoCount ? ` and ${photos}` : ""}.`;
  return photoCount ? `See ${photos} for ${ref}.` : null;
}
