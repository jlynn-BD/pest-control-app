// @ts-nocheck -- same duplicate @types/react clash as pdfTemplate.tsx (see there).
// The site map as drawn in the report: the technician's sketch (or uploaded site
// plan) with symbols, names and issue marks, sized to the space it is given.
import { Image, Line, Polygon, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import React from "react";
import { captionOffset, clampZoom, formatFeet, gridFeet, isRoom, levelPoints, resolveGrid, roomNameSpot, shapeBox, symbolDrawing } from "@pest-app/shared";
import { BRAND } from "../../lib/pdfBrand";
import type { ReportSiteMapPanel } from "./pdfTemplate";

const styles = StyleSheet.create({
  siteMapImage: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%", objectFit: "cover" },
  // An issue: a round numbered pin right where it is.
  pin: { position: "absolute", width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  pinText: { fontSize: 8, fontWeight: 700, color: "#FFFFFF" },
  roomName: { position: "absolute", fontSize: 9, fontWeight: 700, color: "#002255", textAlign: "center" },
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
});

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
// Laid out like a quad-ruled sketch page: by default 40 squares a side with
// every 5th line drawn heavier. Lines are computed in the same 0-1 space as
// everything else in the Svg (viewBox="0 0 1 1").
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

// Where a length tag goes (BOX is the drawing's side in points): beside the middle of
// the line, on its upper side, kept on the page. Returns null for lines too
// short to label.
function lengthTagPosition(x1: number, y1: number, x2: number, y2: number, text: string, BOX: number): { left: number; top: number } | null {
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

const PIN = 20;

// Where each issue's pin goes on the page. Pins that would cover each other are set
// side by side, so every number stays readable.
function placePins(arrows: ReportSiteMapPanel["arrows"], side: number) {
  const placed: { left: number; top: number; label: string; color: string }[] = [];
  for (const a of arrows) {
    let x = a.endX * side;
    const y = a.endY * side;
    while (placed.some((p) => Math.hypot(p.left + PIN / 2 - x, p.top + PIN / 2 - y) < PIN)) x += PIN + 1;
    placed.push({ left: x - PIN / 2, top: y - PIN / 2, label: a.label, color: SEVERITY_ARROW_COLOR[a.severity] ?? "#002255" });
  }
  return placed;
}

// Points of white space kept around the drawing, and the most it may be enlarged
// (the drawing's original square shown no smaller than this share of the width).
const MARGIN = 34;
const MIN_SHOWN = 0.45;

// The part of the sheet to show: everything drawn, centred and as large as fits
// in a width x height frame. Returns the square the drawing code works in (which
// overhangs the frame, so the grid fills it edge to edge).
function frameDrawing(panel: ReportSiteMapPanel, width: number, height: number): { side: number; panel: ReportSiteMapPanel } {
  // An uploaded site plan is one picture: show the whole of it.
  if (panel.imagePath) return { side: Math.min(width, height), panel: { ...panel, view: undefined } };
  const side = Math.max(width, height);
  const points = [...levelPoints(panel), ...panel.arrows.map((a) => ({ x: a.endX, y: a.endY }))];
  if (!points.length) return { side, panel };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Points on the page per unit of the sheet.
  const scale = Math.min((width - 2 * MARGIN) / Math.max(maxX - minX, 0.01), (height - 2 * MARGIN) / Math.max(maxY - minY, 0.01), width / MIN_SHOWN);
  const span = side / scale;
  return { side, panel: { ...panel, view: { x: (minX + maxX) / 2 - span / 2, y: (minY + maxY) / 2 - span / 2, zoom: clampZoom(1 / span) } } };
}

export function SiteMapDrawing({ panel: source, width, height }: { panel: ReportSiteMapPanel; width: number; height: number }) {
  const { side, panel: framed } = frameDrawing(source, width, height);
  const panel = transformPanel(framed);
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
      return { ...t, text, pos: lengthTagPosition(t.x1, t.y1, t.x2, t.y2, text, side) };
    })
    .filter((t) => t.pos);
  const pins = placePins(panel.arrows, side);
  // What a room's name keeps clear of: symbols with their names, pins and labels.
  const obstacles = [
    ...panel.annotations
      .filter((a) => a.symbol && !isRoom(a))
      .map((a) => {
        const b = shapeBox(a);
        return b;
      }),
    // Shape and symbol names, which are often wider than the shape.
    ...panel.annotations
      .filter((a) => a.type === "rect" && a.label && !isRoom(a))
      .map((a) => ({
        x: Math.min(a.x1, a.x2 ?? a.x1) + captionOffset(a).dx + 0.005,
        y: Math.min(a.y1, a.y2 ?? a.y1) + captionOffset(a).dy + 0.005,
        w: (a.label!.length * 4.8 + 6) / side,
        h: 12 / side,
      })),
    ...pins.map((p) => ({ x: p.left / side, y: p.top / side, w: PIN / side, h: PIN / side })),
    ...panel.labels.map((l) => ({ x: l.x - 28 / side, y: l.y - 9 / side, w: 56 / side, h: 18 / side })),
  ];
  return (
    <View style={{ width, height, position: "relative", overflow: "hidden", borderWidth: 1, borderColor: "#D9E3F0", backgroundColor: "#FFFFFF" }}>
      <View style={{ position: "absolute", left: (width - side) / 2, top: (height - side) / 2, width: side, height: side }}>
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
          {/* Rooms are the floor of the plan: walls, stairs and pins sit on top. */}
          {panel.annotations.filter(isRoom).map((a, i) => {
            const b = shapeBox(a);
            return <Rect key={`room-${i}`} x={b.x} y={b.y} width={b.w} height={b.h} fill="#DCE8F7" fillOpacity={0.55} stroke="#002255" strokeWidth={0.006} />;
          })}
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
          .filter((a) => a.type === "rect" && a.label && !isRoom(a))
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
        {panel.annotations
          .filter((a) => isRoom(a) && a.label)
          .map((a, i) => {
            const box = shapeBox(a);
            const width = Math.max(40, Math.min(130, box.w * side - 4));
            const spot = roomNameSpot(box, obstacles, { x: Math.min(width, a.label!.length * 5.2) / 2 / side, y: 7 / side });
            return (
              <Text key={`room-name-${i}`} style={[styles.roomName, { width, left: spot.x * side - width / 2, top: spot.y * side - 6 }]}>
                {a.label}
              </Text>
            );
          })}
        {pins.map((p, i) => (
          <View key={`pin-${i}`} style={[styles.pin, { left: p.left, top: p.top, backgroundColor: p.color }]}>
            <Text style={styles.pinText}>{p.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
