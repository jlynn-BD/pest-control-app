// Rooms on a floor plan: a named box. A room is saved as an ordinary "rect" annotation
// with symbol "room", so moving, resizing, undo and sync work as for any shape. Which
// room an issue is in is worked out from where its X is - nothing extra to fill in.

export const ROOM_SYMBOL = "room";

export const ROOM_NAMES = [
  "Living area",
  "Kitchen",
  "Dining room",
  "Bedroom",
  "Bathroom",
  "Laundry",
  "Utility room",
  "Storage room",
  "Office",
  "Hallway",
  "Closet",
  "Garage",
];

type Shape = { type?: string; symbol?: string; label?: string; x1: number; y1: number; x2?: number; y2?: number };
type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

export const isRoom = (a: { type?: string; symbol?: string }) => a.type === "rect" && a.symbol === ROOM_SYMBOL;

export const shapeBox = (a: { x1: number; y1: number; x2?: number; y2?: number }): Box => {
  const x2 = a.x2 ?? a.x1;
  const y2 = a.y2 ?? a.y1;
  return { x: Math.min(a.x1, x2), y: Math.min(a.y1, y2), w: Math.abs(x2 - a.x1), h: Math.abs(y2 - a.y1) };
};

const inside = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

// The name of the room a point is in: the smallest one, when rooms overlap (a closet
// inside a bedroom). Null outside every named room.
export function roomNameAt(annotations: Shape[], point: Point): string | null {
  const found = annotations
    .filter((a) => isRoom(a) && a.label && inside(shapeBox(a), point))
    .sort((a, b) => shapeBox(a).w * shapeBox(a).h - shapeBox(b).w * shapeBox(b).h);
  return found[0]?.label ?? null;
}

// The four sides of every room, for snapping corners together and seating doors.
export function roomWalls(annotations: Shape[]): { id: string; x1: number; y1: number; x2: number; y2: number }[] {
  return annotations.filter(isRoom).flatMap((a, i) => {
    const b = shapeBox(a);
    const [l, t, r, bottom] = [b.x, b.y, b.x + b.w, b.y + b.h];
    return [
      { id: `room-${i}-top`, x1: l, y1: t, x2: r, y2: t },
      { id: `room-${i}-right`, x1: r, y1: t, x2: r, y2: bottom },
      { id: `room-${i}-bottom`, x1: l, y1: bottom, x2: r, y2: bottom },
      { id: `room-${i}-left`, x1: l, y1: t, x2: l, y2: bottom },
    ];
  });
}

// Where to write a room's name: its middle, or the nearest clear spot when stairs,
// another symbol or an issue mark is there. `half` is half the size of the name.
export function roomNameSpot(room: Box, obstacles: Box[], half: { x: number; y: number }): Point {
  const spots = [
    [0.5, 0.5],
    [0.5, 0.25],
    [0.5, 0.75],
    [0.28, 0.5],
    [0.72, 0.5],
    [0.28, 0.25],
    [0.72, 0.25],
    [0.28, 0.75],
    [0.72, 0.75],
    [0.5, 0.12],
    [0.5, 0.88],
  ].map(([u, v]) => ({ x: room.x + u * room.w, y: room.y + v * room.h }));
  const clear = (p: Point) => obstacles.every((o) => p.x + half.x < o.x || p.x - half.x > o.x + o.w || p.y + half.y < o.y || p.y - half.y > o.y + o.h);
  return spots.find(clear) ?? spots[0];
}
