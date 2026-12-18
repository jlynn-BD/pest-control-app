// @ts-nocheck -- npm workspace hoisting resolves two different copies of
// @types/react (backend's own 18.x nested next to the mobile-driven 19.x at
// the workspace root), so @react-pdf/renderer's JSX components structurally
// conflict across the two copies at the type level only. Runtime is
// unaffected (this file runs through tsx, which strips types without
// checking); ReportData below stays fully typed and is what callers rely on.
import { Document, Image, Line, Link, Page, Polygon, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import React from "react";
import { CHECKLIST_CATEGORY_LABEL, captionOffset, formatFeet, isFlaggedStatus, gridFeet, resolveGrid, symbolDrawing } from "@pest-app/shared";
import { BRAND, registerBrandFonts } from "../../lib/pdfBrand";
import { CoverPage, SummaryPage, WelcomePage } from "./reportIntro";
import { PageFrame, frameStyles } from "./reportFrame";
import { NO_DETAILS, seeAlso } from "./reportWording";
import { calendarDate, dateTime, longDate, severityOf } from "./reportTheme";

registerBrandFonts();

const styles = StyleSheet.create({
  section: { marginTop: 16 },
  sectionTitle: { fontSize: 13, fontFamily: "Barlow", fontWeight: 700, color: "#FFFFFF", backgroundColor: BRAND.navy, borderLeftWidth: 5, borderLeftColor: BRAND.orange, borderRadius: 3, paddingVertical: 6, paddingHorizontal: 10, marginBottom: 8 },
  card: { borderWidth: 1, borderColor: "#D9E3F0", borderRadius: 6, padding: 10, marginBottom: 8 },
  cardHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { fontSize: 12, fontFamily: "Barlow", fontWeight: 700, color: BRAND.navy },
  cardMeta: { fontSize: 9, color: "#51668A", marginTop: 2 },
  cardBody: { fontSize: 9.5, marginTop: 4 },
  severityHigh: { color: "#C0392B", fontWeight: 700 },
  severityMedium: { color: "#A85400", fontWeight: 700 },
  severityLow: { color: "#007A66", fontWeight: 700 },
  areaBlock: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#E6EDF7" },
  areaTitle: { fontSize: 9.5, fontWeight: 700 },
  areaReason: { fontSize: 9, color: "#2C4068", marginTop: 3 },
  checklistRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    borderBottomWidth: 1,
    borderBottomColor: "#EAF0F8",
    paddingVertical: 4,
  },
  checklistPrompt: { fontSize: 9.5, flexGrow: 1, flexBasis: "60%", paddingRight: 8 },
  // One checklist answer: the question on the left, the status in its own
  // fixed column on the right, and any note on its own line underneath.
  // (They used to share one wrapping row, so a note was squeezed in beside
  // the status and printed right up against it, e.g. "NEEDS ATTENTIONGaps near plumbing".)
  checklistItem: { borderBottomWidth: 1, borderBottomColor: "#EAF0F8", paddingVertical: 4 },
  checklistLine: { flexDirection: "row", alignItems: "flex-start" },
  checklistQuestion: { fontSize: 9.5, flex: 1, paddingRight: 12 },
  checklistFlagged: { fontWeight: 700 },
  seeAlso: { fontSize: 8, color: "#51668A", marginTop: 2, marginLeft: 14 },
  checklistStatus: { width: 96, fontSize: 7.5, fontWeight: 700, textAlign: "center", borderRadius: 7, paddingVertical: 2 },
  checklistNotes: { fontSize: 9, color: "#2C4068", marginTop: 3, marginLeft: 6, paddingLeft: 6, borderLeftWidth: 2, borderLeftColor: "#D9E3F0" },
  // Fixed at 540x540pt (7.5in x 7.5in at 72pt/in) to match a real printed
  // quad-ruled sketch page, not stretched to fill the column - see
  // gridLines() below for the 13.5pt minor / 67.5pt major square spacing.
  siteMapBox: { width: 540, height: 540, position: "relative", borderWidth: 1, borderColor: "#D9E3F0", borderRadius: 4, overflow: "hidden", backgroundColor: "#FFFFFF" },
  siteMapImage: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%", objectFit: "cover" },
  siteMapLabel: {
    position: "absolute",
    width: 24,
    textAlign: "center",
    fontSize: 8.5,
    fontWeight: 700,
    backgroundColor: "rgba(255,255,255,0.9)",
    borderRadius: 3,
    borderWidth: 1,
    padding: 2,
  },
  // A length (wall or dimension line) printed beside its line.
  siteMapLength: {
    position: "absolute",
    fontSize: 7.5,
    fontWeight: 700,
    backgroundColor: "rgba(255,255,255,0.93)",
    borderRadius: 6,
    paddingVertical: 1,
    paddingHorizontal: 4,
    borderWidth: 0.75,
  },
  siteMapShapeCaption: {
    position: "absolute",
    fontSize: 8,
    fontWeight: 700,
    color: "#002255",
    backgroundColor: "rgba(255,255,255,0.9)",
    borderRadius: 2,
    paddingVertical: 1,
    paddingHorizontal: 3,
  },
  siteMapStructureLabel: {
    position: "absolute",
    fontSize: 8,
    fontWeight: 700,
    color: "#007A66",
    backgroundColor: "#E6F1FF",
    borderRadius: 3,
    borderWidth: 1,
    borderColor: "#007A66",
    paddingVertical: 1,
    paddingHorizontal: 4,
  },
  photoRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  // "cover" crops a photo to the square instead of squashing it out of shape.
  photo: { width: 90, height: 90, borderRadius: 4, objectFit: "cover" },
  // The Photo Gallery: each photo large enough to inspect, two to a page.
  galleryItem: { marginBottom: 10, borderBottomWidth: 1, borderBottomColor: "#EAF0F8", paddingBottom: 6 },
  galleryLast: { marginBottom: 0, borderBottomWidth: 0, paddingBottom: 0 },
  galleryCaption: { fontSize: 10, color: "#2C4068", marginBottom: 4 },
  galleryPhoto: { width: "100%", maxHeight: 255, objectFit: "contain", backgroundColor: "#F3F7FC", borderRadius: 4 },
  galleryBack: { fontSize: 9, color: "#B35A00", marginTop: 4 },
  signatureRow: { flexDirection: "row", gap: 24, marginTop: 8 },
  signatureBlock: { flex: 1 },
  signatureImage: { width: 180, height: 70, borderWidth: 1, borderColor: "#D9E3F0", objectFit: "contain" },
  signatureLabel: { fontSize: 9, marginTop: 4, fontWeight: 700 },
  signatureMeta: { fontSize: 8, color: "#51668A" },
});

function severityStyle(severity: string) {
  if (severity === "CRITICAL" || severity === "HIGH") return styles.severityHigh;
  if (severity === "MEDIUM") return styles.severityMedium;
  return styles.severityLow;
}

// "IN_PROGRESS" -> "In progress"
const plain = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");

const CHECKLIST_STATUS: Record<string, { label: string; color: string; backgroundColor: string }> = {
  SATISFACTORY: { label: "SATISFACTORY", color: "#006352", backgroundColor: "#E0F3EE" },
  MEDIUM: { label: "MEDIUM", color: "#8F4700", backgroundColor: "#FFF0DC" },
  NEEDS_ATTENTION: { label: "NEEDS ATTENTION", color: "#B03024", backgroundColor: "#FBE3E1" },
  NOT_APPLICABLE: { label: "NOT APPLICABLE", color: "#51668A", backgroundColor: "#EEF2F8" },
};
const checklistStatus = (status: string) => CHECKLIST_STATUS[status] ?? { label: status.replace(/_/g, " "), color: "#51668A", backgroundColor: "#EEF2F8" };


const SEVERITY_ARROW_COLOR: Record<string, string> = {
  LOW: "#007A66",
  MEDIUM: "#A85400",
  HIGH: "#C0392B",
  CRITICAL: "#C0392B",
};

// Same construction as the mobile ArrowCanvas's arrowHeadPoints, but
// operating directly in the site map's normalized 0-1 coordinate space
// (matches the Svg's viewBox below) instead of on-screen pixels.
function arrowHeadPoints(start: { x: number; y: number }, end: { x: number; y: number }, size = 0.02): string {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const spread = Math.PI / 7;
  const p2 = { x: end.x - size * Math.cos(angle - spread), y: end.y - size * Math.sin(angle - spread) };
  const p3 = { x: end.x - size * Math.cos(angle + spread), y: end.y - size * Math.sin(angle + spread) };
  return `${end.x},${end.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`;
}

// Graph-paper background for properties with no uploaded photo, so a
// freehand structure sketch (walls drawn straight in the app) still reads
// as a deliberate diagram rather than lines floating on blank white.
//
// Matches a real printed quad-ruled sketch page: the siteMapBox is a fixed
// 540x540pt (7.5in x 7.5in). Minor squares are 13.5pt (3/16in) - 40 per
// side - with every 5th line drawn heavier to form 67.5pt (15/16in, ~0.94in)
// major squares, 8 per side. Lines are computed here in the same 0-1
// normalized space as everything else in the Svg (viewBox="0 0 1 1"), so
// 1/40 and 1/8 stand in for 13.5pt and 67.5pt respectively.
const GRID_MINOR_DIVISIONS = 40;
const GRID_MAJOR_EVERY = 5; // every 5th minor line is a major line (40/5 = 8 major squares/side)

// `grid` is the level's own grid (square size and shift) - the standard one
// when it never changed it. Every 5th line is heavier, counted from the grid's
// own origin.
function gridLines(grid = resolveGrid(null)): { minor: { x1: number; y1: number; x2: number; y2: number }[]; major: { x1: number; y1: number; x2: number; y2: number }[] } {
  const minor: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const major: { x1: number; y1: number; x2: number; y2: number }[] = [];
  // The grid has no edge: lines are laid out across the whole page whatever
  // the grid's origin, and thinned out when the squares get tiny.
  const isMajor = (i: number) => ((i % GRID_MAJOR_EVERY) + GRID_MAJOR_EVERY) % GRID_MAJOR_EVERY === 0;
  const cellPt = grid.cell * 540;
  const drawMinor = cellPt >= 3;
  const drawMajor = cellPt * GRID_MAJOR_EVERY >= 4;
  for (let i = Math.ceil(-grid.ox / grid.cell - 1e-9), n = 0; grid.ox + i * grid.cell < 1 - 1e-6 && n < 400; i++, n++) {
    const t = grid.ox + i * grid.cell;
    if (t <= 1e-6) continue;
    if (isMajor(i) ? drawMajor : drawMinor) (isMajor(i) ? major : minor).push({ x1: t, y1: 0, x2: t, y2: 1 });
  }
  for (let i = Math.ceil(-grid.oy / grid.cell - 1e-9), n = 0; grid.oy + i * grid.cell < 1 - 1e-6 && n < 400; i++, n++) {
    const t = grid.oy + i * grid.cell;
    if (t <= 1e-6) continue;
    if (isMajor(i) ? drawMajor : drawMinor) (isMajor(i) ? major : minor).push({ x1: 0, y1: t, x2: 1, y2: t });
  }
  return { minor, major };
}

// Where a length tag goes (box is a fixed 540pt square): beside the middle of
// the line, on its upper side, kept on the page. Returns null for lines too
// short to label.
function lengthTagPosition(x1: number, y1: number, x2: number, y2: number, text: string): { left: number; top: number } | null {
  const BOX = 540;
  const px1 = x1 * BOX;
  const py1 = y1 * BOX;
  const px2 = x2 * BOX;
  const py2 = y2 * BOX;
  const len = Math.hypot(px2 - px1, py2 - py1);
  if (len < 28) return null;
  let nx = -(py2 - py1) / len;
  let ny = (px2 - px1) / len;
  if (ny > 0 || (ny === 0 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const w = text.length * 4.6 + 10;
  // Far enough to the side that the tag clears the line, whichever way it runs.
  const d = 4 + (w / 2) * Math.abs(nx) + 7 * Math.abs(ny);
  const cx = (px1 + px2) / 2 + nx * d;
  const cy = (py1 + py2) / 2 + ny * d;
  return { left: Math.min(Math.max(cx - w / 2, 2), BOX - w - 2), top: Math.min(Math.max(cy - 6, 2), BOX - 16) };
}

export interface ReportChecklistItem {
  // Neutral title ("Exterior Entry Points"), never the checklist statement.
  title: string;
  status: string;
  notes: string | null;
  // Pictures taken on this checklist item.
  photoPaths: ReportImage[];
  // Issues written up on this item (the inspector's description, where it is on
  // the site map, and its pictures).
  issues?: { ref: string; description: string | null; mapTitle: string | null; photoPaths: ReportImage[] }[];
  // Follow-up inspection: this item had an issue last time - is it still there?
  carried?: "STILL_PRESENT" | "RESOLVED";
}

export interface ReportChecklistSection {
  category: string;
  items: ReportChecklistItem[];
}

export interface ReportSiteMapArrow {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  label: string;
  severity: string;
}

export interface ReportSiteMapLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ReportSiteMapLabel {
  x: number;
  y: number;
  text: string;
}

export interface ReportSiteMapAnnotation {
  type: "x" | "arrow" | "rect" | "measure";
  color: string;
  x1: number;
  y1: number;
  x2?: number;
  y2?: number;
  // The name given to a shape ("Kitchen", "Bathroom"), printed on it.
  label?: string;
  labelDx?: number;
  labelDy?: number;
  symbol?: string;
  rotation?: number;
}

// One per level in sketch mode ("Site Map — Exterior", "Site Map — 1st
// Floor", ...), or a single panel titled "Site Map" in photo mode.
// Image bytes handed straight to react-pdf (files live in the database, not
// on disk, so there's no path to point at).
export interface ReportImage {
  data: Buffer;
  format: "png" | "jpg";
  // Photos only: this picture's anchor in the PDF ("photo-3") and what it shows.
  // Tapping a thumbnail jumps to its large copy in the Photo Gallery at the end
  // of the report - inside the PDF, so no browser or web link is involved.
  id?: string;
  caption?: string;
}

export interface ReportSiteMapPanel {
  title: string;
  imagePath: ReportImage | null;
  lines: ReportSiteMapLine[];
  labels: ReportSiteMapLabel[];
  annotations: ReportSiteMapAnnotation[];
  arrows: ReportSiteMapArrow[];
  // The level's layout grid / ruler (see SiteMapGrid in shared/types).
  grid?: import("@pest-app/shared").SiteMapGrid;
  // Which part of the (endless) sheet this page shows - everything drawn.
  view?: import("@pest-app/shared").SiteMapView;
}

// The sheet has no edge, so a drawing can run past the original square. The
// page shows a window onto it: everything is shifted and scaled into the
// page's own 0-1 square here, so the drawing code below never needs to know.
// With the default view this returns the panel unchanged in effect.
function transformPanel(panel: ReportSiteMapPanel): ReportSiteMapPanel {
  const v = panel.view ?? { x: 0, y: 0, zoom: 1 };
  const k = v.zoom;
  const tx = (n: number) => (n - v.x) * k;
  const ty = (n: number) => (n - v.y) * k;
  const g = resolveGrid(panel.grid);
  return {
    ...panel,
    grid: { ...g, cell: g.cell * k, ox: (g.ox - v.x) * k, oy: (g.oy - v.y) * k },
    lines: panel.lines.map((l) => ({ ...l, x1: tx(l.x1), y1: ty(l.y1), x2: tx(l.x2), y2: ty(l.y2) })),
    labels: panel.labels.map((l) => ({ ...l, x: tx(l.x), y: ty(l.y) })),
    annotations: panel.annotations.map((a) => ({
      ...a,
      x1: tx(a.x1),
      y1: ty(a.y1),
      ...(a.x2 !== undefined ? { x2: tx(a.x2) } : {}),
      ...(a.y2 !== undefined ? { y2: ty(a.y2) } : {}),
      ...(a.labelDx !== undefined ? { labelDx: a.labelDx * k } : {}),
      ...(a.labelDy !== undefined ? { labelDy: a.labelDy * k } : {}),
    })),
    arrows: panel.arrows.map((a) => ({ ...a, startX: tx(a.startX), startY: ty(a.startY), endX: tx(a.endX), endY: ty(a.endY) })),
  };
}

export interface ReportFinding {
  ref: string;
  areaLocation: string;
  locationDetail: string | null;
  severity: string;
  description: string | null;
  photoPaths: ReportImage[];
  // The recommendation generated from this finding (Matt's "no second
  // entry" ask), shown on the finding's own card rather than in a
  // separate section that repeated it.
  recommendation: ReportRecommendation | null;
  // Follow-up inspection: carried over from the previous inspection (still present).
  carried?: boolean;
}

export interface ReportRecommendation {
  title: string;
  description: string | null;
  priority: string;
  status: string;
  deadline: string | null;
}

// Matt's accountability ask: a per-inspection audit entry for every
// conditional wizard step (Second/Third Floor, Basement, Crawl Space) the
// technician marked not present, with who signed off and when - see
// InspectionSectionSkip in schema.prisma.
export interface ReportSkippedSection {
  category: string;
  technicianName: string;
  initials: string;
  confirmedAt: string;
  // NOT_ACCESSIBLE: the area exists but couldn't be inspected - why, and the
  // picture(s) taken of the obstruction. Otherwise the area isn't there.
  kind?: string;
  reason?: string | null;
  photoPaths?: ReportImage[];
}

export interface ReportSignature {
  signerType: string;
  signerName: string;
  signedAt: string;
  imagePath: ReportImage | null;
}

export interface ReportData {
  inspectionId: string;
  customerName: string;
  propertyAddress: string;
  technicianName: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  generalNotes: string | null;
  generatedAt: string;
  followUpDate: string | null;
  siteMapPanels: ReportSiteMapPanel[];
  // Pictures of the property taken before the checklist (arrival, overall views).
  propertyPhotos: ReportImage[];
  // Every photo above, in report order, shown large at the end of the report.
  gallery: ReportImage[];
  checklistSections: ReportChecklistSection[];
  skippedSections: ReportSkippedSection[];
  findings: ReportFinding[];
  // Recommendations not tied to any finding (created before they were
  // generated automatically) - the rest live on their finding above.
  standaloneRecommendations: ReportRecommendation[];
  signatures: ReportSignature[];
  // Follow-up inspection: what happened to the issues found last time.
  previousInspection?: {
    date: string | null;
    stillPresent: number;
    resolved: number;
    // The resolved ones, by name (checklist item or location).
    resolvedList: string[];
  } | null;
}

const TAP_HINT = "Tap a photo to see it larger (it opens in the Photo Gallery at the end of this report).";

// A row of small photos. Each links to its large copy in the Photo Gallery at
// the end of the report (an in-document link, so the viewer just jumps there).
// The wrapper carries an anchor so the gallery can link back here.
function PhotoRow({ photos }: { photos: ReportImage[] }) {
  return (
    <View style={styles.photoRow}>
      {photos.map((p, i) => (
        <View key={i} id={p.id ? `${p.id}-t` : undefined}>
          {p.id ? (
            <Link src={`#${p.id}`}>
              <Image src={{ data: p.data, format: p.format }} style={styles.photo} />
            </Link>
          ) : (
            <Image src={{ data: p.data, format: p.format }} style={styles.photo} />
          )}
        </View>
      ))}
    </View>
  );
}

// One checklist item: its neutral title and status, then what the technician actually
// wrote and photographed. The statement the technician ticked is never printed here
// (see reportWording.ts).
function ChecklistItemRow({ item }: { item: ReportChecklistItem }) {
  const issues = item.issues ?? [];
  const attention = isFlaggedStatus(item.status);
  const note = item.notes?.trim();
  // The note is often the same words as the issue written from it: print it once.
  const extraNote = note && !issues.some((i) => i.description?.trim() === note) ? note : null;
  return (
    <View style={styles.checklistItem} wrap={false}>
      <View style={styles.checklistLine}>
        <Text style={[styles.checklistQuestion, attention ? styles.checklistFlagged : {}]}>
          {item.title}
          {issues.length ? ` — ${issues.map((i) => i.ref).join(", ")}` : ""}
        </Text>
        <Text style={[styles.checklistStatus, { color: checklistStatus(item.status).color, backgroundColor: checklistStatus(item.status).backgroundColor }]}>{checklistStatus(item.status).label}</Text>
      </View>
      {item.carried ? (
        <Text style={styles.cardMeta}>{item.carried === "STILL_PRESENT" ? "Still present since the previous inspection" : "Resolved since the previous inspection"}</Text>
      ) : null}
      {extraNote ? <Text style={styles.checklistNotes}>{extraNote}</Text> : null}
      {attention && !issues.length && !note ? <Text style={styles.checklistNotes}>{NO_DETAILS}</Text> : null}
      {item.photoPaths.length > 0 ? <PhotoRow photos={item.photoPaths} /> : null}
      {issues.map((issue) => {
        const see = seeAlso(issue.ref, issue.mapTitle, issue.photoPaths.length);
        return (
          <View key={issue.ref}>
            <Text style={styles.checklistNotes}>
              {issues.length > 1 ? `${issue.ref}: ` : ""}
              {issue.description?.trim() || NO_DETAILS}
            </Text>
            {see ? <Text style={styles.seeAlso}>{see}</Text> : null}
            {issue.photoPaths.length > 0 ? <PhotoRow photos={issue.photoPaths} /> : null}
          </View>
        );
      })}
    </View>
  );
}

export function InspectionReportDocument({ data }: { data: ReportData }) {
  return (
    <Document>
      <CoverPage data={data} />
      <WelcomePage data={data} />
      <SummaryPage data={data} />
      <Page size="LETTER" style={frameStyles.page}>
        <PageFrame data={data} />
        {data.previousInspection ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Since the Previous Inspection</Text>
            <Text style={styles.cardBody}>
              This is a follow-up to the inspection of {data.previousInspection.date ? longDate(data.previousInspection.date) : "an earlier date"}.{" "}
              {data.previousInspection.stillPresent} issue{data.previousInspection.stillPresent === 1 ? " is" : "s are"} still present and {data.previousInspection.resolved}{" "}
              {data.previousInspection.resolved === 1 ? "has" : "have"} been resolved.
            </Text>
            {data.previousInspection.resolvedList.map((name, i) => (
              <Text key={i} style={styles.cardMeta}>
                Resolved: {name}
              </Text>
            ))}
          </View>
        ) : null}

        {data.propertyPhotos.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Property Photos</Text>
            <Text style={[styles.cardMeta, { marginBottom: 6 }]}>{TAP_HINT}</Text>
            <PhotoRow photos={data.propertyPhotos} />
          </View>
        ) : null}

        {data.siteMapPanels.map((rawPanel, pi) => {
          const panel = transformPanel(rawPanel);
          // Already in the page's own units (see transformPanel).
          const gridDef = panel.grid;
          const grid = gridLines(gridDef);
          const lengthTags = [
            ...(gridDef.showLengths ? panel.lines.map((l) => ({ x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, color: "#002255" })) : []),
            ...panel.annotations
              .filter((a) => a.type === "measure")
              .map((a) => ({ x1: a.x1, y1: a.y1, x2: a.x2 ?? a.x1, y2: a.y2 ?? a.y1, color: a.color })),
          ]
            .map((t) => {
              // The PDF's built-in font has no prime marks, so plain ' and " are used.
              const text = formatFeet(gridFeet(gridDef, t.x2 - t.x1, t.y2 - t.y1)).replace(/\u2032/g, "'").replace(/\u2033/g, '"');
              return { ...t, text, pos: lengthTagPosition(t.x1, t.y1, t.x2, t.y2, text) };
            })
            .filter((t) => t.pos);
          return (
            <View style={styles.section} key={`site-map-${pi}`} wrap={false}>
              <Text style={styles.sectionTitle}>{panel.title}</Text>
              <View style={styles.siteMapBox}>
                {panel.imagePath ? <Image src={{ data: panel.imagePath.data, format: panel.imagePath.format }} style={styles.siteMapImage} /> : null}
                <Svg width="100%" height="100%" viewBox="0 0 1 1" preserveAspectRatio="none" style={{ position: "absolute", top: 0, left: 0 }}>
                  {!panel.imagePath ? (
                    <>
                      {grid.minor.map((g, i) => (
                        <Line key={`grid-minor-${i}`} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="#D9E3F0" strokeWidth={0.0007} />
                      ))}
                      {grid.major.map((g, i) => (
                        <Line key={`grid-major-${i}`} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="#B6C4D8" strokeWidth={0.0016} />
                      ))}
                    </>
                  ) : null}
                  {panel.lines.map((l, i) => (
                    <Line key={`wall-${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#002255" strokeWidth={0.008} />
                  ))}
                  {/* Symbols sit on the walls (a door opens one) and under issue marks. */}
                  {panel.annotations.map((a, i) => {
                    const x2 = a.x2 ?? a.x1;
                    const y2 = a.y2 ?? a.y1;
                    const drawing = a.symbol
                      ? symbolDrawing(a.symbol, a.rotation ?? 0, { x: Math.min(a.x1, x2), y: Math.min(a.y1, y2), w: Math.abs(x2 - a.x1), h: Math.abs(y2 - a.y1) })
                      : null;
                    if (!drawing) return null;
                    return (
                      <React.Fragment key={`symbol-${i}`}>
                        {drawing.masks.map((m, j) => (
                          <Rect key={`mask-${j}`} x={m.x} y={m.y} width={m.w} height={m.h} fill="#FFFFFF" />
                        ))}
                        {drawing.lines.map((l, j) => (
                          <Line key={`part-${j}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.accent ? BRAND.blue : BRAND.navy} strokeWidth={l.heavy ? 0.005 : l.accent ? 0.004 : 0.002} />
                        ))}
                      </React.Fragment>
                    );
                  })}
                  {panel.arrows.map((a, i) => {
                    const start = { x: a.startX, y: a.startY };
                    const end = { x: a.endX, y: a.endY };
                    const color = SEVERITY_ARROW_COLOR[a.severity] ?? "#002255";
                    return (
                      <React.Fragment key={`arrow-${i}`}>
                        <Line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={color} strokeWidth={0.006} />
                        <Polygon points={arrowHeadPoints(start, end)} fill={color} />
                      </React.Fragment>
                    );
                  })}
                  {/* Lightweight X-mark/arrow/shape annotations - see
                      SiteMapAnnotation in shared/types. Coordinates are
                      already normalized 0-1, same as everything else in
                      this Svg (viewBox="0 0 1 1"). */}
                  {panel.annotations.map((a, i) => {
                    if (a.type === "x") {
                      const r = 0.012;
                      return (
                        <React.Fragment key={`annotation-${i}`}>
                          <Line x1={a.x1 - r} y1={a.y1 - r} x2={a.x1 + r} y2={a.y1 + r} stroke={a.color} strokeWidth={0.006} />
                          <Line x1={a.x1 - r} y1={a.y1 + r} x2={a.x1 + r} y2={a.y1 - r} stroke={a.color} strokeWidth={0.006} />
                        </React.Fragment>
                      );
                    }
                    if (a.type === "measure") {
                      // A dimension line: the line with a short tick at each end.
                      const x2 = a.x2 ?? a.x1;
                      const y2 = a.y2 ?? a.y1;
                      const len = Math.hypot(x2 - a.x1, y2 - a.y1) || 1;
                      const tx = (-(y2 - a.y1) / len) * 0.012;
                      const ty = ((x2 - a.x1) / len) * 0.012;
                      return (
                        <React.Fragment key={`annotation-${i}`}>
                          <Line x1={a.x1} y1={a.y1} x2={x2} y2={y2} stroke={a.color} strokeWidth={0.004} />
                          <Line x1={a.x1 - tx} y1={a.y1 - ty} x2={a.x1 + tx} y2={a.y1 + ty} stroke={a.color} strokeWidth={0.004} />
                          <Line x1={x2 - tx} y1={y2 - ty} x2={x2 + tx} y2={y2 + ty} stroke={a.color} strokeWidth={0.004} />
                        </React.Fragment>
                      );
                    }
                    if (a.type === "arrow") {
                      const start = { x: a.x1, y: a.y1 };
                      const end = { x: a.x2 ?? a.x1, y: a.y2 ?? a.y1 };
                      return (
                        <React.Fragment key={`annotation-${i}`}>
                          <Line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={a.color} strokeWidth={0.005} />
                          <Polygon points={arrowHeadPoints(start, end)} fill={a.color} />
                        </React.Fragment>
                      );
                    }
                    const x2 = a.x2 ?? a.x1;
                    const y2 = a.y2 ?? a.y1;
                    if (a.symbol) return null; // drawn under the issue marks, above
                    return (
                      <Rect
                        key={`annotation-${i}`}
                        x={Math.min(a.x1, x2)}
                        y={Math.min(a.y1, y2)}
                        width={Math.abs(x2 - a.x1)}
                        height={Math.abs(y2 - a.y1)}
                        stroke={a.color}
                        strokeWidth={0.004}
                        fill={a.color}
                        fillOpacity={0.15}
                      />
                    );
                  })}
                </Svg>
                {/* Distances: dimension lines always, walls when the level shows lengths. */}
                {lengthTags.map((t, i) => (
                  <Text key={`length-${i}`} style={[styles.siteMapLength, { left: t.pos.left, top: t.pos.top, color: t.color, borderColor: t.color }]}>
                    {t.text}
                  </Text>
                ))}
                {/* The names given to shapes, in the shape's top-left corner like on screen. */}
                {panel.annotations
                  .filter((a) => a.type === "rect" && a.label)
                  .map((a, i) => (
                    <Text
                      key={`shape-caption-${i}`}
                      style={[
                        styles.siteMapShapeCaption,
                        {
                          left: `${Math.min(Math.max((Math.min(a.x1, a.x2 ?? a.x1) + captionOffset(a).dx) * 100 + 0.5, 0.5), 85)}%`,
                          top: `${Math.min(Math.max((Math.min(a.y1, a.y2 ?? a.y1) + captionOffset(a).dy) * 100 + 0.5, 0.5), 96)}%`,
                        },
                      ]}
                    >
                      {a.label}
                    </Text>
                  ))}
                {panel.labels.map((l, i) => (
                  <Text
                    key={`structure-label-${i}`}
                    style={[
                      styles.siteMapStructureLabel,
                      { left: `${Math.min(Math.max(l.x * 100 - 5, 1), 85)}%`, top: `${Math.min(Math.max(l.y * 100 - 3, 1), 94)}%` },
                    ]}
                  >
                    {l.text}
                  </Text>
                ))}
                {panel.arrows.map((a, i) => (
                  <Text
                    key={`arrow-label-${i}`}
                    style={[
                      styles.siteMapLabel,
                      {
                        left: `${Math.min(Math.max(a.startX * 100 - 2, 1), 94)}%`,
                        top: `${Math.min(Math.max(a.startY * 100 - 2, 1), 95)}%`,
                        borderColor: SEVERITY_ARROW_COLOR[a.severity] ?? "#002255",
                      },
                    ]}
                  >
                    {a.label}
                  </Text>
                ))}
              </View>
            </View>
          );
        })}

        {data.checklistSections.map((section, si) => (
          <View style={styles.section} key={si}>
            {/* The heading travels with the first item (which can now carry photos), so it is never left alone at the foot of a page. */}
            <View wrap={false}>
              <Text style={styles.sectionTitle}>{CHECKLIST_CATEGORY_LABEL[section.category] ?? section.category}</Text>
              {si === 0 && data.checklistSections.some((sec) => sec.items.some((i) => i.photoPaths.length > 0 || (i.issues ?? []).some((x) => x.photoPaths.length > 0))) ? (
                <Text style={[styles.cardMeta, { marginBottom: 4 }]}>{TAP_HINT}</Text>
              ) : null}
              {section.items.slice(0, 1).map((item, ii) => (
                <ChecklistItemRow key={ii} item={item} />
              ))}
            </View>
            {section.items.slice(1).map((item, ii) => (
              <ChecklistItemRow key={ii + 1} item={item} />
            ))}
          </View>
        ))}

        {data.skippedSections.length > 0 ? (
          <View style={styles.section}>
            {data.skippedSections.map((s, i) => (
              <View key={i} wrap={false}>
                {/* The heading travels with the first area, never alone at the foot of a page. */}
                {i === 0 ? <Text style={styles.sectionTitle}>Areas Not Inspected</Text> : null}
                <View style={styles.areaBlock}>
                <Text style={styles.areaTitle}>
                  {CHECKLIST_CATEGORY_LABEL[s.category] ?? s.category} —{" "}
                  {s.kind === "NOT_ACCESSIBLE" ? "not accessible, so it could not be inspected" : "not present at this property"}
                </Text>
                {s.kind === "NOT_ACCESSIBLE" && s.reason ? <Text style={styles.areaReason}>{s.reason}</Text> : null}
                {s.photoPaths && s.photoPaths.length > 0 ? <PhotoRow photos={s.photoPaths} /> : null}
                <Text style={styles.cardMeta}>
                  Confirmed by {s.technicianName} ({s.initials}) · {dateTime(s.confirmedAt)}
                </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {(() => {
          const entries = [
            ...data.findings.map((f, i) => (
              <View key={i} style={styles.card} wrap={false}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>
                    {f.ref} · {f.areaLocation}
                    {f.locationDetail ? ` — ${f.locationDetail}` : ""}
                  </Text>
                  <Text style={severityStyle(f.severity)}>{severityOf(f.severity).label.toUpperCase()}</Text>
                </View>
                {f.recommendation ? (
                  <Text style={styles.cardMeta}>
                    Recommendation priority: {plain(f.recommendation.priority)} · Status: {plain(f.recommendation.status)}
                    {f.recommendation.deadline ? ` · Deadline: ${calendarDate(f.recommendation.deadline)}` : ""}
                  </Text>
                ) : null}
                {f.carried ? <Text style={styles.cardMeta}>Still present since the previous inspection</Text> : null}
                {f.description ? <Text style={styles.cardBody}>{f.description}</Text> : null}
                {f.photoPaths.length > 0 ? <PhotoRow photos={f.photoPaths} /> : null}
              </View>
            )),
            ...data.standaloneRecommendations.map((r, i) => (
              <View key={`r${i}`} style={styles.card} wrap={false}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>{r.title}</Text>
                  <Text style={styles.cardMeta}>
                    {plain(r.priority)} · {plain(r.status)}
                  </Text>
                </View>
                {r.description ? <Text style={styles.cardBody}>{r.description}</Text> : null}
                {r.deadline ? <Text style={styles.cardMeta}>Deadline: {calendarDate(r.deadline)}</Text> : null}
              </View>
            )),
          ];
          return (
            <View style={styles.section}>
              {/* The heading stays with the first entry, never alone at the foot of a page. */}
              <View wrap={false}>
                <Text style={styles.sectionTitle}>
                  Findings & Recommendations ({data.findings.length + data.standaloneRecommendations.length})
                </Text>
                {entries.length === 0 ? <Text style={styles.cardBody}>No findings or recommendations recorded.</Text> : null}
                {data.findings.some((f) => f.photoPaths.length > 0) ? <Text style={[styles.cardMeta, { marginBottom: 6 }]}>{TAP_HINT}</Text> : null}
                {entries[0]}
              </View>
              {entries.slice(1)}
            </View>
          );
        })()}

        {data.followUpDate ? (
          <View style={styles.section} wrap={false}>
            <Text style={styles.sectionTitle}>Follow-Up</Text>
            <Text style={styles.cardBody}>Scheduled for {calendarDate(data.followUpDate)}</Text>
          </View>
        ) : null}

        <View style={styles.section} wrap={false}>
          <Text style={styles.sectionTitle}>Signatures</Text>
          <View style={styles.signatureRow}>
            {data.signatures.map((s, i) => (
              <View key={i} style={styles.signatureBlock}>
                {s.imagePath ? <Image src={{ data: s.imagePath.data, format: s.imagePath.format }} style={styles.signatureImage} /> : <Text style={styles.signatureLabel}>(signature image unavailable)</Text>}
                <Text style={styles.signatureLabel}>
                  {s.signerName} ({s.signerType === "CUSTOMER" ? "Customer" : "Technician"})
                </Text>
                <Text style={styles.signatureMeta}>{dateTime(s.signedAt)}</Text>
              </View>
            ))}
          </View>
        </View>

        {data.gallery.length > 0 ? (
          <View break>
            <Text style={styles.sectionTitle}>Photo Gallery</Text>
            <Text style={[styles.cardMeta, { marginBottom: 8 }]}>Tap "Back to report" under a photo to return to where it appears.</Text>
            {data.gallery.map((p, i) => (
              <View
                key={i}
                id={p.id}
                // No gap under the last one: on a full page it spills onto a blank page.
                style={[styles.galleryItem, i === data.gallery.length - 1 ? styles.galleryLast : {}]}
                wrap={false}
              >
                <Text style={styles.galleryCaption}>{p.caption}</Text>
                <Image src={{ data: p.data, format: p.format }} style={styles.galleryPhoto} />
                <Link src={`#${p.id}-t`} style={styles.galleryBack}>
                  Back to report
                </Link>
              </View>
            ))}
          </View>
        ) : null}
      </Page>
    </Document>
  );
}
