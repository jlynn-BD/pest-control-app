// @ts-nocheck -- same duplicate @types/react clash as pdfTemplate.tsx (see there).
// The opening pages of the report: the cover, the welcome from Blue Duck, and
// "your inspection at a glance". The detail pages are in pdfTemplate.tsx.
import { isFlaggedStatus, severityForStatus } from "@pest-app/shared";
import { Defs, Image, LinearGradient, Page, Path, Stop, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import React from "react";
import { BRAND, LOGO_PATH } from "../../lib/pdfBrand";
import type { ReportData } from "./pdfTemplate";
import { COMPANY, MASCOT_PATH, dateTime, longDate, reportNumber, severityOf } from "./reportTheme";
import { PageFrame, frameStyles } from "./reportFrame";
import { NO_DETAILS } from "./reportWording";

const s = StyleSheet.create({
  cover: { fontFamily: "Red Hat Text", color: "#FFFFFF" },
  kicker: { position: "absolute", top: 54, left: 0, right: 0, textAlign: "center", fontFamily: "Barlow", fontWeight: 700, fontSize: 12, letterSpacing: 3, color: BRAND.yellow },
  coverTitle: { position: "absolute", top: 80, left: 0, right: 0, textAlign: "center", fontFamily: "Krona One", fontSize: 34 },
  coverTitle2: { position: "absolute", top: 126, left: 0, right: 0, textAlign: "center", fontFamily: "Krona One", fontSize: 34 },
  // The logo keeps its own proportions (432 x 285) and has clear space around it.
  coverLogo: { position: "absolute", top: 232, left: 156, width: 300, height: 198 },
  card: { position: "absolute", top: 500, left: 48, width: 516, backgroundColor: "#FFFFFF", borderRadius: 10, padding: 22, color: BRAND.navy },
  cardBar: { width: 44, height: 4, backgroundColor: BRAND.orange, marginBottom: 12 },
  label: { fontSize: 8, fontWeight: 700, letterSpacing: 1.2, color: BRAND.textMuted, textTransform: "uppercase" },
  customer: { fontFamily: "Barlow", fontWeight: 800, fontSize: 22, marginTop: 2 },
  address: { fontSize: 11.5, marginTop: 3 },
  facts: { flexDirection: "row", marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: BRAND.rule },
  fact: { flex: 1, paddingRight: 8 },
  factValue: { fontSize: 10.5, fontWeight: 700, marginTop: 3 },
  coverContact: { position: "absolute", top: 746, left: 0, right: 0, textAlign: "center", fontSize: 10, fontWeight: 700 },

  h1: { fontFamily: "Krona One", fontSize: 19, color: BRAND.navy },
  accent: { width: 56, height: 4, backgroundColor: BRAND.orange, marginTop: 10, marginBottom: 16 },
  body: { fontSize: 10.5, lineHeight: 1.55, marginBottom: 9 },
  letterRow: { flexDirection: "row", gap: 18 },
  letter: { flex: 1 },
  mascot: { width: 122, height: 192 },
  signoff: { fontFamily: "Barlow", fontWeight: 700, fontSize: 12, marginTop: 2 },
  tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 16 },
  tile: { width: "48.8%", backgroundColor: "#F3F7FC", borderRadius: 8, padding: 12, marginBottom: 10, borderTopWidth: 3, borderTopColor: BRAND.blue },
  tileTitle: { fontFamily: "Barlow", fontWeight: 700, fontSize: 12.5, marginBottom: 3 },
  tileText: { fontSize: 9.5, lineHeight: 1.45, color: "#2C4068" },
  subhead: { fontFamily: "Barlow", fontWeight: 700, fontSize: 12.5, marginTop: 6, marginBottom: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  chip: { fontSize: 9, fontWeight: 700, backgroundColor: BRAND.fill, color: BRAND.deepBlue, borderRadius: 9, paddingVertical: 3, paddingHorizontal: 8 },

  visit: { flexDirection: "row", marginBottom: 12 },
  statRow: { flexDirection: "row", gap: 10, marginBottom: 18 },
  stat: { flex: 1, borderRadius: 8, padding: 12, backgroundColor: "#F3F7FC" },
  statNumber: { fontFamily: "Barlow", fontWeight: 800, fontSize: 30 },
  statLabel: { fontSize: 9, fontWeight: 700, color: "#2C4068" },
  priority: { flexDirection: "row", alignItems: "flex-start", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#E6EDF7" },
  pill: { width: 56, fontSize: 8, fontWeight: 700, textAlign: "center", borderRadius: 8, paddingVertical: 3, marginRight: 10 },
  priorityTitle: { fontSize: 10.5, fontWeight: 700 },
  priorityText: { fontSize: 9.5, color: "#2C4068", marginTop: 2 },
  note: { fontSize: 8.5, lineHeight: 1.45, color: BRAND.textMuted, marginTop: 12 },
  cta: { marginTop: 16, backgroundColor: BRAND.navy, borderRadius: 8, padding: 14, color: "#FFFFFF" },
  ctaTitle: { fontFamily: "Barlow", fontWeight: 700, fontSize: 14, color: BRAND.yellow, marginBottom: 3 },
  ctaText: { fontSize: 10, lineHeight: 1.45 },
});

// Blue Duck's sky-and-hill background (from the brand guidelines), drawn as
// shapes so it stays sharp at any size and adds almost nothing to the file.
function Scene() {
  const tufts = [[44, 486], [548, 478], [22, 722], [584, 712], [306, 722]];
  return (
    <Svg width={612} height={792} viewBox="0 0 612 792" style={{ position: "absolute", top: 0, left: 0 }}>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={BRAND.navy} />
          <Stop offset="100%" stopColor={BRAND.blue} />
        </LinearGradient>
        <LinearGradient id="hill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={BRAND.lime} />
          <Stop offset="100%" stopColor={BRAND.teal} />
        </LinearGradient>
      </Defs>
      <Path d="M0 0 H612 V470 H0 Z" fill="url(#sky)" />
      <Path d="M0 444 Q306 388 612 444 L612 792 L0 792 Z" fill="url(#hill)" />
      <Path d="M0 444 Q306 388 612 444" stroke={BRAND.paleYellow} strokeWidth={5} fill="none" />
      {tufts.map(([x, y], i) => (
        <Path key={i} d={`M${x} ${y} l5 -13 l4 9 l4 -15 l4 15 l5 -9 l4 13 Z`} fill={BRAND.teal} />
      ))}
    </Svg>
  );
}

export function CoverPage({ data }: { data: ReportData }) {
  return (
    <Page size="LETTER" style={s.cover}>
      <Scene />
      <Text style={s.kicker}>YOUR PROPERTY, CHECKED AND DOCUMENTED</Text>
      <Text style={s.coverTitle}>Pest Inspection</Text>
      <Text style={s.coverTitle2}>Report</Text>
      <Image src={LOGO_PATH} style={s.coverLogo} />
      <View style={s.card}>
        <View style={s.cardBar} />
        <Text style={s.label}>Prepared for</Text>
        <Text style={s.customer}>{data.customerName}</Text>
        <Text style={s.address}>{data.propertyAddress}</Text>
        <View style={s.facts}>
          <View style={s.fact}>
            <Text style={s.label}>Inspection date</Text>
            <Text style={s.factValue}>{longDate(data.completedAt ?? data.startedAt ?? data.generatedAt)}</Text>
          </View>
          <View style={s.fact}>
            <Text style={s.label}>Technician</Text>
            <Text style={s.factValue}>{data.technicianName}</Text>
          </View>
          <View style={s.fact}>
            <Text style={s.label}>Report number</Text>
            <Text style={s.factValue}>{reportNumber(data.inspectionId)}</Text>
          </View>
        </View>
      </View>
      <Text style={s.coverContact}>
        {COMPANY.phone}   |   {COMPANY.website}   |   {COMPANY.email}
      </Text>
    </Page>
  );
}

// Wording comes from blueduckpestcontrol.com; nothing here is a claim the company
// hasn't already published.
const REASONS = [
  ["100% Satisfaction Guarantee", "Did we overlook something that needs attention? We will come back out and fix it at no charge."],
  ["Truly Locally Owned", "We are a locally owned and operated business that is not controlled by private equity."],
  ["Trained, Then Trained Again", "Our technicians are uniformed, use professional pest control equipment, and train often."],
  ["Easy to Reach", "We're easy to work with and use technology to keep you informed, so you're never left wondering."],
];
const PESTS = ["Ants", "Spiders", "Termites", "Cockroaches", "Rodents", "Bed bugs", "Bees & wasps", "Mosquitoes", "Fleas & ticks", "Grubs", "Moles & voles"];

function greetingName(full: string): string {
  const first = full.trim().split(/\s+/)[0] ?? "";
  return first && !/^(mr|mrs|ms|mx|dr)\.?$/i.test(first) && !/\b(llc|inc|corp|hoa|apartments|church|school)\b/i.test(full) ? first : full.trim();
}

export function WelcomePage({ data }: { data: ReportData }) {
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <Text style={s.h1}>Welcome to Blue Duck</Text>
      <View style={s.accent} />
      <View style={s.letterRow}>
        <View style={s.letter}>
          <Text style={s.body}>Hi {greetingName(data.customerName)},</Text>
          <Text style={s.body}>
            Thank you for trusting Blue Duck Pest Control with your property. We are a locally owned team serving Central Indiana, and we want you to know exactly what we
            found, where we found it, and what we recommend.
          </Text>
          <Text style={s.body}>
            In the pages that follow you will see what your technician checked, a map of your property, and photos of anything worth a closer look. If anything is
            unclear, call us and we will walk through it with you.
          </Text>
          <Text style={s.signoff}>The Blue Duck Pest Control Team</Text>
        </View>
        <Image src={MASCOT_PATH} style={s.mascot} />
      </View>
      <View style={s.tiles}>
        {REASONS.map(([title, text]) => (
          <View key={title} style={s.tile}>
            <Text style={s.tileTitle}>{title}</Text>
            <Text style={s.tileText}>{text}</Text>
          </View>
        ))}
      </View>
      <Text style={s.subhead}>Pests we help with</Text>
      <View style={s.chips}>
        {PESTS.map((p) => (
          <Text key={p} style={s.chip}>
            {p}
          </Text>
        ))}
      </View>
      <Text style={s.note}>
        Beyond pest control, we support our community by sponsoring classrooms with school supplies, providing free labor for charitable silent auctions, and supporting
        domestic violence shelters.
      </Text>
    </Page>
  );
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3).trimEnd()}...` : text);
const MAX_LISTED = 5;

// What needs attention, worst first: the written-up findings, then any checklist
// item marked "needs attention" that has no write-up of its own.
export function attentionList(data: ReportData): { rank: number; severity: string; title: string; text: string }[] {
  const findings = data.findings.map((f) => ({
    rank: severityOf(f.severity).rank,
    severity: f.severity as string,
    title: `${f.ref} · ${[f.areaLocation, f.room, f.locationDetail].filter(Boolean).join(" - ")}`,
    text: f.description ?? "",
  }));
  const unwritten = data.checklistSections.flatMap((section) =>
    section.items
      .filter((i) => isFlaggedStatus(i.status) && !(i.issues ?? []).length)
      .map((i) => ({
        rank: severityOf(severityForStatus(i.status)).rank,
        severity: severityForStatus(i.status) as string,
        title: i.title,
        text: i.notes?.trim() || NO_DETAILS,
      }))
  );
  // Most urgent first; otherwise the order of the report.
  return [...findings, ...unwritten].sort((a, b) => a.rank - b.rank);
}

export function SummaryPage({ data }: { data: ReportData }) {
  const items = data.checklistSections.flatMap((section) => section.items);
  const checked = items.filter((i) => i.status !== "NOT_APPLICABLE").length;
  const attention = attentionList(data);
  const urgent = attention.filter((a) => a.rank <= 1).length;
  const skipped = data.skippedSections.filter((k) => k.kind === "NOT_ACCESSIBLE").length;
  const stats: [number, string, string][] = [
    [checked, "items checked", BRAND.deepBlue],
    [attention.length, attention.length === 1 ? "needs attention" : "need attention", attention.length ? "#B35A00" : BRAND.teal],
    [urgent, "high priority", urgent ? "#B03024" : BRAND.teal],
    [skipped, skipped === 1 ? "area not accessible" : "areas not accessible", skipped ? "#B35A00" : BRAND.teal],
  ];
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <Text style={s.h1}>Your Inspection at a Glance</Text>
      <View style={s.accent} />
      <View style={s.visit}>
        <View style={s.fact}>
          <Text style={s.label}>Started</Text>
          <Text style={s.factValue}>{dateTime(data.startedAt)}</Text>
        </View>
        <View style={s.fact}>
          <Text style={s.label}>Completed</Text>
          <Text style={s.factValue}>{dateTime(data.completedAt)}</Text>
        </View>
      </View>
      <View style={s.statRow}>
        {stats.map(([n, label, color]) => (
          <View key={label} style={s.stat}>
            <Text style={[s.statNumber, { color }]}>{n}</Text>
            <Text style={s.statLabel}>{label}</Text>
          </View>
        ))}
      </View>

      {data.generalNotes ? (
        <View style={{ marginBottom: 12 }}>
          <Text style={s.label}>Technician's general notes</Text>
          <Text style={[s.body, { marginTop: 3, marginBottom: 0 }]}>{data.generalNotes}</Text>
        </View>
      ) : null}
      <Text style={s.subhead}>{attention.length ? "What needs your attention" : "Nothing was marked as needing attention"}</Text>
      {attention.slice(0, MAX_LISTED).map((a, i) => {
        const sev = severityOf(a.severity);
        return (
          <View key={i} style={s.priority} wrap={false}>
            <Text style={[s.pill, { color: sev.color, backgroundColor: sev.fill }]}>{sev.label.toUpperCase()}</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.priorityTitle}>{clip(a.title, 90)}</Text>
              {a.text ? <Text style={s.priorityText}>{clip(a.text, 110)}</Text> : null}
            </View>
          </View>
        );
      })}
      {attention.length > MAX_LISTED ? <Text style={s.note}>Plus {attention.length - MAX_LISTED} more, listed in full later in this report.</Text> : null}
      {attention.length === 0 ? <Text style={s.body}>No issues were recorded during this visit. The full checklist of what was looked at follows.</Text> : null}

      <View style={s.cta} wrap={false}>
        <Text style={s.ctaTitle}>Questions or ready for the next step?</Text>
        <Text style={s.ctaText}>
          Call {COMPANY.phone} or email {COMPANY.email}. Please quote report number {reportNumber(data.inspectionId)}.
        </Text>
      </View>
      <Text style={s.note}>
        This report describes what was visible and accessible on the day of the inspection. Areas listed as not accessible or not inspected are not covered by it.
      </Text>
    </Page>
  );
}
