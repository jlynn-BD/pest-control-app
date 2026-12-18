import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { generateId } from "../../lib/id";
import { storage } from "../../lib/storage";
import { asyncHandler, HttpError } from "../../middleware/error-handler";
import { requireAuth, requireRole } from "../../middleware/auth";
import { logActivity } from "../../lib/audit";
import { upload } from "../../middleware/upload";
import { photoExt } from "../../lib/uploadExt";
import { mergeSketches, parseRawSketch, RawSketch } from "@pest-app/shared";

export const propertiesRouter = Router();
propertiesRouter.use(requireAuth);

const propertySchema = z.object({
  customerId: z.string().min(1),
  label: z.string().optional().nullable(),
  addressLine1: z.string().min(1),
  addressLine2: z.string().optional().nullable(),
  city: z.string().min(1),
  state: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().optional(),
  lat: z.number().optional().nullable(),
  lng: z.number().optional().nullable(),
  googlePlaceId: z.string().max(300).optional().nullable(),
  propertyType: z.enum(["RESIDENTIAL_SINGLE", "RESIDENTIAL_MULTI", "COMMERCIAL", "INDUSTRIAL", "OTHER"]),
  squareFootage: z.number().int().optional().nullable(),
  yearBuilt: z.number().int().optional().nullable(),
  accessNotes: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  hasSecondFloor: z.boolean().optional().nullable(),
  hasThirdFloor: z.boolean().optional().nullable(),
  hasBasement: z.boolean().optional().nullable(),
  hasCrawlspace: z.boolean().optional().nullable(),
  hasAttic: z.boolean().optional().nullable(),
});

propertiesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const customerId = typeof req.query.customerId === "string" ? req.query.customerId : undefined;
    const properties = await prisma.property.findMany({
      where: { deletedAt: null, ...(customerId ? { customerId } : {}) },
      include: { customer: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(properties);
  })
);

propertiesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = propertySchema.parse(req.body);
    // The same address for the same client is the same property: a second tap on
    // "Add", a retry after a slow response, or re-entering it later returns the
    // one that already exists (200) instead of making a duplicate (201).
    const norm = (v: string) => v.trim();
    const existing = await prisma.property.findFirst({
      where: {
        customerId: body.customerId,
        deletedAt: null,
        addressLine1: { equals: norm(body.addressLine1), mode: "insensitive" },
        city: { equals: norm(body.city), mode: "insensitive" },
        state: { equals: norm(body.state), mode: "insensitive" },
        postalCode: { equals: norm(body.postalCode), mode: "insensitive" },
      },
    });
    if (existing) {
      res.status(200).json(existing);
      return;
    }
    const property = await prisma.property.create({
      data: { id: generateId(), ...body, addressLine1: norm(body.addressLine1), city: norm(body.city), state: norm(body.state), postalCode: norm(body.postalCode) },
    });
    res.status(201).json(property);
  })
);

propertiesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const property = await prisma.property.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: { customer: true },
    });
    if (!property) throw new HttpError(404, "Property not found");
    res.json(property);
  })
);

propertiesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const body = propertySchema.partial().parse(req.body);
    const property = await prisma.property.update({ where: { id: req.params.id }, data: body });
    res.json(property);
  })
);

// ---- Admin: clear out test records -----------------------------------------
// For taking test addresses (and the inspections done on them) out of the live
// system. Admin only. Nothing is erased from the database: records are marked
// deleted (the same way every delete here works), vanish from every list and
// device after the next sync, and each removal is written to the activity log.
// The ordinary property delete above refuses a property that has inspections;
// this is the deliberate exception, and it always names exactly what goes.
propertiesRouter.get(
  "/admin/removal-list",
  requireRole("ADMIN"),
  asyncHandler(async (_req, res) => {
    const properties = await prisma.property.findMany({
      where: { deletedAt: null },
      include: {
        customer: { select: { id: true, name: true } },
        inspections: { where: { deletedAt: null }, select: { status: true, createdAt: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(
      properties.map((p) => ({
        id: p.id,
        addressLine1: p.addressLine1,
        city: p.city,
        state: p.state,
        postalCode: p.postalCode,
        customerId: p.customerId,
        customerName: p.customer.name,
        inspectionCount: p.inspections.length,
        completedCount: p.inspections.filter((i) => i.status === "COMPLETED").length,
        createdAt: p.createdAt,
      }))
    );
  })
);

const removeSchema = z.object({
  propertyIds: z.array(z.string().min(1)).min(1).max(200),
  // Also remove the customer when none of their other properties is left.
  alsoRemoveCustomers: z.boolean().optional(),
});

propertiesRouter.post(
  "/admin/remove",
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const { propertyIds, alsoRemoveCustomers } = removeSchema.parse(req.body);
    const properties = await prisma.property.findMany({
      where: { id: { in: propertyIds }, deletedAt: null },
      include: { customer: { select: { id: true, name: true } } },
    });
    const ids = properties.map((p) => p.id);
    if (ids.length === 0) {
      res.json({ properties: 0, inspections: 0, appointments: 0, customers: 0 });
      return;
    }
    const now = new Date();
    const inspections = await prisma.inspection.findMany({ where: { propertyId: { in: ids }, deletedAt: null }, select: { id: true, propertyId: true } });
    const customerIds = [...new Set(properties.map((p) => p.customerId))];

    const [, appointments] = await prisma.$transaction([
      prisma.inspection.updateMany({ where: { propertyId: { in: ids }, deletedAt: null }, data: { deletedAt: now } }),
      prisma.appointment.updateMany({ where: { propertyId: { in: ids }, deletedAt: null }, data: { deletedAt: now } }),
      prisma.property.updateMany({ where: { id: { in: ids } }, data: { deletedAt: now } }),
    ]);

    let customers = 0;
    if (alsoRemoveCustomers) {
      for (const customerId of customerIds) {
        const remaining = await prisma.property.count({ where: { customerId, deletedAt: null } });
        if (remaining === 0) {
          await prisma.customer.update({ where: { id: customerId }, data: { deletedAt: now } });
          customers += 1;
        }
      }
    }

    for (const p of properties) {
      const count = inspections.filter((i) => i.propertyId === p.id).length;
      await logActivity(req, {
        action: "property.removed",
        entityType: "Property",
        entityId: p.id,
        label: `${p.addressLine1}, ${p.city}`,
        summary: `removed ${p.addressLine1}, ${p.city} (${p.customer.name}) with ${count} inspection(s) - test records clean-up`,
        links: { propertyId: p.id, customerId: p.customerId },
      });
    }

    res.json({ properties: ids.length, inspections: inspections.length, appointments: appointments.count, customers });
  })
);

propertiesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    // Only a property with nothing attached can go: deleting one that has
    // inspections or bookings would orphan that work.
    const [inspections, appointments] = await Promise.all([
      prisma.inspection.count({ where: { propertyId: req.params.id, deletedAt: null } }),
      prisma.appointment.count({ where: { propertyId: req.params.id, deletedAt: null, status: { notIn: ["CANCELED"] } } }),
    ]);
    if (inspections > 0 || appointments > 0) {
      throw new HttpError(409, "This property has inspections or bookings on record, so it can't be deleted.");
    }
    await prisma.property.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    res.status(204).send();
  })
);

// Service history: every inspection at this property, whoever did it. A
// technician sent to a property can see that a crewmate already inspected it
// (and open it, read-only unless it is their own unfinished one).
propertiesRouter.get(
  "/:id/inspections",
  asyncHandler(async (req, res) => {
    const inspections = await prisma.inspection.findMany({
      where: { propertyId: req.params.id, deletedAt: null },
      include: {
        technician: { select: { id: true, firstName: true, lastName: true } },
        findings: true,
        report: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(inspections);
  })
);

// Site map: a base diagram/photo of the property that inspection findings
// can be pinned to with an arrow + label. Lives on the property (not the
// inspection) since exclusion diagrams are drawn once and reused across
// every future visit.
propertiesRouter.post(
  "/:id/site-map",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "No file uploaded");
    const property = await prisma.property.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!property) throw new HttpError(404, "Property not found");

    const ext = photoExt(req.file.originalname);
    const key = `site-maps/${property.id}/${generateId()}${ext}`;
    await storage.save(req.file.buffer, key);

    const updated = await prisma.property.update({
      where: { id: property.id },
      data: { siteMapImageUrl: `/api/media/file/${key}`, siteMapUpdatedAt: new Date() },
    });
    res.status(201).json(updated);
  })
);

// Removes the site-plan photo for good: the property goes back to the
// drawn map, and every stored copy of the picture (including ones left behind
// by earlier replacements) is deleted from storage, not just hidden.
propertiesRouter.delete(
  "/:id/site-map",
  asyncHandler(async (req, res) => {
    const property = await prisma.property.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!property) throw new HttpError(404, "Property not found");
    await prisma.property.update({ where: { id: property.id }, data: { siteMapImageUrl: null, siteMapUpdatedAt: new Date() } });
    // From R2 and/or the database, wherever the copies are.
    await storage.deletePrefix(`site-maps/${property.id}/`);
    res.status(204).send();
  })
);

// Elements carry updatedAt (ms) and, once removed, are kept as tombstones
// ({ id, deleted: true, updatedAt }) - see shared/constants/siteMapMerge.ts.
// Coordinates are only required on elements that aren't deleted.
const stampFields = { updatedAt: z.number().optional(), deleted: z.boolean().optional() };
const needsCoords = <T extends { deleted?: boolean }>(keys: (keyof T)[]) => (v: T) =>
  v.deleted === true || keys.every((k) => v[k] !== undefined);

const siteMapSketchSchema = z.object({
  levels: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      sortOrder: z.number().int(),
      lines: z.array(
        z
          .object({ id: z.string().min(1), x1: z.number().optional(), y1: z.number().optional(), x2: z.number().optional(), y2: z.number().optional(), ...stampFields })
          .refine(needsCoords(["x1", "y1", "x2", "y2"]), "line needs coordinates")
      ),
      labels: z.array(
        z
          .object({ id: z.string().min(1), x: z.number().optional(), y: z.number().optional(), text: z.string().optional(), ...stampFields })
          .refine((v) => v.deleted === true || (v.x !== undefined && v.y !== undefined && !!v.text), "label needs position and text")
      ),
      // Lightweight X-mark/arrow/shape markup, not tied to a Finding - see
      // SiteMapAnnotation in shared/types. Optional/defaulted so a sketch
      // saved by a mobile bundle from before this field existed still
      // validates during the deploy transition window.
      annotations: z
        .array(
          z
            .object({
              id: z.string().min(1),
              type: z.enum(["x", "arrow", "rect", "measure"]).optional(),
              color: z.string().optional(),
              x1: z.number().optional(),
              y1: z.number().optional(),
              x2: z.number().optional(),
              y2: z.number().optional(),
              // A shape's own name, shown directly on it (rect only in
              // practice). z.parse() drops unlisted fields, so anything
              // new on an annotation has to be listed here.
              label: z.string().optional(),
              labelDx: z.number().optional(),
              labelDy: z.number().optional(),
              // Ready-made symbols (Front Door, Stairs...) - see siteMapSymbols.
              symbol: z.string().max(40).optional(),
              rotation: z.number().optional(),
              ...stampFields,
            })
            .refine((v) => v.deleted === true || (!!v.type && !!v.color && v.x1 !== undefined && v.y1 !== undefined), "annotation needs type, color and position")
        )
        .optional()
        .default([]),
      // The level's layout grid / ruler scale (see SiteMapGrid in shared/types).
      grid: z
        .object({
          cell: z.number().positive(),
          ox: z.number(),
          oy: z.number(),
          feetPerCell: z.number().positive(),
          showLengths: z.boolean().optional(),
          updatedAt: z.number().optional(),
        })
        .optional(),
    })
  ),
});

// Freehand structure sketch (wall outlines + nameplate labels) drawn
// directly in the app, split into technician-defined levels (Exterior, 1st
// Floor, ...) - as an alternative or complement to an uploaded site-map
// photo, since some properties never get a photographed diagram, just a
// technician's own quick rectangle-and-arrows sketch of the building. The
// client always sends the full sketch (all levels), same replace-not-merge
// semantics as before levels existed.
propertiesRouter.patch(
  "/:id/site-map-sketch",
  asyncHandler(async (req, res) => {
    const body = siteMapSketchSchema.parse(req.body) as unknown as RawSketch;
    // Merged with what's already stored (per wall/label/shape, newest change
    // wins) instead of replacing it, under a row lock so two devices saving
    // at the same moment can't each merge against the same stale copy.
    const updated = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Property" WHERE id = ${req.params.id} AND "deletedAt" IS NULL FOR UPDATE`;
      if (rows.length === 0) throw new HttpError(404, "Property not found");
      const property = await tx.property.findUniqueOrThrow({ where: { id: req.params.id } });
      const merged = mergeSketches(parseRawSketch(property.siteMapSketch), body);
      return tx.property.update({
        where: { id: property.id },
        data: { siteMapSketch: JSON.stringify(merged), siteMapUpdatedAt: new Date() },
      });
    });
    res.json(updated);
  })
);
