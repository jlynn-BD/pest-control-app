// @ts-nocheck -- same duplicate @types/react clash as pdfTemplate.tsx (see there).
// The header and footer repeated on every page after the cover.
import { Image, StyleSheet, Text, View } from "@react-pdf/renderer";
import React from "react";
import { BRAND, LOGO_PATH } from "../../lib/pdfBrand";
import type { ReportData } from "./pdfTemplate";
import { COMPANY, reportNumber } from "./reportTheme";

export const frameStyles = StyleSheet.create({
  // 32pt sides: the site map is a fixed 540pt square and must fit between them.
  page: { paddingTop: 80, paddingBottom: 52, paddingHorizontal: 32, fontSize: 10, fontFamily: "Red Hat Text", color: BRAND.navy },
  topBar: { position: "absolute", top: 0, left: 0, width: 612, height: 6, backgroundColor: BRAND.navy },
  topAccent: { position: "absolute", top: 6, left: 0, width: 612, height: 2, backgroundColor: BRAND.orange },
  logo: { position: "absolute", top: 20, left: 32, width: 66, height: 44 },
  right: { position: "absolute", top: 27, right: 32, width: 360, alignItems: "flex-end" },
  title: { fontFamily: "Barlow", fontWeight: 700, fontSize: 11, color: BRAND.deepBlue },
  meta: { fontSize: 8.5, color: BRAND.textMuted, marginTop: 2 },
  footerRule: { position: "absolute", top: 750, left: 32, width: 548, height: 1, backgroundColor: BRAND.rule },
  footerLeft: { position: "absolute", top: 758, left: 32, width: 420, fontSize: 8, color: BRAND.textMuted },
  footerRight: { position: "absolute", top: 758, left: 460, width: 120, fontSize: 8, color: BRAND.textMuted, textAlign: "right" },
});

export function PageFrame({ data }: { data: ReportData }) {
  return (
    <>
      <View style={frameStyles.topBar} fixed />
      <View style={frameStyles.topAccent} fixed />
      <Image src={LOGO_PATH} style={frameStyles.logo} fixed />
      <View style={frameStyles.right} fixed>
        <Text style={frameStyles.title}>Pest Inspection Report</Text>
        <Text style={frameStyles.meta}>{data.propertyAddress}</Text>
      </View>
      <View style={frameStyles.footerRule} fixed />
      <Text style={frameStyles.footerLeft} fixed>
        {COMPANY.name}  |  {COMPANY.phone}  |  {COMPANY.website}  |  Report {reportNumber(data.inspectionId)}
      </Text>
      <Text style={frameStyles.footerRight} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </>
  );
}
