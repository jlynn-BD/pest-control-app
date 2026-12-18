// Ready-made site map symbols (Front Door, Stairs, Attic Access, Garage): drag one onto
// the map and it arrives drawn and named - no drawing, no typing.
//
// A symbol is saved as an ordinary "rect" annotation with a `symbol` field, so moving,
// resizing, undo and sync work as for any shape, and a device still running an older
// copy of the app shows a named box. The drawing is defined here once, as straight
// lines in a unit square, so the app and the PDF draw exactly the same thing.

export type SiteMapSymbolId = "front_door" | "stairs" | "attic_access" | "garage" | "ac_unit" | "electric_panel" | "vent";

export interface SiteMapSymbolDef {
  id: SiteMapSymbolId;
  name: string;
  // Size when first placed, as fractions of the map width.
  width: number;
  height: number;
}

export const SITE_MAP_SYMBOLS: SiteMapSymbolDef[] = [
  { id: "front_door", name: "Front Door", width: 0.13, height: 0.08 },
  { id: "stairs", name: "Stairs", width: 0.11, height: 0.15 },
  { id: "attic_access", name: "Attic Access", width: 0.11, height: 0.11 },
  { id: "garage", name: "Garage", width: 0.22, height: 0.14 },
  { id: "ac_unit", name: "AC Unit", width: 0.09, height: 0.09 },
  { id: "electric_panel", name: "Electric Panel", width: 0.07, height: 0.1 },
  { id: "vent", name: "Vent", width: 0.09, height: 0.09 },
];

export const siteMapSymbol = (id: string | null | undefined) => SITE_MAP_SYMBOLS.find((s) => s.id === id) ?? null;

type Line = { x1: number; y1: number; x2: number; y2: number; accent?: boolean; heavy?: boolean };
type Box = { x: number; y: number; w: number; h: number };

const ink = (x1: number, y1: number, x2: number, y2: number, heavy = false): Line => ({ x1, y1, x2, y2, heavy });
const blue = (x1: number, y1: number, x2: number, y2: number): Line => ({ x1, y1, x2, y2, accent: true });
const outline = () => [ink(0, 0, 1, 0, true), ink(1, 0, 1, 1, true), ink(1, 1, 0, 1, true), ink(0, 1, 0, 0, true)];
// A dashed blue line along a path, as separate dashes (no dash support needed to draw it).
function dashed(point: (t: number) => [number, number], dashes: number): Line[] {
  return Array.from({ length: dashes }, (_, i) => {
    const [x1, y1] = point(i / dashes);
    const [x2, y2] = point((i + 0.6) / dashes);
    return blue(x1, y1, x2, y2);
  });
}
const straight = (ax: number, ay: number, bx: number, by: number, dashes: number) => dashed((t) => [ax + (bx - ax) * t, ay + (by - ay) * t], dashes);

// A circle drawn as short straight sides.
const ring = (r: number, sides = 20): Line[] =>
  Array.from({ length: sides }, (_, i) => {
    const at = (n: number): [number, number] => [0.5 + r * Math.cos((n / sides) * 2 * Math.PI), 0.5 + r * Math.sin((n / sides) * 2 * Math.PI)];
    return ink(...at(i), ...at(i + 1));
  });

// Six arms from the middle, each with a small fork near its tip.
const snowflake = (): Line[] =>
  Array.from({ length: 6 }, (_, i) => {
    const angle = (i * Math.PI) / 3 - Math.PI / 2;
    const at = (r: number, a = angle): [number, number] => [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)];
    return [blue(0.5, 0.5, ...at(0.3)), blue(...at(0.18), ...at(0.27, angle - 0.36)), blue(...at(0.18), ...at(0.27, angle + 0.36))];
  }).flat();

const bolt = (x1: number, y1: number, x2: number, y2: number): Line => ({ x1, y1, x2, y2, accent: true, heavy: true });

// `masks` are painted white first: only the front door needs one, to open the wall it sits in.
const DRAWINGS: Record<SiteMapSymbolId, { masks: Box[]; lines: Line[] }> = {
  // Drawn with its wall along the bottom and the doorway reaching up, into the house.
  front_door: {
    masks: [{ x: 0.3, y: 0.9, w: 0.53, h: 0.18 }],
    lines: [
      ink(0, 1, 0.3, 1, true),
      ink(0.83, 1, 1, 1, true),
      ink(0.3, 1, 0.3, 0, true),
      ink(0.3, 0, 0.83, 0, true),
      ink(0.83, 0, 0.83, 1, true),
      ...straight(0.35, 1, 0.35, 0.2, 5),
      ...dashed((t) => [0.35 + 0.46 * Math.sin((t * Math.PI) / 2), 1 - 0.8 * Math.cos((t * Math.PI) / 2)], 7),
    ],
  },
  stairs: {
    masks: [],
    lines: [
      ...outline(),
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => ink(0, i / 8, 1, i / 8)),
      blue(0.5, 0.85, 0.5, 0.15),
      blue(0.5, 0.15, 0.32, 0.29),
      blue(0.5, 0.15, 0.68, 0.29),
    ],
  },
  attic_access: {
    masks: [],
    lines: [...outline(), ...straight(0, 0, 1, 1, 8), ...straight(1, 0, 0, 1, 8)],
  },
  garage: {
    masks: [],
    lines: [...outline(), ...[1, 2, 3, 4].map((i) => ink(0, i / 5, 1, i / 5))],
  },
  ac_unit: {
    masks: [],
    lines: [...outline(), ...ring(0.39), ...snowflake()],
  },
  electric_panel: {
    masks: [],
    lines: [...outline(), bolt(0.68, 0.14, 0.32, 0.55), bolt(0.32, 0.55, 0.66, 0.47), bolt(0.66, 0.47, 0.3, 0.88)],
  },
  // A framed grille: slats either side of a middle bar.
  vent: {
    masks: [],
    lines: [
      ...outline(),
      ink(0.14, 0.14, 0.86, 0.14),
      ink(0.86, 0.14, 0.86, 0.86),
      ink(0.86, 0.86, 0.14, 0.86),
      ink(0.14, 0.86, 0.14, 0.14),
      ink(0.5, 0.14, 0.5, 0.86),
      ...[1, 2, 3, 4, 5].map((i) => blue(0.14, 0.14 + i * 0.12, 0.86, 0.14 + i * 0.12)),
    ],
  },
};

// Quarter turns, clockwise, within the unit square.
function turn(u: number, v: number, rotation: number): [number, number] {
  const r = ((Math.round(rotation / 90) % 4) + 4) % 4;
  return r === 1 ? [1 - v, u] : r === 2 ? [1 - u, 1 - v] : r === 3 ? [v, 1 - u] : [u, v];
}

// The symbol drawn into a box, in whatever units the box is given in.
export function symbolDrawing(id: string, rotation: number, box: Box): { masks: Box[]; lines: Line[] } | null {
  const def = siteMapSymbol(id);
  if (!def) return null;
  const at = (u: number, v: number): [number, number] => {
    const [a, b] = turn(u, v, rotation);
    return [box.x + a * box.w, box.y + b * box.h];
  };
  return {
    masks: DRAWINGS[def.id].masks.map((m) => {
      const [ax, ay] = at(m.x, m.y);
      const [bx, by] = at(m.x + m.w, m.y + m.h);
      return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
    }),
    lines: DRAWINGS[def.id].lines.map((l) => {
      const [x1, y1] = at(l.x1, l.y1);
      const [x2, y2] = at(l.x2, l.y2);
      return { ...l, x1, y1, x2, y2 };
    }),
  };
}

type Wall = { x1: number; y1: number; x2: number; y2: number };

// A front door on or near a wall that runs level or upright sits in that wall, turned
// to open into the house. Null when there is no such wall within reach.
export function seatDoor(point: { x: number; y: number }, width: number, depth: number, reach: number, walls: Wall[]) {
  const all = walls.flatMap((l) => [l, { x1: l.x2, y1: l.y2, x2: l.x1, y2: l.y1 }]);
  const middle = { x: all.reduce((n, l) => n + l.x1, 0) / (all.length || 1), y: all.reduce((n, l) => n + l.y1, 0) / (all.length || 1) };
  let best: { score: number; level: boolean; at: number; along: number } | null = null;
  for (const l of walls) {
    const dx = Math.abs(l.x2 - l.x1);
    const dy = Math.abs(l.y2 - l.y1);
    const level = dy <= dx * 0.27;
    if (!level && dx > dy * 0.27) continue; // slanted: leave the door where it was dropped
    const length = level ? dx : dy;
    if (length < width * 0.6) continue; // too short to hold a door
    const [p, lo, hi] = level ? [point.x, Math.min(l.x1, l.x2), Math.max(l.x1, l.x2)] : [point.y, Math.min(l.y1, l.y2), Math.max(l.y1, l.y2)];
    const nearest = Math.min(hi, Math.max(lo, p));
    const at = level ? (l.y1 + l.y2) / 2 : (l.x1 + l.x2) / 2;
    const d = Math.hypot(p - nearest, (level ? point.y : point.x) - at);
    // Where two walls meet, the longer one is the likelier place for a door.
    const score = d - Math.min(length, 0.5) * 0.05;
    const along = length >= width ? Math.min(hi - width / 2, Math.max(lo + width / 2, p)) : (lo + hi) / 2;
    if (d <= reach && (!best || score < best.score)) best = { score, level, at, along };
  }
  if (!best) return null;
  if (best.level) {
    const inwardUp = middle.y <= best.at;
    const x1 = best.along - width / 2;
    return { x1, x2: x1 + width, y1: inwardUp ? best.at - depth : best.at, y2: inwardUp ? best.at : best.at + depth, rotation: inwardUp ? 0 : 180 };
  }
  const inwardRight = middle.x >= best.at;
  const y1 = best.along - width / 2;
  return { x1: inwardRight ? best.at : best.at - depth, x2: inwardRight ? best.at + depth : best.at, y1, y2: y1 + width, rotation: inwardRight ? 90 : 270 };
}

export const DOOR_REACH = 0.07; // fraction of what is on screen

// Where a symbol dropped at `point` goes.
export function placeSymbol(
  id: SiteMapSymbolId,
  point: { x: number; y: number },
  zoom: number,
  walls: Wall[],
  grid?: { cell: number; ox: number; oy: number } | null
): { x1: number; y1: number; x2: number; y2: number; rotation: number } {
  const def = siteMapSymbol(id)!;
  const w = def.width / zoom;
  const h = def.height / zoom;
  const seated = id === "front_door" ? seatDoor(point, w, h, DOOR_REACH / zoom, walls) : null;
  if (seated) return seated;
  const snap = (v: number, offset: number, cell: number) => Math.round((v - offset) / cell) * cell + offset;
  const x1 = grid ? snap(point.x - w / 2, grid.ox, grid.cell) : point.x - w / 2;
  const y1 = grid ? snap(point.y - h / 2, grid.oy, grid.cell) : point.y - h / 2;
  return { x1, y1, x2: x1 + w, y2: y1 + h, rotation: 0 };
}

// A quarter turn about the symbol's middle.
export function rotateSymbol(a: { x1: number; y1: number; x2?: number; y2?: number; rotation?: number }) {
  const cx = (a.x1 + (a.x2 ?? a.x1)) / 2;
  const cy = (a.y1 + (a.y2 ?? a.y1)) / 2;
  const w = Math.abs((a.x2 ?? a.x1) - a.x1);
  const h = Math.abs((a.y2 ?? a.y1) - a.y1);
  return { x1: cx - h / 2, y1: cy - w / 2, x2: cx + h / 2, y2: cy + w / 2, rotation: ((a.rotation ?? 0) + 90) % 360 };
}

// Where a shape's name sits, from its top-left corner: where it was dragged to, else
// inside the corner for a plain shape and just underneath for a symbol.
export function captionOffset(a: { symbol?: string; y1: number; y2?: number; labelDx?: number; labelDy?: number }) {
  return { dx: a.labelDx ?? 0, dy: a.labelDy ?? (a.symbol ? Math.abs((a.y2 ?? a.y1) - a.y1) : 0) };
}
