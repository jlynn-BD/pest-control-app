// @ts-nocheck -- same duplicate @types/react clash as pdfTemplate.tsx (see there).
// The two closing pages: what else Blue Duck offers with its guarantee, and why
// choose Blue Duck. Every claim comes from blueduckpestcontrol.com; prices are
// left out on purpose, and the guarantee is the published one (a free return
// visit), not money back.
import { Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import React from "react";
import { BRAND, LOGO_PATH } from "../../lib/pdfBrand";
import type { ReportData } from "./pdfTemplate";
import { PageFrame, frameStyles } from "./reportFrame";
import { COMPANY, reportNumber } from "./reportTheme";

const s = StyleSheet.create({
  h1: { fontFamily: "Krona One", fontSize: 19, color: BRAND.navy },
  accent: { width: 56, height: 4, backgroundColor: BRAND.orange, marginTop: 10, marginBottom: 16 },
  subhead: { fontFamily: "Barlow", fontWeight: 800, fontSize: 13, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 6 },
  body: { fontSize: 10.5, lineHeight: 1.55, marginBottom: 12 },

  columns: { flexDirection: "row", gap: 14, marginBottom: 20 },
  column: { flex: 1 },
  columnTitle: { fontSize: 9.5, fontWeight: 700, color: BRAND.deepBlue, borderBottomWidth: 2, borderBottomColor: BRAND.blue, paddingBottom: 4, marginBottom: 7 },
  item: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  dot: { width: 4, height: 4, backgroundColor: BRAND.orange, marginRight: 6 },
  itemText: { flex: 1, fontSize: 10 },

  plans: { flexDirection: "row", gap: 10, marginBottom: 22 },
  plan: { flex: 1, backgroundColor: "#F3F7FC", borderRadius: 8, padding: 12, borderTopWidth: 3, borderTopColor: BRAND.blue },
  planTitle: { fontFamily: "Barlow", fontWeight: 700, fontSize: 12.5, marginBottom: 4 },
  planText: { fontSize: 9.5, lineHeight: 1.45, color: "#2C4068" },

  guarantee: { backgroundColor: BRAND.navy, borderRadius: 8, padding: 18, color: "#FFFFFF" },
  guaranteeTitle: { fontFamily: "Barlow", fontWeight: 800, fontSize: 18, color: BRAND.yellow, marginBottom: 6 },
  guaranteeText: { fontSize: 11, lineHeight: 1.55 },
  fine: { fontSize: 8, lineHeight: 1.45, color: BRAND.textMuted, marginTop: 8 },

  banner: { backgroundColor: "#F3F7FC", borderRadius: 8, alignItems: "center", paddingTop: 12, paddingBottom: 12, marginBottom: 16 },
  logo: { width: 165, height: 109 },
  tagline: { fontFamily: "Barlow", fontWeight: 800, fontSize: 15, color: BRAND.deepBlue, marginTop: 6 },
  reason: { flexDirection: "row", marginBottom: 7 },
  reasonDot: { width: 6, height: 6, backgroundColor: BRAND.orange, marginRight: 8, marginTop: 3 },
  reasonText: { flex: 1, fontSize: 10, lineHeight: 1.45, color: "#2C4068" },
  reasonTitle: { fontWeight: 700, color: BRAND.navy },
  contact: { marginTop: 10, borderTopWidth: 1, borderTopColor: BRAND.rule, paddingTop: 10, textAlign: "center" },
  contactTitle: { fontFamily: "Barlow", fontWeight: 700, fontSize: 13, marginBottom: 3 },
  contactText: { fontSize: 10, lineHeight: 1.45 },
});

const SERVICES: [string, string[]][] = [
  ["Home pest control", ["General House Pest Control", "Perimeter Pest Control", "Ant Control", "Spider Control", "Silverfish & Earwig Control", "Cockroach Control", "Bed Bug Treatments"]],
  ["Specialty pest control", ["Termite Inspections & Treatment", "Rodent Control", "Bee & Wasp Removal", "Mosquito Spraying", "Flea & Tick Control", "Aphid Control"]],
  ["Lawn & outdoors", ["Grub Control", "Mole Control", "Vole Control", "Lawn Care", "Christmas Lights"]],
];

const REASONS: [string, string][] = [
  ["Truly Locally Owned", "We are a locally owned and operated business that is not controlled by private equity, and we will not cut corners to make profits."],
  ["We Train and Then Train Again", "Training is in our DNA. We keep our services simple and train often."],
  ["Uniformed and Equipped", "Our employees wear professional uniforms and use only professional pest control equipment."],
  ["Family and Pet Conscious", "We use EPA-approved products in treatments chosen with your family's safety in mind."],
  ["Communication and Technology", "We're easy to reach and easy to work with, so you are never left wondering."],
  ["Reliability", "We show up when we say we will. If there are ever any changes, we will inform you."],
  ["Employee-First Company", "We pay our employees a living wage and educate our technicians extensively."],
  ["We Close the Darn Gate!", "Pets are family, and we won't forget to shut the gate after service."],
  ["EZ-Pay", "We automate payments to make it simple."],
];

export function ServicesPage({ data }: { data: ReportData }) {
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <Text style={s.h1}>Additional Services & Our Guarantee</Text>
      <View style={s.accent} />

      <Text style={s.subhead}>Additional services</Text>
      <Text style={s.body}>We would be happy to give you a free estimate for any of the services below.</Text>
      <View style={s.columns}>
        {SERVICES.map(([title, items]) => (
          <View key={title} style={s.column}>
            <Text style={s.columnTitle}>{title}</Text>
            {items.map((item) => (
              <View key={item} style={s.item}>
                <View style={s.dot} />
                <Text style={s.itemText}>{item}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>

      <Text style={s.subhead}>Pest control programs</Text>
      <View style={s.plans}>
        <View style={s.plan}>
          <Text style={s.planTitle}>Quarterly Membership</Text>
          <Text style={s.planText}>Four seasonal treatments a year, with free re-treatments between visits. Our most popular plan for homeowners.</Text>
        </View>
        <View style={s.plan}>
          <Text style={s.planTitle}>One-Time Pest Prevention</Text>
          <Text style={s.planText}>An initial inspection, exterior de-webbing and a targeted treatment, backed by a 30-day pest warranty.</Text>
        </View>
      </View>

      <View style={s.guarantee} wrap={false}>
        <Text style={s.guaranteeTitle}>100% Satisfaction Guarantee*</Text>
        <Text style={s.guaranteeText}>
          We offer the strongest guarantee in the area. Did we overlook something that needs attention? We will come back out and fix it at no charge. Just call{" "}
          {COMPANY.phone} and quote report number {reportNumber(data.inspectionId)}.
        </Text>
      </View>
      <Text style={s.fine}>*See your service agreement and the Terms and Conditions at {COMPANY.website} for details and limitations.</Text>
    </Page>
  );
}

export function WhyChooseUsPage({ data }: { data: ReportData }) {
  return (
    <Page size="LETTER" style={frameStyles.page}>
      <PageFrame data={data} />
      <Text style={s.h1}>Blue Duck: Why Choose Us</Text>
      <View style={s.accent} />
      <Text style={s.body}>
        Blue Duck Pest Control serves homeowners and businesses in {COMPANY.area}. Our proactive approach is built to keep pests outside where they belong, while
        providing peace of mind for your family.
      </Text>
      <View style={s.banner}>
        <Image src={LOGO_PATH} style={s.logo} />
        <Text style={s.tagline}>Pest Control Done Right Every Time</Text>
      </View>

      <Text style={s.subhead}>Why choose Blue Duck?</Text>
      {REASONS.map(([title, text]) => (
        <View key={title} style={s.reason} wrap={false}>
          <View style={s.reasonDot} />
          <Text style={s.reasonText}>
            <Text style={s.reasonTitle}>{title}</Text> – {text}
          </Text>
        </View>
      ))}

      <View style={s.contact} wrap={false}>
        <Text style={s.contactTitle}>Ready for the next step?</Text>
        <Text style={s.contactText}>
          {COMPANY.phone}  |  {COMPANY.email}  |  {COMPANY.website}
        </Text>
      </View>
    </Page>
  );
}
