// @ts-nocheck -- same duplicate @types/react clash as pdfTemplate.tsx (see there).
// The form-style pages: Customer Information, the Map Legend, and the Inspection
// Report (the customer's details and the site map together, one page per mapped level).
import { Line as SvgLine, Page, Polygon, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import React from "react";
import { resolveGrid, SITE_MAP_SYMBOLS, symbolDrawing } from "@pest-app/shared";
import { BRAND } from "../../lib/pdfBrand";
import type { ReportData, ReportSiteMapPanel } from "./pdfTemplate";
import { PageFrame, frameStyles } from "./reportFrame";
import { SiteMapDrawing } from "./reportSiteMap";
import { calendarDate, longDate } from "./reportTheme";

const s = StyleSheet.create({
  h1: { fontFamily: "Krona One", fontSize: 19, color: BRAND.navy },
  accent: { width: 56, height: 4, backgroundColor: BRAND.orange, marginTop: 10, marginBottom: 16 },
  subhead: { fontFamily: "Barlow", fontWeight: 800, fontSize: 13, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 10 },
  group: { marginBottom: 30 },
  row: { flexDirection: "row", gap: 8, marginBottom: 14 },
  box: { backgroundColor: "#F3F7FC", borderBottomWidth: 1, borderBottomColor: "#D9E3F0", borderRadius: 3, paddingHorizontal: 8, paddingVertical: 9, minHeight: 34 },
  value: { fontSize: 12 },
  caption: { fontSize: 8, color: BRAND.textMuted, marginTop: 4 },

  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  level: { fontFamily: "Barlow", fontWeight: 700, fontSize: 12, color: BRAND.deepBlue },
  accentTight: { width: 56, height: 4, backgroundColor: BRAND.orange, marginTop: 8, marginBottom: 10 },
  columns: { flexDirection: "row", gap: 18, marginBottom: 6 },
  column: { flex: 1 },
  line: { flexDirection: "row", alignItems: "flex-end", marginBottom: 5 },
  lineLabel: { fontSize: 8.5, color: BRAND.textMuted, marginRight: 5 },
  lineValue: { flex: 1, fontSize: 10, borderBottomWidth: 0.75, borderBottomColor: "#8A9BBA", paddingBottom: 1, minHeight: 14 },
  aboutRow: { flexDirection: "row", gap: 12, marginTop: 4, marginBottom: 8 },
  about: { flex: 1, fontSize: 8, lineHeight: 1.45, color: "#2C4068" },
  key: { width: 164, backgroundColor: "#F3F7FC", borderRadius: 4, padding: 8 },
  keyTitle: { fontSize: 8.5, fontWeight: 700, textAlign: "center", marginBottom: 3 },
  keyText: { fontSize: 7.5, lineHeight: 1.4, textAlign: "center", color: "#2C4068" },
  legend: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", gap: 8, marginTop: 5 },
  legendItem: { flexDirection: "row", alignItems: "center" },
  swatch: { width: 10, height: 3, marginRight: 3 },
  legendText: { fontSize: 7.5, fontWeight: 700 },
  strip: { flexDirection: "row", gap: 14, marginBottom: 8 },
  stripItem: { flexDirection: "row", alignItems: "center" },
  stripLabel: { fontSize: 8.5, color: BRAND.textMuted, marginRight: 5 },
  stripValue: { fontSize: 10, fontWeight: 700, backgroundColor: "#F3F7FC", borderRadius: 3, paddingVertical: 3, paddingHorizontal: 12 },
  empty: { height: 120, borderWidth: 1, borderColor: "#D9E3F0", borderRadius: 4, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 10, color: BRAND.textMuted },
  legendBox: { backgroundColor: "#F3F7FC", borderRadius: 4, padding: 16, minHeight: 570 },
  legendGrid: { flexDirection: "row", flexWrap: "wrap", marginBottom: 14 },
  legendEntry: { width: "33.3%", flexDirection: "row", alignItems: "center", marginBottom: 18, paddingRight: 8 },
  legendIcon: { width: 44, height: 44, backgroundColor: "#FFFFFF", borderRadius: 4, borderWidth: 1, borderColor: "#D9E3F0", marginRight: 10 },
  legendName: { flex: 1, fontSize: 11, fontWeight: 700 },
  important: { marginTop: 8, fontSize: 7.5, lineHeight: 1.45, color: BRAND.textMuted },
  importantWord: { fontWeight: 700, color: "#B03024" },
});

// An empty value leaves its box or line blank, like an unfilled form field.
function Box({ label, value, flex = 1 }: { label: string; value?: string | number | null; flex?: number }) {
  return (
    <View style={{ flex }}>
      <View style={s.box}>
        <Text style={s.value}>{value || ""}</Text>
      </View>
      <Text style={s.caption}>{label}</Text>
    </View>
  );
}

function AddressRow({ label, address }: { label: string; address: ReportData["serviceAddress"] }) {
  return (
    <View style={s.row}>
      <Box label={label} value={address.street} flex={3} />
      <Box label="City" value={address.city} flex={2} />
      <Box label="State" value={address.state} flex={0.7} />
      <Box label="Zip" value={address.postalCode} flex={1} />
    </View>
  );
}

export function CustomerInfoPage({ data }: { data: ReportData }) {
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <Text style={s.h1}>Customer Information</Text>
      <View style={s.accent} />
      <View style={s.group}>
        <Text style={s.subhead}>Service Information</Text>
        <View style={s.row}>
          <Box label="Customer Name" value={data.customerName} />
        </View>
        <AddressRow label="Address" address={data.serviceAddress} />
        <View style={s.row}>
          <Box label="Email" value={data.customerEmail} />
        </View>
        <View style={s.row}>
          <Box label="Phone Number" value={data.customerPhone} />
        </View>
      </View>
      <View style={s.group}>
        <Text style={s.subhead}>Billing Information</Text>
        {data.billingAddress ? (
          <AddressRow label="Billing Address" address={data.billingAddress} />
        ) : (
          <View style={s.row}>
            <Box label="Billing Address" value="Same as service address" />
          </View>
        )}
      </View>
    </Page>
  );
}

// The icons are drawn in a 42-unit square.
function SymbolIcon({ id, width, height }: { id: string; width: number; height: number }) {
  const scale = 32 / Math.max(width, height);
  const w = width * scale;
  const h = height * scale;
  const drawing = symbolDrawing(id, 0, { x: (42 - w) / 2, y: (42 - h) / 2, w, h })!;
  return (
    <Svg width={42} height={42} viewBox="0 0 42 42">
      {drawing.masks.map((m, i) => (
        <Rect key={`m${i}`} x={m.x} y={m.y} width={m.w} height={m.h} fill="#FFFFFF" />
      ))}
      {drawing.lines.map((l, i) => (
        <SvgLine key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.accent ? BRAND.blue : BRAND.navy} strokeWidth={l.heavy ? 1.8 : l.accent ? 1.3 : 0.9} />
      ))}
    </Svg>
  );
}

// An issue mark as it appears on the map: a line with its arrow head.
function ArrowIcon({ color }: { color: string }) {
  return (
    <Svg width={42} height={42} viewBox="0 0 42 42">
      <SvgLine x1={31} y1={11} x2={15} y2={27} stroke={color} strokeWidth={3} />
      <Polygon points="10,32 13,21 21,29" fill={color} />
    </Svg>
  );
}

const WallIcon = () => (
  <Svg width={42} height={42} viewBox="0 0 42 42">
    <SvgLine x1={6} y1={21} x2={36} y2={21} stroke={BRAND.navy} strokeWidth={4} />
  </Svg>
);

const CrossIcon = () => (
  <Svg width={42} height={42} viewBox="0 0 42 42">
    <SvgLine x1={13} y1={13} x2={29} y2={29} stroke="#C0392B" strokeWidth={3} />
    <SvgLine x1={13} y1={29} x2={29} y2={13} stroke="#C0392B" strokeWidth={3} />
  </Svg>
);

function LegendEntry({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <View style={s.legendEntry} wrap={false}>
      <View style={s.legendIcon}>{children}</View>
      <Text style={s.legendName}>{name}</Text>
    </View>
  );
}

export function MapLegendPage({ data }: { data: ReportData }) {
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <Text style={s.h1}>Map Legend</Text>
      <View style={s.accent} />
      <View style={s.legendBox}>
        <Text style={s.subhead}>Property features</Text>
        <View style={s.legendGrid}>
          {SITE_MAP_SYMBOLS.map((symbol) => (
            <LegendEntry key={symbol.id} name={symbol.name}>
              <SymbolIcon id={symbol.id} width={symbol.width} height={symbol.height} />
            </LegendEntry>
          ))}
        </View>
        <Text style={s.subhead}>Inspection marks</Text>
        <View style={s.legendGrid}>
          <LegendEntry name="Needs Attention">
            <ArrowIcon color="#C0392B" />
          </LegendEntry>
          <LegendEntry name="Medium">
            <ArrowIcon color="#A85400" />
          </LegendEntry>
          <LegendEntry name="Marked Spot">
            <CrossIcon />
          </LegendEntry>
          <LegendEntry name="Wall">
            <WallIcon />
          </LegendEntry>
        </View>
      </View>
    </Page>
  );
}

function Line({ label, value }: { label: string; value?: string | null }) {
  // An email address has no spaces to wrap at, so a long one is set smaller to
  // stay on the page.
  const length = value && !value.includes(" ") ? value.length : 0;
  return (
    <View style={s.line}>
      <Text style={s.lineLabel}>{label}</Text>
      <Text style={[s.lineValue, length > 40 ? { fontSize: Math.max(5.5, (10 * 40) / length) } : {}]}>{value || ""}</Text>
    </View>
  );
}

const KEY_COLORS: [string, string[], string][] = [
  ["Needs Attention", ["HIGH", "CRITICAL"], "#C0392B"],
  ["Medium", ["MEDIUM"], "#A85400"],
  ["Low", ["LOW"], "#007A66"],
];

function InspectionReportPage({ data, panel }: { data: ReportData; panel: ReportSiteMapPanel | null }) {
  const address = data.serviceAddress;
  const marks = panel?.arrows ?? [];
  const legend = KEY_COLORS.filter(([, severities]) => marks.some((a) => severities.includes(a.severity)));
  const cityLine = `${address.city}, ${address.state} ${address.postalCode}`;
  // Long names and addresses wrap onto extra lines; the map gives up that height
  // so the page still fits on one sheet.
  const extra = (text: string, perLine: number) => Math.max(0, Math.ceil(text.length / perLine) - 1);
  const extraLines = Math.max(extra(data.customerName, 38) + extra(address.street, 32), extra(cityLine, 34));
  const mapHeight = Math.max(240, 372 - 16 * extraLines);
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <View style={s.titleRow}>
        <Text style={s.h1}>Inspection Report</Text>
        {panel ? <Text style={s.level}>{panel.title}</Text> : null}
      </View>
      <View style={s.accentTight} />

      <View style={s.columns}>
        <View style={s.column}>
          <Line label="Name" value={data.customerName} />
          <Line label="Inspection Address" value={address.street} />
          <Line label="Phone" value={data.customerPhone} />
          <Line label="Inspected By" value={data.technicianName} />
        </View>
        <View style={s.column}>
          <Line label="Email" value={data.customerEmail} />
          <Line label="City / State / Zip" value={cityLine} />
          <Line label="Date Inspected" value={longDate(data.completedAt ?? data.startedAt ?? data.generatedAt)} />
          <Line label="Follow-up Scheduled" value={data.followUpDate ? calendarDate(data.followUpDate) : null} />
        </View>
      </View>

      <View style={s.aboutRow}>
        <Text style={s.about}>
          This report covers a visual inspection of the accessible parts of the structure. There may be hidden pest activity or damage that cannot be seen. Its purpose is to
          record what was found inside and outside: conditions that can attract or support pests, visible signs of pest activity or damage, and places pests could get in.
        </Text>
        <View style={s.key}>
          <Text style={s.keyTitle}>MAP KEY</Text>
          <Text style={s.keyText}>Marks show the general area and are not exact. Conditions may be more widespread.</Text>
          {legend.length ? (
            <View style={s.legend}>
              {legend.map(([label, , color]) => (
                <View key={label} style={s.legendItem}>
                  <View style={[s.swatch, { backgroundColor: color }]} />
                  <Text style={s.legendText}>{label}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      <View style={s.strip}>
        {panel && !panel.imagePath ? (
          <View style={s.stripItem}>
            <Text style={s.stripLabel}>1 Block =</Text>
            <Text style={s.stripValue}>{resolveGrid(panel.grid).feetPerCell} ft</Text>
          </View>
        ) : null}
        {data.squareFootage ? (
          <View style={s.stripItem}>
            <Text style={s.stripLabel}>Square Feet</Text>
            <Text style={s.stripValue}>{data.squareFootage.toLocaleString("en-US")}</Text>
          </View>
        ) : null}
        {panel ? (
          <View style={s.stripItem}>
            <Text style={s.stripLabel}>Issues marked on this map</Text>
            <Text style={s.stripValue}>{marks.length}</Text>
          </View>
        ) : null}
      </View>

      {panel ? (
        // 548pt is the full width between the page margins.
        <SiteMapDrawing panel={panel} width={548} height={mapHeight} />
      ) : (
        <View style={s.empty}>
          <Text style={s.emptyText}>No site map was drawn for this visit.</Text>
        </View>
      )}

      <Text style={s.important}>
        <Text style={s.importantWord}>IMPORTANT: </Text>
        This report is based on what was visible and readily accessible on the day of the visit. Insulation, carpeting, paneling and finished surfaces were not removed to
        look for hidden damage. If signs of damage are noted, we recommend having them evaluated by a licensed building contractor.
      </Text>
    </Page>
  );
}

export function InspectionReportPages({ data }: { data: ReportData }) {
  if (!data.siteMapPanels.length) return <InspectionReportPage data={data} panel={null} />;
  return data.siteMapPanels.map((panel, i) => <InspectionReportPage key={i} data={data} panel={panel} />);
}
