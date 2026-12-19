import type {
  AppointmentStatus,
  AppointmentType,
  ChecklistResponseStatus,
  CorrectiveActionStatus,
  CustomerType,
  EstimateStatus,
  FollowUpStatus,
  InspectionStatus,
  PropertyType,
  RecommendationOwnerType,
  RecommendationPriority,
  RecommendationStatus,
  Severity,
  SignerType,
  TemplateItemType,
  TemplateSectionCategory,
  UserRole,
} from "../enums";

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface User extends BaseEntity {
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  phone?: string | null;
  active: boolean;
  // Second sign-in factor: null until the person has set one up.
  mfaMethod?: "SMS" | "TOTP" | null;
  // The phone number has been confirmed with a texted code - text-message sign-in is available.
  phoneVerified?: boolean;
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  lockedUntil?: string | null;
}

export interface Customer extends BaseEntity {
  type: CustomerType;
  name: string;
  email?: string | null;
  phone?: string | null;
  billingAddressLine1?: string | null;
  billingAddressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  notes?: string | null;
}

export interface Contact extends BaseEntity {
  customerId: string;
  firstName: string;
  lastName: string;
  role?: string | null;
  email?: string | null;
  phone?: string | null;
  isPrimary: boolean;
}

export interface Property extends BaseEntity {
  customerId: string;
  label?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  lat?: number | null;
  lng?: number | null;
  // Google Places id of the verified address; the same place always has the same one.
  googlePlaceId?: string | null;
  propertyType: PropertyType;
  squareFootage?: number | null;
  yearBuilt?: number | null;
  accessNotes?: string | null;
  notes?: string | null;
  siteMapImageUrl?: string | null;
  siteMapSketch?: string | null; // JSON-encoded SiteMapSketch, see below
  siteMapUpdatedAt?: string | null;
  // Whether this property has each conditional inspection area - set once
  // (typically from the checklist wizard's "this property doesn't have
  // this" flow) and reused on every future inspection here, so the same
  // fact isn't re-asked every visit. null = never determined yet.
  hasSecondFloor?: boolean | null;
  hasThirdFloor?: boolean | null;
  hasBasement?: boolean | null;
  hasCrawlspace?: boolean | null;
  hasAttic?: boolean | null;
}

export interface SiteMapSketchLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SiteMapSketchLabel {
  id: string;
  x: number;
  y: number;
  text: string;
}

// Lightweight, color-coded markup that isn't tied to a full Finding - "not
// every annotation needs to become a full detailed finding, sometimes the
// technician simply needs to visually identify an area" (e.g. an X marking
// termite activity, an arrow or highlighted rectangle showing where
// treatment needs to occur). x2/y2 are only used by "arrow" and "rect" (the
// two opposite corners for rect); "x" is a single point at x1/y1.
// "measure" is a saved distance line: drawn like an arrow (x1/y1 to x2/y2), but
// shown with its real-world length, worked out from the level's grid scale.
export type SiteMapAnnotationType = "x" | "arrow" | "rect" | "measure";

export interface SiteMapAnnotation {
  id: string;
  type: SiteMapAnnotationType;
  color: string;
  x1: number;
  y1: number;
  x2?: number;
  y2?: number;
  // A short name shown on the shape itself (e.g. "Garage") - only
  // meaningful for "rect", and optional so older saved sketches without it
  // still parse fine. Lets a technician name a shape directly instead of
  // placing a separate floating SiteMapSketchLabel on top of it.
  label?: string;
  // Where the name sits on the shape, as an offset from the shape's top-left
  // corner (as a fraction of the map). Unset = the default top-left spot.
  // An offset (not an absolute point) so the name stays put on the shape when
  // the shape is moved or resized.
  labelDx?: number;
  labelDy?: number;
  // A ready-made symbol (see constants/siteMapSymbols) drawn in this "rect"'s box,
  // turned by quarter turns.
  symbol?: string;
  rotation?: number;
}

// A sketch is split into technician-defined levels (e.g. "Exterior", "1st
// Floor", "2nd Floor", "Attic") since a single flat drawing can't represent
// a multi-story structure - not every property has every level, so the
// technician adds only the ones that apply rather than filling out a fixed
// set. Only meaningful in grid/sketch mode; a property using an uploaded
// photo as its site map instead has no levels.
// The layout grid of a level, which doubles as its ruler: one grid square is
// `feetPerCell` feet, so any distance on the map can be read off in feet.
// Everything is a fraction of the map's width, like the rest of the sketch.
// Moving the grid (ox/oy) and resizing its squares (cell) lets it be lined up
// with a plan or with what is actually being drawn; an unset grid is the
// default 40-squares-across grid at 2 feet a square (see siteMapGrid.ts).
export interface SiteMapGrid {
  cell: number; // width of one grid square, as a fraction of the map width
  ox: number; // how far the grid is shifted right (0 up to one square)
  oy: number; // how far the grid is shifted down (0 up to one square)
  feetPerCell: number; // what one square stands for, in feet
  showLengths?: boolean; // label every wall with its length
  updatedAt?: number; // when it was last changed (ms) - for merging devices' edits
}

export interface SiteMapLevel {
  id: string;
  name: string;
  sortOrder: number;
  lines: SiteMapSketchLine[];
  labels: SiteMapSketchLabel[];
  annotations: SiteMapAnnotation[];
  grid?: SiteMapGrid;
}

export interface SiteMapSketch {
  levels: SiteMapLevel[];
}

// Suggested level names shown to the technician when adding one - not
// exhaustive, just the common cases so most inspections don't need to type
// a custom name.
// Same order as the checklist wizard's steps (checklistWizard.ts's
// WIZARD_STEPS) - Matt wanted the house walked in one consistent sequence,
// not just enforced in the checklist itself, so the site map's level tabs
// (a separate, freely-named drawing feature) shouldn't silently disagree
// with it just because levels happen to get added in whatever order a
// technician draws them.
export const SITE_MAP_LEVEL_SUGGESTIONS = ["Exterior", "1st Floor", "2nd Floor", "3rd Floor", "Basement", "Attic", "Crawlspace"] as const;

export interface InspectionTemplate extends BaseEntity {
  name: string;
  description?: string | null;
  pestCategory?: string | null;
  active: boolean;
}

export interface TemplateSection extends BaseEntity {
  templateId: string;
  name: string;
  category: TemplateSectionCategory;
  sortOrder: number;
}

export interface TemplateItem extends BaseEntity {
  sectionId: string;
  prompt: string;
  itemType: TemplateItemType;
  sortOrder: number;
  required: boolean;
}

export interface Appointment extends BaseEntity {
  propertyId: string;
  customerId: string;
  technicianId: string;
  inspectionId?: string | null;
  type: AppointmentType;
  scheduledStart: string;
  scheduledEnd?: string | null;
  status: AppointmentStatus;
  notes?: string | null;
  createdByUserId: string;
}

export interface Inspection extends BaseEntity {
  propertyId: string;
  customerId: string;
  templateId?: string | null;
  technicianId: string;
  appointmentId?: string | null;
  status: InspectionStatus;
  scheduledAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  generalNotes?: string | null;
  weatherConditions?: string | null;
  // Legacy: JSON-encoded array of category codes a technician used to
  // opt into per inspection, before the mandatory checklist wizard (see
  // shared/src/constants/checklistWizard.ts) replaced free category
  // selection with a forced sequence + per-property applicability. No
  // longer written by current clients; left populated on old rows only.
  checklistCategories?: string | null;
  // Set on a follow-up inspection: the completed inspection it was started from,
  // and what was carried over from it (JSON text - see constants/followUp.ts).
  basedOnInspectionId?: string | null;
  carriedIssues?: string | null;
  // When the technician confirmed the property was measured and mapped. The
  // checklist, findings and photos stay locked until this is set.
  measuredAt?: string | null;
}

// Evidence observed, entry points, and risk factors are described in
// `description` (free-text Notes) rather than structured fields - Matt's
// ask: a finding shouldn't revolve around identifying a pest or force
// clicking through checkbox lists. See FINDING_NOTES_GUIDANCE.
export interface Finding extends BaseEntity {
  inspectionId: string;
  areaLocation: string;
  locationDetail?: string | null;
  severity: Severity;
  description?: string | null;
  lat?: number | null;
  lng?: number | null;
  floorPlanX?: number | null;
  floorPlanY?: number | null;
  siteMapArrowStartX?: number | null;
  siteMapArrowStartY?: number | null;
  siteMapLevel?: string | null;
  checklistResponseId?: string | null;
}

export interface FindingPhoto extends BaseEntity {
  findingId: string;
  fileUrl: string;
  caption?: string | null;
  takenAt?: string | null;
  lat?: number | null;
  lng?: number | null;
  sortOrder: number;
}

export interface Recommendation extends BaseEntity {
  inspectionId: string;
  findingId?: string | null;
  title: string;
  description?: string | null;
  priority: RecommendationPriority;
  ownerType: RecommendationOwnerType;
  ownerUserId?: string | null;
  ownerContactId?: string | null;
  deadline?: string | null;
  status: RecommendationStatus;
  completedAt?: string | null;
  verifiedAt?: string | null;
  verifiedByFollowUpId?: string | null;
}

export interface Signature extends BaseEntity {
  inspectionId: string;
  signerType: SignerType;
  signerName: string;
  signerContactId?: string | null;
  signerUserId?: string | null;
  imageUrl: string;
  signedAt: string;
}

export interface Report extends BaseEntity {
  inspectionId: string;
  pdfUrl: string;
  generatedAt: string;
  generatedByUserId: string;
  followUpDate?: string | null;
  version: number;
  // What the PDF is called, e.g. "Inspection Report – Smith – 2026.pdf".
  fileName?: string;
  // When the signed report was last emailed to the customer, and where.
  customerEmailedAt?: string | null;
  customerEmailedTo?: string | null;
  // When the operations manager and Blue Duck office were sent their copy (the addresses are not exposed).
  companyCopiedAt?: string | null;
}

export interface FollowUp extends BaseEntity {
  inspectionId: string;
  followUpInspectionId?: string | null;
  reason?: string | null;
  scheduledDate?: string | null;
  reminderSentAt?: string | null;
  warrantyExpiresAt?: string | null;
  correctiveActionStatus: CorrectiveActionStatus;
  status: FollowUpStatus;
  notes?: string | null;
}

export interface ChecklistResponse extends BaseEntity {
  inspectionId: string;
  templateItemId: string;
  status: ChecklistResponseStatus;
  notes?: string | null;
  photos?: ChecklistResponsePhoto[];
}

export interface ChecklistResponsePhoto extends BaseEntity {
  checklistResponseId: string;
  fileUrl: string;
  caption?: string | null;
  takenAt?: string | null;
  sortOrder: number;
}

export interface Estimate extends BaseEntity {
  inspectionId?: string | null;
  customerId: string;
  propertyId: string;
  createdByUserId: string;
  status: EstimateStatus;
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  notes?: string | null;
  validUntil?: string | null;
}

export interface EstimateLineItem extends BaseEntity {
  estimateId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  sortOrder: number;
}

export interface SyncChange {
  entity: string;
  op: "create" | "update" | "delete";
  id: string;
  data?: Record<string, unknown>;
  updatedAt: string;
}

export interface SyncPushResultItem {
  entity: string;
  id: string;
  result: "applied" | "conflict";
  serverRow?: Record<string, unknown>;
}
