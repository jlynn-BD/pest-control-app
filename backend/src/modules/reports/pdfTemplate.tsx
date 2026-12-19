// @ts-nocheck -- npm workspace hoisting resolves two different copies of
// @types/react (backend's own 18.x nested next to the mobile-driven 19.x at
// the workspace root), so @react-pdf/renderer's JSX components structurally
// conflict across the two copies at the type level only. Runtime is
// unaffected (this file runs through tsx, which strips types without
// checking); ReportData below stays fully typed and is what callers rely on.
import { Document, Image, Link, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import React from "react";
import { CHECKLIST_CATEGORY_LABEL, isFlaggedStatus } from "@pest-app/shared";
import { BRAND, registerBrandFonts } from "../../lib/pdfBrand";
import { ServicesPage, WhyChooseUsPage } from "./reportClosing";
import { CustomerInfoPage, InspectionReportPages, MapLegendPage } from "./reportForms";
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
  // The room the issue is in, when the floor plan has rooms.
  room?: string | null;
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

export interface ReportFinding {
  ref: string;
  areaLocation: string;
  locationDetail: string | null;
  room?: string | null;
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

export interface ReportAddress {
  street: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface ReportData {
  inspectionId: string;
  // Shown by PDF viewers; the same as the file name.
  title: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  propertyAddress: string;
  // The same address in parts, for the form pages.
  serviceAddress: ReportAddress;
  // Null when no separate billing address is on file.
  billingAddress: ReportAddress | null;
  squareFootage: number | null;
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
    <Document title={data.title}>
      <CoverPage data={data} />
      <WelcomePage data={data} />
      <CustomerInfoPage data={data} />
      <SummaryPage data={data} />
      <MapLegendPage data={data} />
      <InspectionReportPages data={data} />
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
                    {f.room ? ` — ${f.room}` : ""}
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
      <ServicesPage data={data} />
      <WhyChooseUsPage data={data} />
    </Document>
  );
}
