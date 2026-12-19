import { renderToBuffer } from "@react-pdf/renderer";
import sharp from "sharp";
import React from "react";
import { CHECKLIST_CATEGORY_DISPLAY_ORDER, CHECKLIST_CATEGORY_LABEL, carriedIssueItemIds, fitView, parseCarriedIssues, getSiteMapLevelRank, levelPoints, roomNameAt, parseRawSketch, resolveGrid, visibleSketch, isFlaggedStatus, STATUS_PRIORITY, reportTitle } from "@pest-app/shared";
import { generateId } from "../../lib/id";
import { prisma } from "../../lib/prisma";
import { storage } from "../../lib/storage";
import { HttpError } from "../../middleware/error-handler";
import { areaLetter, categoryOfLevel, issueTitle, topicTitle } from "./reportWording";
import { reportYear, severityOf } from "./reportTheme";
import { InspectionReportDocument, ReportData, ReportImage, ReportSiteMapAnnotation, ReportSiteMapLabel, ReportSiteMapLine } from "./pdfTemplate";

const MEDIA_PREFIX = "/api/media/file/";

// Photos go into the PDF at the size it actually shows them: the picture is at most a
// little over a page wide, and a full-size phone photo costs the server roughly twelve
// times its own size in memory while the PDF is built, which is how a report with many
// photos used to run the server out of memory. So each photo is shrunk (and re-saved as
// a JPEG) first. Small pictures, signatures and the site-map image are left alone.
const PDF_PHOTO_MAX_EDGE = 1100;
const PDF_PHOTO_SKIP_BELOW_BYTES = 120 * 1024;

// Loads a stored image for the PDF. A file that's gone (or can't be read as
// PNG/JPEG) is skipped instead of failing the whole report.
async function loadReportImage(fileUrl: string, opts: { shrink?: boolean } = {}): Promise<ReportImage | null> {
  const key = fileUrl.startsWith(MEDIA_PREFIX) ? fileUrl.slice(MEDIA_PREFIX.length) : fileUrl;
  const file = await storage.read(key);
  if (!file) return null;
  const isPng = file.data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const isJpg = file.data.subarray(0, 2).equals(Buffer.from([0xff, 0xd8]));
  if (!isPng && !isJpg) return null;
  if (opts.shrink && file.data.length > PDF_PHOTO_SKIP_BELOW_BYTES) {
    try {
      const data = await sharp(file.data, { failOn: "none" })
        .rotate()
        .resize({ width: PDF_PHOTO_MAX_EDGE, height: PDF_PHOTO_MAX_EDGE, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 72 })
        .toBuffer();
      return { data, format: "jpg" };
    } catch {
      // can't be shrunk: use it as it is
    }
  }
  return { data: file.data, format: isPng ? "png" : "jpg" };
}

// A list of stored photos, one at a time (loading them all at once held every full-size
// copy in memory together), skipping any that are missing or unreadable.
async function loadPhotos(urls: string[]): Promise<ReportImage[]> {
  const out: ReportImage[] = [];
  for (const url of urls) {
    const img = await loadReportImage(url, { shrink: true });
    if (img) out.push(img);
  }
  return out;
}

function toReportRecommendation(r: { title: string; description: string | null; priority: string; status: string; deadline: Date | null }) {
  return {
    title: r.title,
    description: r.description,
    priority: r.priority,
    status: r.status,
    deadline: r.deadline?.toISOString() ?? null,
  };
}

const PRIORITY_ORDER: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export async function buildReportData(inspectionId: string): Promise<ReportData> {
  const inspection = await prisma.inspection.findFirst({
    where: { id: inspectionId, deletedAt: null },
    include: {
      property: true,
      customer: true,
      technician: true,
      findings: { where: { deletedAt: null }, include: { photos: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      recommendations: { where: { deletedAt: null } },
      signatures: true,
      followUpsFrom: { orderBy: { createdAt: "desc" }, take: 1 },
      checklistResponses: {
        where: { deletedAt: null },
        include: { templateItem: { include: { section: true } }, photos: { orderBy: { sortOrder: "asc" } } },
      },
      sectionSkips: { include: { technician: true } },
      photos: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!inspection) throw new HttpError(404, "Inspection not found");

  // The neutral title for every checklist item: the report never prints the statement
  // itself (see reportWording.ts).
  const templateItems = await prisma.templateItem.findMany({ include: { section: true } });
  const titleByPrompt = new Map(templateItems.map((i) => [i.prompt.trim(), topicTitle(i.section.category, i.section.name)]));
  const titleOf = (r: (typeof inspection.checklistResponses)[number]) => topicTitle(r.templateItem.section.category, r.templateItem.section.name);

  const levels = inspection.property.siteMapSketch ? visibleSketch(parseRawSketch(inspection.property.siteMapSketch)).levels : [];

  // The rating an item is reported with: what the technician picked, raised to Needs
  // Attention by a High or Critical issue. An item with an issue is never "Satisfactory".
  const ratingOf = (r: (typeof inspection.checklistResponses)[number]) => {
    const issues = inspection.findings.filter((f) => f.checklistResponseId === r.id);
    if (r.status === "NEEDS_ATTENTION" || issues.some((f) => f.severity === "HIGH" || f.severity === "CRITICAL")) return "NEEDS_ATTENTION";
    if (r.status === "MEDIUM") return "MEDIUM";
    return issues.length > 0 ? "NEEDS_ATTENTION" : r.status;
  };
  // The checklist's own order, for items with the same rating.
  const templateOrder = (r: (typeof inspection.checklistResponses)[number]) => [r.templateItem.section.sortOrder, r.templateItem.sortOrder];

  // Issues in report order: by area, then most urgent first, then checklist order.
  const sortKey = (f: (typeof inspection.findings)[number]) => {
    const response = inspection.checklistResponses.find((r) => r.id === f.checklistResponseId);
    const category = response?.templateItem.section.category ?? categoryOfLevel(levels.find((l) => l.id === f.siteMapLevel)?.name);
    const area = category ? CHECKLIST_CATEGORY_DISPLAY_ORDER.indexOf(category as (typeof CHECKLIST_CATEGORY_DISPLAY_ORDER)[number]) : -1;
    const urgency = severityOf(f.severity).rank;
    const priority = response ? STATUS_PRIORITY[ratingOf(response)] : urgency <= 1 ? 0 : 1;
    const [section, item] = response ? templateOrder(response) : [Number.MAX_SAFE_INTEGER, 0];
    return [area < 0 ? CHECKLIST_CATEGORY_DISPLAY_ORDER.length : area, priority, section, item, urgency];
  };
  // Stable sort: issues that tie stay in the order they were found.
  const findings = inspection.findings
    .map((f) => ({ f, key: sortKey(f) }))
    .sort((a, b) => compareKeys(a.key, b.key))
    .map((x) => x.f);

  // Every issue gets a reference (E1, E2, B1...) that ties together the checklist, the
  // site map, the findings list and the photos. Numbered by area, in report order.
  const counts = new Map<string, number>();
  const issueInfo = new Map<string, { ref: string; title: string; mapTitle: string | null; room: string | null }>();
  for (const f of findings) {
    const response = inspection.checklistResponses.find((r) => r.id === f.checklistResponseId);
    const level = levels.find((l) => l.id === f.siteMapLevel);
    const letter = areaLetter(response?.templateItem.section.category ?? categoryOfLevel(level?.name));
    counts.set(letter, (counts.get(letter) ?? 0) + 1);
    const onMap = f.floorPlanX != null && f.floorPlanY != null && f.siteMapArrowStartX != null && f.siteMapArrowStartY != null;
    // The room the issue's X is in, on a drawn floor plan.
    const room = onMap && level && !inspection.property.siteMapImageUrl ? roomNameAt(level.annotations, { x: f.floorPlanX!, y: f.floorPlanY! }) : null;
    const mapTitle = !onMap ? null : inspection.property.siteMapImageUrl ? "Site Map" : level ? `Site Map — ${level.name}${room ? ` (${room})` : ""}` : null;
    // Not said twice when the technician also typed the room as the location.
    const repeated = Boolean(room) && f.locationDetail?.trim().toLowerCase() === room!.toLowerCase();
    issueInfo.set(f.id, { ref: `${letter}${counts.get(letter)}`, title: issueTitle(f.areaLocation, response && titleOf(response), titleByPrompt), mapTitle, room: repeated ? null : room });
  }

  // Follow-up inspection: what the earlier inspection found, to say which issues remain.
  const carried = parseCarriedIssues(inspection.carriedIssues);
  const carriedItemIds = new Set(carried ? carriedIssueItemIds(carried) : []);
  const resolvedList: string[] = [];
  let stillPresent = 0;
  // Each finding's pictures, loaded once: the same images are shown under the checklist
  // item the issue belongs to AND in the findings list, and are one entry in the gallery.
  const findingPhotos = new Map<string, ReportImage[]>();
  for (const f of inspection.findings) {
    findingPhotos.set(f.id, await loadPhotos(f.photos.map((p) => p.fileUrl)));
  }
  const checklistByCategory = new Map<
    string,
    {
      title: string;
      status: string;
      notes: string | null;
      photoPaths: ReportImage[];
      issues: { ref: string; description: string | null; mapTitle: string | null; photoPaths: ReportImage[] }[];
      carried?: "STILL_PRESENT" | "RESOLVED";
    }[]
  >();
  const responses = [...inspection.checklistResponses].sort((a, b) => compareKeys([STATUS_PRIORITY[ratingOf(a)] ?? 9, ...templateOrder(a)], [STATUS_PRIORITY[ratingOf(b)] ?? 9, ...templateOrder(b)]));
  for (const r of responses) {
    const category = r.templateItem.section.category;
    const items = checklistByCategory.get(category) ?? [];
    // The pictures taken on this checklist item, shown under its answer.
    const photoPaths = await loadPhotos(r.photos.map((p) => p.fileUrl));
    let carriedState: "STILL_PRESENT" | "RESOLVED" | undefined;
    if (carriedItemIds.has(r.templateItemId)) {
      if (isFlaggedStatus(r.status)) {
        carriedState = "STILL_PRESENT";
        stillPresent += 1;
      } else if (r.status === "SATISFACTORY") {
        carriedState = "RESOLVED";
        resolvedList.push(titleOf(r));
      }
    }
    // The issues written up on this item (each with its own description and pictures).
    const issues = findings
      .filter((f) => f.checklistResponseId === r.id)
      .map((f) => ({ ref: issueInfo.get(f.id)!.ref, description: f.description, mapTitle: issueInfo.get(f.id)!.mapTitle, photoPaths: findingPhotos.get(f.id) ?? [] }));
    const status = ratingOf(r);
    items.push({ title: titleOf(r), status, notes: r.notes, photoPaths, issues, ...(carriedState ? { carried: carriedState } : {}) });
    checklistByCategory.set(category, items);
  }
  const checklistSections = CHECKLIST_CATEGORY_DISPLAY_ORDER.filter((c) => checklistByCategory.has(c)).map((category) => ({
    category,
    items: checklistByCategory.get(category)!,
  }));

  const placedFindings = inspection.findings.filter(
    (f) => f.floorPlanX != null && f.floorPlanY != null && f.siteMapArrowStartX != null && f.siteMapArrowStartY != null
  );
  const toArrow = (f: (typeof placedFindings)[number]) => ({
    startX: f.siteMapArrowStartX!,
    startY: f.siteMapArrowStartY!,
    endX: f.floorPlanX!,
    endY: f.floorPlanY!,
    label: issueInfo.get(f.id)!.ref,
    // (Read from the plan itself, so it shows here even when the location text repeats it.)
    room: inspection.property.siteMapImageUrl ? null : roomNameAt(levels.find((l) => l.id === f.siteMapLevel)?.annotations ?? [], { x: f.floorPlanX!, y: f.floorPlanY! }),
    severity: f.severity,
  });

  // Photo mode (one flat uploaded image) and grid/sketch mode (technician-
  // drawn, split into levels since a flat drawing can't show a multi-story
  // structure) are mutually exclusive per property - see SiteMapScreen.
  let siteMapPanels: ReportData["siteMapPanels"] = [];
  if (inspection.property.siteMapImageUrl) {
    siteMapPanels = [
      {
        title: "Site Map",
        imagePath: await loadReportImage(inspection.property.siteMapImageUrl),
        lines: [],
        labels: [],
        annotations: [],
        arrows: placedFindings.map(toArrow),
      },
    ];
  } else if (inspection.property.siteMapSketch) {
    // parseRawSketch tolerates old/malformed JSON (renders no map rather than
    // failing the report); visibleSketch drops deleted-element tombstones.
    const sketch = visibleSketch(parseRawSketch(inspection.property.siteMapSketch));
    siteMapPanels = [...sketch.levels]
      .sort((a, b) => {
        const rankDiff = getSiteMapLevelRank(a.name) - getSiteMapLevelRank(b.name);
        return rankDiff !== 0 ? rankDiff : a.sortOrder - b.sortOrder;
      })
      .map((level) => {
        const arrows = placedFindings.filter((f) => f.siteMapLevel === level.id).map(toArrow);
        return {
          title: `Site Map — ${level.name}`,
          imagePath: null,
          lines: level.lines as ReportSiteMapLine[],
          labels: level.labels as ReportSiteMapLabel[],
          // Sketches saved before annotations existed just have none.
          annotations: (level.annotations ?? []) as ReportSiteMapAnnotation[],
          grid: resolveGrid(level.grid),
          // The sheet has no edge: show everything drawn, even past the original square.
          view: fitView([...levelPoints(level), ...arrows.flatMap((a) => [{ x: a.startX, y: a.startY }, { x: a.endX, y: a.endY }])]),
          arrows,
        };
      })
      .filter((panel) => panel.lines.length > 0 || panel.labels.length > 0 || panel.annotations.length > 0 || panel.arrows.length > 0);
  }

  const standaloneStill = new Set((carried?.standalone ?? []).map((x) => x.newFindingId).filter((id): id is string => Boolean(id)));
  const stillItemResponseIds = new Set(
    inspection.checklistResponses.filter((r) => carriedItemIds.has(r.templateItemId) && isFlaggedStatus(r.status)).map((r) => r.id)
  );
  const isCarriedFinding = (f: { id: string; checklistResponseId: string | null }) =>
    standaloneStill.has(f.id) || (f.checklistResponseId !== null && stillItemResponseIds.has(f.checklistResponseId));
  for (const x of carried?.standalone ?? []) {
    if (x.decision === "STILL_PRESENT") stillPresent += 1;
    else if (x.decision === "RESOLVED") resolvedList.push(`${titleByPrompt.get(x.areaLocation.trim()) ?? x.areaLocation}${x.description ? ` - ${x.description}` : ""}`);
  }

  const report: ReportData = {
    inspectionId: inspection.id,
    title: reportTitle(inspection.customer, reportYear(inspection)),
    customerName: inspection.customer.name,
    customerEmail: inspection.customer.email,
    customerPhone: inspection.customer.phone,
    serviceAddress: {
      street: [inspection.property.addressLine1, inspection.property.addressLine2].filter(Boolean).join(", "),
      city: inspection.property.city,
      state: inspection.property.state,
      postalCode: inspection.property.postalCode,
    },
    billingAddress: inspection.customer.billingAddressLine1
      ? {
          street: [inspection.customer.billingAddressLine1, inspection.customer.billingAddressLine2].filter(Boolean).join(", "),
          city: inspection.customer.city ?? "",
          state: inspection.customer.state ?? "",
          postalCode: inspection.customer.postalCode ?? "",
        }
      : null,
    squareFootage: inspection.property.squareFootage,
    propertyAddress: `${inspection.property.addressLine1}, ${inspection.property.city}, ${inspection.property.state} ${inspection.property.postalCode}`,
    technicianName: `${inspection.technician.firstName} ${inspection.technician.lastName}`,
    status: inspection.status,
    startedAt: inspection.startedAt?.toISOString() ?? null,
    completedAt: inspection.completedAt?.toISOString() ?? null,
    generalNotes: inspection.generalNotes,
    generatedAt: new Date().toISOString(),
    followUpDate: inspection.followUpsFrom[0]?.scheduledDate?.toISOString() ?? null,
    siteMapPanels,
    // Pictures of why an area couldn't be inspected go with that area below, not here.
    propertyPhotos: await loadPhotos(inspection.photos.filter((p) => !p.sectionCategory).map((p) => p.fileUrl)),
    checklistSections,
    skippedSections: await Promise.all(
      inspection.sectionSkips.map(async (s) => ({
        category: s.category,
        technicianName: `${s.technician.firstName} ${s.technician.lastName}`,
        initials: s.initials,
        confirmedAt: s.confirmedAt.toISOString(),
        kind: s.kind,
        reason: s.reason,
        photoPaths:
          s.kind === "NOT_ACCESSIBLE"
            ? await loadPhotos(inspection.photos.filter((p) => p.sectionCategory === s.category).map((p) => p.fileUrl))
            : [],
      }))
    ),
    findings: await Promise.all(findings.map(async (f) => {
      const rec = inspection.recommendations.find((r) => r.findingId === f.id);
      return {
        ref: issueInfo.get(f.id)!.ref,
        areaLocation: issueInfo.get(f.id)!.title,
        room: issueInfo.get(f.id)!.room,
        locationDetail: f.locationDetail,
        severity: f.severity,
        description: f.description,
        photoPaths: findingPhotos.get(f.id) ?? [],
        recommendation: rec ? toReportRecommendation(rec) : null,
        ...(isCarriedFinding(f) ? { carried: true } : {}),
      };
    })),
    standaloneRecommendations: inspection.recommendations
      .filter((r) => !r.findingId || !inspection.findings.some((f) => f.id === r.findingId))
      .sort((a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9))
      .map((r) => toReportRecommendation({ ...r, title: titleByPrompt.get(r.title.trim()) ?? r.title })),
    signatures: await Promise.all(inspection.signatures.map(async (s) => ({
      signerType: s.signerType,
      signerName: s.signerName,
      signedAt: s.signedAt.toISOString(),
      imagePath: await loadReportImage(s.imageUrl),
    }))),
    gallery: [],
    previousInspection: carried ? { date: carried.sourceDate, stillPresent, resolved: resolvedList.length, resolvedList } : null,
  };

  // Number every photo in the order it appears in the report and list them for
  // the Photo Gallery at the end: tapping a thumbnail jumps to its large copy
  // there (and back) without leaving the PDF.
  const tag = (img: ReportImage, caption: string) => {
    img.id = `photo-${report.gallery.length + 1}`;
    img.caption = caption;
    report.gallery.push(img);
  };
  report.propertyPhotos.forEach((img) => tag(img, "Property photo"));
  report.checklistSections.forEach((section) =>
    section.items.forEach((item) => {
      const where = item.title;
      item.photoPaths.forEach((img) => tag(img, where));
      (item.issues ?? []).forEach((issue) => issue.photoPaths.forEach((img) => tag(img, `${issue.ref} · ${where}`)));
    })
  );
  report.skippedSections.forEach((s) => (s.photoPaths ?? []).forEach((img) => tag(img, `${CHECKLIST_CATEGORY_LABEL[s.category] ?? s.category}: not accessible`)));
  // Pictures already placed under their checklist item keep that gallery entry.
  report.findings.forEach((f) => f.photoPaths.forEach((img) => (img.id ? undefined : tag(img, `${f.ref} · ${f.areaLocation}${f.room ? ` — ${f.room}` : ""}${f.locationDetail ? ` — ${f.locationDetail}` : ""}`))));
  return report;
}

// Builds the PDF for a completed, signed inspection, stores it as the next
// version and records it. Used by the Generate / Regenerate button and by the
// automatic email to the customer.
// The PDF engine cannot build two documents at the same moment (it fails with a
// "Expected null or instance of Config" error). Completing an inspection starts one
// in the background for the customer email, so someone pressing "Generate report"
// right then used to hit that. Builds now take their turn.
let reportQueue: Promise<unknown> = Promise.resolve();
export function generateReportFor(inspectionId: string, generatedByUserId: string) {
  const run = reportQueue.then(() => generateReportNow(inspectionId, generatedByUserId));
  reportQueue = run.catch(() => undefined);
  return run;
}

async function generateReportNow(inspectionId: string, generatedByUserId: string) {
  const inspection = await prisma.inspection.findFirst({
    where: { id: inspectionId, deletedAt: null },
    include: { signatures: true, report: true },
  });
  if (!inspection) throw new HttpError(404, "Inspection not found");
  if (inspection.status !== "COMPLETED") throw new HttpError(400, "Inspection must be completed before generating a report");
  if (inspection.signatures.length === 0) throw new HttpError(400, "At least one signature is required before generating a report");

  const data = await buildReportData(inspection.id);
  // renderToBuffer's typing wants a literal <Document> element; our
  // wrapper component always renders exactly one, so this cast is safe
  // (see the @ts-nocheck note in pdfTemplate.tsx for the underlying
  // duplicate @types/react cause).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const buffer = await renderToBuffer(React.createElement(InspectionReportDocument, { data }) as any);

  const version = (inspection.report?.version ?? 0) + 1;
  const key = `reports/${inspection.id}/report-v${version}.pdf`;
  await storage.save(buffer, key);

  const reportId = inspection.report?.id ?? generateId();
  const downloadUrl = `/api/reports/${reportId}/download`;
  const report = await prisma.report.upsert({
    where: { inspectionId: inspection.id },
    create: {
      id: reportId,
      inspectionId: inspection.id,
      pdfUrl: downloadUrl,
      generatedByUserId,
      followUpDate: data.followUpDate ? new Date(data.followUpDate) : null,
      version,
    },
    update: {
      generatedAt: new Date(),
      generatedByUserId,
      followUpDate: data.followUpDate ? new Date(data.followUpDate) : null,
      version,
    },
  });
  // Only the newest version is kept. Every earlier one sat in the database for good
  // (a photo-heavy report is 5-15 MB), which only ever grew it.
  await storage.deletePrefix(`reports/${inspection.id}/report-v`, { except: key }).catch(() => undefined);
  return { report, buffer, data };
}
