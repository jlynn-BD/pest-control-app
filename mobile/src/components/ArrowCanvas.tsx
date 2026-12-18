import { captionOffset, DEFAULT_SITE_MAP_VIEW, formatFeet, gridFeet, isRoom, resolveGrid, roomNameSpot, roomWalls, shapeBox, symbolDrawing } from "@pest-app/shared";
import type { SiteMapAnnotation, SiteMapAnnotationType, SiteMapGrid, SiteMapView } from "@pest-app/shared";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { LayoutChangeEvent, PanResponder, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line as SvgLine, Polygon, Rect, Text as SvgText } from "react-native-svg";
import { arrowHeadPoints, gridLines, Line, Point } from "../lib/arrowGeometry";
import { API_BASE_URL } from "../api/config";
import { AuthImage } from "./AuthImage";
import { MapScrollbar, SCROLLBAR_THICKNESS } from "./MapScrollbars";
import { colors } from "./ui";

// "marker": tap the map to say where an issue is (the issue's X goes there).
// "room": drag corner to corner to draw a room.
export type SiteMapMode = "view" | "room" | "arrow" | "wall" | "label" | "annotate" | "measure" | "grid" | "pan" | "marker";

// Was previously rendered as an absolutely-positioned overlay INSIDE the
// canvas (bottom edge, full width) - a technician found that box sitting
// over the drawing surface itself would swallow the drag gesture starting
// under it, so drawing through that area silently did nothing. Now a plain
// function SiteMapScreen calls to render a normal line of text above the
// canvas, entirely outside its bounds, so there is no overlay left to
// intercept a touch at all.
export function siteMapHintText(mode: SiteMapMode, annotationType?: SiteMapAnnotationType, chaining = false): string | null {
  switch (mode) {
    case "arrow":
      return "Drag on the image to draw an arrow to the issue";
    case "room":
      return "Drag from one corner of the room to the opposite corner";
    case "wall":
      return chaining
        ? "Tap the next corner. Tap the last corner again when this run of walls is done"
        : "Tap where a wall starts, then tap each corner after it - or press and drag one wall";
    case "marker":
      return "Tap the map where the issue is - an X goes there";
    case "label":
      return "Tap to place a label - or press a label and drag it where it should go";
    case "measure":
      return "Drag from one point to another to measure it - the distance stays on the map";
    case "grid":
      return "Drag the map to move the grid, and use the size buttons to scale it";
    case "pan":
      return "Drag the map to move around it - the sheet has no edge";
    case "annotate":
      if (annotationType === "x") return "Tap to place an X mark";
      if (annotationType === "rect") return "Drag to draw a shape";
      return "Drag to draw an arrow";
    default:
      return null;
  }
}

// Mirrors useSignaturePad's approach (custom SVG + PanResponder, no extra
// native dependency, works on `expo start --web` too). A drag completes a
// line (arrow: becomes a Finding; wall: becomes a structure segment;
// annotate+arrow/rect: becomes a lightweight annotation); a tap in "label"
// mode or "annotate"+X placement completes at a single point instead.
// `completesOnTap` tells the gesture which behavior the current mode/
// sub-type wants, so one responder handles all of them without fighting
// over the touch.
function useSiteMapGesture(
  mode: SiteMapMode,
  completesOnTap: boolean,
  onLineComplete: (start: Point, end: Point) => void,
  onTap: (point: Point) => void,
  // Pulls a point (pixels) onto the grid / a nearby wall end while drawing
  // walls and shapes; `from` is the already-placed start of the line.
  snapPoint?: (p: Point, from?: Point) => Point,
  minLineLength = 12,
  // Tap-to-place walls: the corner the next wall starts from (pixels), and how to change it.
  chain: Point | null = null,
  onChain?: (p: Point | null) => void
) {
  const snapRef = useRef(snapPoint);
  snapRef.current = snapPoint;
  const snap = (p: Point, from?: Point) => (snapRef.current ? snapRef.current(p, from) : p);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const completesOnTapRef = useRef(completesOnTap);
  completesOnTapRef.current = completesOnTap;
  const onLineCompleteRef = useRef(onLineComplete);
  onLineCompleteRef.current = onLineComplete;
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  const startRef = useRef<Point | null>(null);
  // Tap-to-place walls: the corner the next wall will start from. A tap puts the
  // first corner down, each further tap places a wall from the last corner to the
  // tap and carries on from there; tapping the last corner again ends the run. A
  // press-and-drag still draws one wall on its own, as it always did.
  // The corner lives with the owner of the map view (so zooming or moving the map
  // keeps it on the right spot); this mirrors it for the gesture handlers.
  const chainRef = useRef<Point | null>(chain);
  chainRef.current = chain;
  const onChainRef = useRef(onChain);
  onChainRef.current = onChain;
  const pressRawRef = useRef<Point | null>(null);
  const setChain = (p: Point | null) => {
    chainRef.current = p;
    onChainRef.current?.(p);
  };
  const [live, setLive] = useState<{ start: Point; end: Point } | null>(null);
  // Exactly where the pointer is right now (finger or mouse), so the canvas
  // can draw a crosshair there - a fingertip hides the spot it is pointing at.
  const [pointer, setPointer] = useState<Point | null>(null);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => modeRef.current !== "view",
        onMoveShouldSetPanResponder: () => modeRef.current !== "view",
        onPanResponderGrant: (evt) => {
          const raw = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          const p = snap(raw);
          startRef.current = p;
          pressRawRef.current = raw;
          const chain = modeRef.current === "wall" ? chainRef.current : null;
          // While a run is going, holding the finger down aims the next wall from the last corner.
          const aim = chain ? snap(raw, chain) : p;
          setPointer(aim);
          if (!completesOnTapRef.current) setLive(chain ? { start: chain, end: aim } : { start: p, end: p });
        },
        onPanResponderMove: (evt) => {
          const raw = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          const chain = modeRef.current === "wall" ? chainRef.current : null;
          const press = pressRawRef.current;
          // Moved far enough that it is a drag (a new wall of its own), not a tap that continues the run.
          const dragging = !chain || !press || Math.hypot(raw.x - press.x, raw.y - press.y) >= minLineLength;
          if (!dragging && chain) {
            const aim = snap(raw, chain);
            setPointer(aim);
            setLive({ start: chain, end: aim });
            return;
          }
          const here = startRef.current && !completesOnTapRef.current ? snap(raw, startRef.current) : raw;
          setPointer(here);
          if (!startRef.current || completesOnTapRef.current) return;
          setLive({ start: startRef.current, end: here });
        },
        onPanResponderRelease: (evt) => {
          const start = startRef.current;
          startRef.current = null;
          setLive(null);
          setPointer(null);
          if (!start) return;
          const rawEnd = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          if (modeRef.current === "wall") {
            const press = pressRawRef.current ?? rawEnd;
            const chain = chainRef.current;
            if (Math.hypot(rawEnd.x - press.x, rawEnd.y - press.y) < minLineLength) {
              // A tap.
              if (!chain) {
                setChain(snap(press));
                return;
              }
              const corner = snap(press, chain);
              if (Math.hypot(corner.x - chain.x, corner.y - chain.y) < 20) {
                setChain(null); // tapped the last corner again: this run is finished
                return;
              }
              onLineCompleteRef.current(chain, corner);
              setChain(corner);
              return;
            }
            // A drag: one wall from where the finger went down to where it came up.
            setChain(null);
            onLineCompleteRef.current(start, snap(rawEnd, start));
            return;
          }
          const end = completesOnTapRef.current ? rawEnd : snap(rawEnd, start);
          const dist = Math.hypot(end.x - start.x, end.y - start.y);
          if (completesOnTapRef.current) {
            if (dist < minLineLength) onTapRef.current(start);
          } else if (dist >= minLineLength) {
            onLineCompleteRef.current(start, end);
          }
        },
        // Without this, a mostly-vertical drag (e.g. a wall drawn straight
        // down) reads to the parent ScrollView as a scroll gesture partway
        // through, which steals the responder - a technician hit exactly
        // this, a drawn line "cutting off in the middle". Refusing every
        // termination request keeps the whole drag with this canvas once it
        // starts. onPanResponderTerminate is a fallback for termination that
        // can't be refused (e.g. an incoming call) so a stolen gesture at
        // least clears its frozen preview line instead of leaving it stuck.
        onPanResponderTerminationRequest: () => false,
        onPanResponderTerminate: () => {
          startRef.current = null;
          pressRawRef.current = null;
          setLive(null);
          setPointer(null);
        },
      }),
    []
  );

  // Mouse hover (desktop/iPad with a trackpad): follow the cursor before any
  // press so the aim point is visible while choosing where to start.
  const hoverProps =
    Platform.OS === "web"
      ? ({
          onMouseMove: (e: { clientX: number; clientY: number; currentTarget: { getBoundingClientRect: () => DOMRect } }) => {
            if (modeRef.current === "view" || modeRef.current === "pan" || startRef.current) return;
            const r = e.currentTarget.getBoundingClientRect();
            const raw = { x: e.clientX - r.left, y: e.clientY - r.top };
            setPointer(snap(raw, modeRef.current === "wall" ? chainRef.current ?? undefined : undefined));
          },
          onMouseLeave: () => {
            if (!startRef.current) setPointer(null);
          },
        } as object)
      : {};

  return { panHandlers: panResponder.panHandlers, live, pointer, hoverProps };
}

export interface SiteMapArrow {
  id: string;
  startX: number; // normalized 0-1
  startY: number;
  endX: number;
  endY: number;
  label: string;
  severity: string;
}

export interface SiteMapLabel {
  id: string;
  x: number;
  y: number;
  text: string;
}

type WallLine = Line & { id: string };

// A wall is a thin line, too small a target to tap accurately on a touch
// screen - this expands it to a padded rectangle around its bounding box for
// the invisible hit-area Pressable rendered alongside it.
function wallHitRect(l: WallLine, width: number, height: number, pad = 14) {
  const x1 = l.x1 * width;
  const y1 = l.y1 * height;
  const x2 = l.x2 * width;
  const y2 = l.y2 * height;
  return {
    left: Math.min(x1, x2) - pad,
    top: Math.min(y1, y2) - pad,
    width: Math.abs(x2 - x1) + pad * 2,
    height: Math.abs(y2 - y1) + pad * 2,
  };
}

// Same idea as wallHitRect but for an annotation, whose geometry is either a
// single point ("x", x2/y2 unset), a line ("arrow"), or a bounding box
// ("rect") - defaulting the missing corner to the start point makes a
// single formula work for all three.
function annotationHitRect(a: SiteMapAnnotation, width: number, height: number, pad = 14) {
  const x1 = a.x1 * width;
  const y1 = a.y1 * height;
  const x2 = (a.x2 ?? a.x1) * width;
  const y2 = (a.y2 ?? a.y1) * height;
  return {
    left: Math.min(x1, x2) - pad,
    top: Math.min(y1, y2) - pad,
    width: Math.abs(x2 - x1) + pad * 2,
    height: Math.abs(y2 - y1) + pad * 2,
  };
}

// A label is just a point + text, not a box - this gives it a generously
// sized, fixed-size drag target around wherever its chip renders (see the
// labels overlay below), clamped to stay on-screen the same way the chip
// itself is.
function labelHitRect(l: { x: number; y: number }, width: number, height: number) {
  const w = 110;
  const h = 40;
  return {
    left: Math.min(Math.max(l.x * width - 20, 0), Math.max(width - w, 0)),
    top: Math.min(Math.max(l.y * height - 24, 0), Math.max(height - h, 0)),
    width: w,
    height: h,
  };
}

const SEVERITY_COLOR: Record<string, string> = {
  LOW: colors.success,
  MEDIUM: colors.warning,
  HIGH: colors.danger,
  CRITICAL: colors.danger,
};

// A ready-made symbol drawn in its box (see shared siteMapSymbols).
function symbolShapes(a: SiteMapAnnotation, size: { width: number; height: number }) {
  const x2 = a.x2 ?? a.x1;
  const y2 = a.y2 ?? a.y1;
  const drawing = symbolDrawing(a.symbol ?? "", a.rotation ?? 0, {
    x: Math.min(a.x1, x2) * size.width,
    y: Math.min(a.y1, y2) * size.height,
    w: Math.abs(x2 - a.x1) * size.width,
    h: Math.abs(y2 - a.y1) * size.height,
  });
  if (!drawing) return null;
  return (
    <React.Fragment key={`symbol-${a.id}`}>
      {drawing.masks.map((m, i) => (
        <Rect key={`mask-${i}`} x={m.x} y={m.y} width={m.w} height={m.h} fill="#ffffff" />
      ))}
      {drawing.lines.map((l, i) => (
        <SvgLine key={`part-${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.accent ? MEASURE_COLOR : colors.text} strokeWidth={l.heavy ? 2.5 : l.accent ? 2 : 1} strokeLinecap="round" />
      ))}
    </React.Fragment>
  );
}

// On a phone the browser treats a finger drag as "scroll the page" unless the
// element says otherwise - which made the whole screen slide around while
// drawing or dragging a shape. touch-action: none on the drawing surface (and
// the drag handles) keeps those touches for the app. Web only; the phone app
// has no such default.
// Keeps iOS from selecting text / showing the Copy-Look Up callout when a
// finger rests or drags on the map (seen on a technician's iPad).
const NO_SELECT = Platform.OS === "web" ? ({ userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" } as object) : null;
const NO_PAGE_SCROLL = Platform.OS === "web" ? ({ touchAction: "none" } as object) : null;

export type Geometry = { x1: number; y1: number; x2?: number; y2?: number };
type HandleKind = "move" | "p1" | "p2" | "tl" | "tr" | "bl" | "br";

// The sheet has no edge, so nothing is held to the 0-1 square any more; this
// only stops a runaway value (in view units, where 0-1 is what is on screen).
const clamp01 = (n: number) => Math.min(8, Math.max(-7, n));

// ---- Snapping & picking -----------------------------------------------
// Grid cells match the faint background grid (40 minor divisions).
// Pixel distance within which a point is pulled onto a nearby wall end / the
// grid, and the angle (radians) within which a wall is locked level/plumb.
const MAGNET_PX = 14;
const AXIS_LOCK_RAD = (6 * Math.PI) / 180;
// Two wall ends this close (fraction of the map) count as one connected corner.
const CORNER_EPS = 0.006;

type Pt = { x: number; y: number };

// Pulls a point (normalized) onto a nearby wall end if one is within reach,
// otherwise onto the grid. `from` is the fixed other end of the line being
// drawn/edited: when the result is within a few degrees of level or plumb it
// is locked exactly level/plumb.
function snapNormalized(p: Pt, ends: Pt[], width: number, height: number, from?: Pt, grid?: SiteMapGrid): Pt {
  const cell = grid?.cell ?? 1 / 40;
  const ox = grid?.ox ?? 0;
  const oy = grid?.oy ?? 0;
  let best: Pt | null = null;
  let bestD = MAGNET_PX;
  for (const e of ends) {
    const d = Math.hypot((e.x - p.x) * width, (e.y - p.y) * height);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  if (best) return { x: best.x, y: best.y };
  let out = { x: Math.round((p.x - ox) / cell) * cell + ox, y: Math.round((p.y - oy) / cell) * cell + oy };
  if (from) {
    const dx = (p.x - from.x) * width;
    const dy = (p.y - from.y) * height;
    const len = Math.hypot(dx, dy);
    if (len > 8) {
      const ang = Math.atan2(Math.abs(dy), Math.abs(dx));
      if (ang < AXIS_LOCK_RAD) out = { x: out.x, y: from.y };
      else if (Math.PI / 2 - ang < AXIS_LOCK_RAD) out = { x: from.x, y: out.y };
    }
  }
  return { x: clamp01(out.x), y: clamp01(out.y) };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// How far (px) a tap is from a wall / annotation - the real shape, not its
// padded bounding box, so the nearest thing to the finger wins.
// How an annotation counts when working out what a tap is nearest to: a saved
// measurement is a line, like an arrow.
function elementKind(a: { type: SiteMapAnnotationType }): "x" | "arrow" | "rect" {
  return a.type === "measure" ? "arrow" : a.type;
}

function distToElement(
  tapX: number,
  tapY: number,
  g: { x1: number; y1: number; x2?: number; y2?: number },
  type: "wall" | "x" | "arrow" | "rect",
  width: number,
  height: number
): number {
  const x1 = g.x1 * width;
  const y1 = g.y1 * height;
  if (type === "x") return Math.hypot(tapX - x1, tapY - y1);
  const x2 = (g.x2 ?? g.x1) * width;
  const y2 = (g.y2 ?? g.y1) * height;
  if (type !== "rect") return distToSegment(tapX, tapY, x1, y1, x2, y2);
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const inside = tapX >= minX && tapX <= maxX && tapY >= minY && tapY <= maxY;
  const edge = Math.min(
    distToSegment(tapX, tapY, minX, minY, maxX, minY),
    distToSegment(tapX, tapY, maxX, minY, maxX, maxY),
    distToSegment(tapX, tapY, maxX, maxY, minX, maxY),
    distToSegment(tapX, tapY, minX, maxY, minX, minY)
  );
  // Inside a box counts as a modest distance, so a wall or a small shape
  // drawn over a big room is still the one picked when tapped near it.
  return inside ? Math.min(edge, 12) : edge;
}

// New shape geometry after dragging a handle by (dxn, dyn), both as fractions
// of the map size. "move" slides the whole shape but stops at the map edge;
// p1/p2 move one end of a line or arrow; the tl/tr/bl/br corners resize a
// rectangle with the opposite corner held still.
function applyDrag(base: Geometry, kind: HandleKind, dxn: number, dyn: number): Geometry {
  const bx2 = base.x2 ?? base.x1;
  const by2 = base.y2 ?? base.y1;
  const minX = Math.min(base.x1, bx2);
  const maxX = Math.max(base.x1, bx2);
  const minY = Math.min(base.y1, by2);
  const maxY = Math.max(base.y1, by2);
  if (kind === "move") {
    const sx = dxn;
    const sy = dyn;
    return base.x2 === undefined
      ? { x1: base.x1 + sx, y1: base.y1 + sy }
      : { x1: base.x1 + sx, y1: base.y1 + sy, x2: base.x2 + sx, y2: (base.y2 ?? base.y1) + sy };
  }
  if (kind === "p1") return { ...base, x1: clamp01(base.x1 + dxn), y1: clamp01(base.y1 + dyn) };
  if (kind === "p2") return { ...base, x2: clamp01(bx2 + dxn), y2: clamp01(by2 + dyn) };
  // A corner had no lower bound on the resulting size - dragging it past the
  // opposite corner collapsed the box to a sliver (or flipped it inside out),
  // and a small shape's corners sit close enough together that this was easy
  // to trigger by accident while trying to resize one (seen on a
  // technician's iPad: a shape shrank to nothing while being resized).
  // MIN_SIZE keeps a resized rect at least this big (normalized 0-1, so 3%
  // of the map's width/height - small enough to still shrink a shape
  // substantially, big enough to stay visible and grabbable).
  const MIN_SIZE = 0.03;
  const left = kind === "tl" || kind === "bl";
  const top = kind === "tl" || kind === "tr";
  const rawX = (left ? minX : maxX) + dxn;
  const rawY = (top ? minY : maxY) + dyn;
  return {
    x1: clamp01(left ? Math.min(rawX, maxX - MIN_SIZE) : Math.max(rawX, minX + MIN_SIZE)),
    y1: clamp01(top ? Math.min(rawY, maxY - MIN_SIZE) : Math.max(rawY, minY + MIN_SIZE)),
    x2: left ? maxX : minX,
    y2: top ? maxY : minY,
  };
}

// A touch target that reports how far the finger has travelled since it went
// down (dx/dy in pixels) - used for both the resize handles and the "drag the
// shape itself to move it" surface. It refuses to give the gesture up, so a
// drag that drifts vertically can't be stolen by the page scroll.
const AIM_COLOR = "#E67300";
// Distance lines and their readouts.
export const MEASURE_COLOR = "#0079FF";
const ROOM_FILL = "#DCE8F7";

// Mouse users see an open hand over anything draggable.
// Crosshair cursor over the map while a drawing tool is active.
function drawCursor(mode: SiteMapMode): object | null {
  return Platform.OS === "web" ? ({ cursor: mode === "view" ? "default" : mode === "grid" ? "move" : mode === "pan" ? "grab" : "crosshair" } as object) : null;
}

const GRAB_CURSOR = Platform.OS === "web" ? ({ cursor: "grab" } as object) : null;

function DragSurface({
  style,
  onDrag,
  onDrop,
  onCancel,
  onTap,
  children,
  pointerEvents,
}: {
  pointerEvents?: "auto" | "none";
  // A touch that ended without moving: where it landed, inside this surface.
  onTap?: (x: number, y: number) => void;
  style: object;
  onDrag: (dx: number, dy: number) => void;
  onDrop: (dx: number, dy: number) => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const dragRef = useRef(onDrag);
  dragRef.current = onDrag;
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const tapRef = useRef(onTap);
  tapRef.current = onTap;
  const downAt = useRef({ x: 0, y: 0 });
  // Distance travelled is worked out from the finger's position at each
  // event rather than the responder's running totals, which only update on
  // move events - so a quick flick that jumps straight to its end point still
  // reports the right distance.
  const startRef = useRef({ x: 0, y: 0 });
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          startRef.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
          downAt.current = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        },
        onPanResponderMove: (e) => dragRef.current(e.nativeEvent.pageX - startRef.current.x, e.nativeEvent.pageY - startRef.current.y),
        onPanResponderRelease: (e) => {
          const dx = e.nativeEvent.pageX - startRef.current.x;
          const dy = e.nativeEvent.pageY - startRef.current.y;
          dropRef.current(dx, dy);
          if (Math.abs(dx) < 3 && Math.abs(dy) < 3) tapRef.current?.(downAt.current.x, downAt.current.y);
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderTerminate: () => cancelRef.current(),
      }),
    []
  );
  return (
    <View {...responder.panHandlers} pointerEvents={pointerEvents} style={[style, NO_PAGE_SCROLL, GRAB_CURSOR]}>
      {children}
    </View>
  );
}

function SiteMapCanvasInner({
  imageUri,
  arrows,
  savedLines = [],
  pendingLines = [],
  labels = [],
  annotations = [],
  mode = "view",
  annotationType,
  annotationColor,
  onArrowDrawn,
  onWallDrawn,
  onLabelTap,
  onMarkerTap,
  pendingMarker = null,
  onAnnotationDrawn,
  onArrowPress,
  onLabelPress,
  onWallPress,
  onAnnotationPress,
  onAnnotationChange,
  onWallChange,
  onWallsChange,
  onLabelChange,
  onArrowMove,
  onCaptionChange,
  onMeasureDrawn,
  onRoomDrawn,
  onGridChange,
  onPanLive,
  onPanEnd,
  panOnDrag = false,
  grid: gridProp,
  snap = true,
  selectedLabelId = null,
  selectedWallId = null,
  selectedAnnotationId = null,
  chainStart = null,
  onChainChange,
  canvasRef,
  dropPreview = null,
}: {
  // The square drawing surface itself, so a symbol dragged onto it can be placed.
  canvasRef?: React.RefObject<View | null>;
  // The symbol being dragged over the map, shown where it would land.
  dropPreview?: SiteMapAnnotation | null;
  imageUri: string | null;
  arrows: SiteMapArrow[];
  savedLines?: WallLine[];
  pendingLines?: WallLine[];
  labels?: SiteMapLabel[];
  annotations?: SiteMapAnnotation[];
  mode?: SiteMapMode;
  annotationType?: SiteMapAnnotationType;
  annotationColor?: string;
  onArrowDrawn?: (start: Point, end: Point) => void;
  onWallDrawn?: (start: Point, end: Point) => void;
  // Tap-to-place walls: the corner the next wall will start from (0-1 within the
  // current view), and a request to change it (null = the run is over).
  chainStart?: Point | null;
  onChainChange?: (p: Point | null) => void;
  onLabelTap?: (point: Point) => void;
  // "marker" mode: where the issue was tapped (0-1 within the current view), and
  // the spot already tapped but not yet confirmed (shown as an X).
  onMarkerTap?: (point: Point) => void;
  pendingMarker?: Point | null;
  onAnnotationDrawn?: (type: SiteMapAnnotationType, color: string, start: Point, end: Point) => void;
  onArrowPress?: (arrowId: string) => void;
  onLabelPress?: (labelId: string) => void;
  onWallPress?: (wallId: string) => void;
  onAnnotationPress?: (annotationId: string) => void;
  // Called once, when a finger lifts after moving/resizing the selected
  // shape; resolves once the change is saved.
  onAnnotationChange?: (annotationId: string, geometry: Geometry) => Promise<unknown> | void;
  onWallChange?: (wallId: string, geometry: Required<Geometry>) => Promise<unknown> | void;
  // Several walls changed by one drag (a wall end dragged together with the
  // other walls joined to it) - saved as a single edit so Undo reverses it all.
  onWallsChange?: (changes: { id: string; geometry: Required<Geometry> }[]) => Promise<unknown> | void;
  // Pull drawn/dragged points onto the grid and onto nearby wall ends, and
  // lock near-level/plumb walls exactly level/plumb.
  snap?: boolean;
  // The level's layout grid / ruler (see SiteMapGrid). Unset = the default grid.
  grid?: SiteMapGrid;
  // "measure" mode: a distance was dragged out between two points.
  onMeasureDrawn?: (start: Point, end: Point) => void;
  // "room" mode: a room was dragged out corner to corner.
  onRoomDrawn?: (start: Point, end: Point) => void;
  // "grid" mode: the grid was dragged to a new position.
  onGridChange?: (grid: SiteMapGrid) => void;
  // "pan" mode: how far the finger has dragged the map so far (fractions of the
  // view; null when it lets go), and where the drag ended.
  onPanLive?: (delta: { dx: number; dy: number } | null) => void;
  onPanEnd?: (dx: number, dy: number) => void;
  // Dragging empty space moves the sheet even in the normal (view) mode - for
  // screens big enough that the page doesn't need that touch for scrolling.
  panOnDrag?: boolean;
  // Called once, when a finger lifts after dragging the selected label to a
  // new spot - same "commit on drop" shape as onAnnotationChange/onWallChange.
  onLabelChange?: (labelId: string, point: Point) => Promise<unknown> | void;
  // An issue's X + label dragged: its new label spot and X spot.
  onArrowMove?: (arrowId: string, start: Point, end: Point) => void;
  // A shape's name dragged to a new spot on it (offset from the shape's top-left).
  onCaptionChange?: (annotationId: string, offset: { dx: number; dy: number }) => Promise<unknown> | void;
  selectedLabelId?: string | null;
  selectedWallId?: string | null;
  selectedAnnotationId?: string | null;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const grid = gridProp ?? resolveGrid(null);
  // Shape being dragged right now: shown at its in-progress position, and
  // only saved when the finger lifts.
  const [draft, setDraft] = useState<{
    kind: "annotation" | "wall";
    id: string;
    g: Geometry;
    // Walls joined to the one being dragged, moving with it.
    also?: { id: string; g: Required<Geometry> }[];
  } | null>(null);
  // Kept separate from `draft` above - a label's geometry is a bare point
  // (SiteMapLabel has x/y, not the x1/y1/x2/y2 shape walls/annotations use),
  // and dragging one is never happening at the same time as dragging a
  // wall/shape (only one thing is ever selected at once), so there is no
  // need to unify them into one state slot.
  const [draftLabel, setDraftLabel] = useState<{ id: string; x: number; y: number } | null>(null);
  // An issue marker being dragged: how far it has moved (fractions of the map).
  const [draftArrow, setDraftArrow] = useState<{ id: string; dx: number; dy: number } | null>(null);
  // A shape name being dragged right now (offset from the shape's corner).
  const [draftCaption, setDraftCaption] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const shownAnnotations = annotations.map((a) => (draft?.kind === "annotation" && draft.id === a.id ? { ...a, ...draft.g } : a));
  const shownArrows = arrows.map((a) =>
    draftArrow?.id === a.id
      ? { ...a, startX: a.startX + draftArrow.dx, startY: a.startY + draftArrow.dy, endX: a.endX + draftArrow.dx, endY: a.endY + draftArrow.dy }
      : a
  );
  const shownWalls = savedLines.map((l) => {
    if (draft?.kind !== "wall") return l;
    if (draft.id === l.id) return { ...l, ...(draft.g as Required<Geometry>) };
    const joined = draft.also?.find((o) => o.id === l.id);
    return joined ? { ...l, ...joined.g } : l;
  });

  // A length on the map, as feet and inches.
  const lengthText = (x1: number, y1: number, x2: number, y2: number) =>
    size.width === 0 ? "" : formatFeet(gridFeet(grid, x2 - x1, ((y2 - y1) * size.height) / size.width));

  // Every wall end on the map (other than the given wall): what a dragged end
  // can snap to.
  function wallEnds(excludeId?: string): Pt[] {
    const out: Pt[] = [];
    // Room corners count too, so the next room sits flush against its neighbour.
    for (const l of [...savedLines, ...pendingLines, ...roomWalls(annotations.filter((a) => a.id !== excludeId))]) {
      if (l.id === excludeId) continue;
      out.push({ x: l.x1, y: l.y1 }, { x: l.x2, y: l.y2 });
    }
    return out;
  }
  const snapsNow = snap && (mode === "wall" || mode === "measure" || mode === "room" || (mode === "annotate" && annotationType === "rect"));
  // Pixel-space wrapper for the drawing gesture.
  function snapPixels(p: Point, from?: Point): Point {
    if (!snapsNow || size.width === 0 || size.height === 0) return p;
    const n = snapNormalized(
      { x: p.x / size.width, y: p.y / size.height },
      mode === "wall" || mode === "measure" || mode === "room" ? wallEnds() : [],
      size.width,
      size.height,
      from && (mode === "wall" || mode === "measure") ? { x: from.x / size.width, y: from.y / size.height } : undefined,
      grid
    );
    return { x: n.x * size.width, y: n.y * size.height };
  }
  const shownLabels = labels.map((l) => (draftLabel && draftLabel.id === l.id ? { ...l, x: draftLabel.x, y: draftLabel.y } : l));

  // The wall/shape actually nearest a tap (true distance to the line or
  // outline, not its padded bounding box). Overlapping boxes - a short wall
  // inside a room, two walls meeting at a corner - used to hand the tap to
  // whichever box was on top, so the wall you touched often wasn't the one
  // selected. `fallback` is what the touched hit area stood for; it wins when
  // nothing is within reach of the finger.
  function pickAt(
    tapX: number,
    tapY: number,
    fallback: { kind: "wall" | "annotation"; id: string },
    includeWalls: boolean
  ): { kind: "wall" | "annotation"; id: string } {
    const W = size.width;
    const H = size.height;
    let best = fallback;
    let bestD = 44;
    if (includeWalls) {
      for (const l of [...shownWalls, ...pendingLines]) {
        if (l.id === selectedWallId) continue;
        const d = distToElement(tapX, tapY, l, "wall", W, H);
        if (d < bestD) {
          bestD = d;
          best = { kind: "wall", id: l.id };
        }
      }
    }
    for (const a of shownAnnotations) {
      if (mode === "view" && a.id === selectedAnnotationId) continue;
      let d = distToElement(tapX, tapY, a, elementKind(a), W, H);
      // A tap inside a symbol means the symbol, even when it sits on a wall.
      if (a.symbol && !isRoom(a) && d <= 12) d = Math.min(d, 4);
      // A room is the background: anything drawn in it is picked first.
      if (isRoom(a) && d >= 12) d += 1;
      if (d < bestD) {
        bestD = d;
        best = { kind: "annotation", id: a.id };
      }
    }
    return best;
  }
  function selectPicked(pick: { kind: "wall" | "annotation"; id: string }) {
    if (pick.kind === "wall") onWallPress?.(pick.id);
    else onAnnotationPress?.(pick.id);
  }

  function handleLayout(e: LayoutChangeEvent) {
    const { width, height: h } = e.nativeEvent.layout;
    setSize({ width, height: h });
  }

  // Pressing an existing label or issue X always picks it up to drag, whatever
  // drawing tool is on (a Wall tool left on used to make every press start a new
  // wall). The exception is a run of walls being tapped out - that keeps the touch.
  const canGrabItems = mode === "view" || mode === "label" || mode === "annotate" || (mode === "wall" && !chainStart);
  const completesOnTap = mode === "label" || mode === "marker" || (mode === "annotate" && annotationType === "x");

  // With nothing selected for drawing, dragging empty space moves the sheet
  // (grid and drawing together), like dragging a map. Taps on walls and shapes
  // still select them: they claim the touch first.
  const gestureMode: SiteMapMode = mode === "view" && panOnDrag ? "pan" : mode;

  const { panHandlers, live, pointer, hoverProps } = useSiteMapGesture(
    gestureMode,
    completesOnTap,
    (start, end) => {
      if (size.width === 0 || size.height === 0) return;
      const norm = { start: { x: start.x / size.width, y: start.y / size.height }, end: { x: end.x / size.width, y: end.y / size.height } };
      if (mode === "arrow") onArrowDrawn?.(norm.start, norm.end);
      else if (mode === "wall") onWallDrawn?.(norm.start, norm.end);
      else if (mode === "measure") onMeasureDrawn?.(norm.start, norm.end);
      else if (mode === "room") onRoomDrawn?.(norm.start, norm.end);
      else if (gestureMode === "pan") onPanEnd?.(norm.end.x - norm.start.x, norm.end.y - norm.start.y);
      else if (mode === "grid") {
        // Dragging the map slides the grid by the same distance.
        const wrap = (v: number) => ((v % grid.cell) + grid.cell) % grid.cell;
        onGridChange?.({ ...grid, ox: wrap(grid.ox + norm.end.x - norm.start.x), oy: wrap(grid.oy + norm.end.y - norm.start.y) });
      }
      else if (mode === "annotate" && annotationType && annotationType !== "x" && annotationColor) {
        onAnnotationDrawn?.(annotationType, annotationColor, norm.start, norm.end);
      }
    },
    (point) => {
      if (size.width === 0 || size.height === 0) return;
      const norm = { x: point.x / size.width, y: point.y / size.height };
      if (mode === "label") onLabelTap?.(norm);
      else if (mode === "marker") onMarkerTap?.(norm);
      else if (mode === "annotate" && annotationType === "x" && annotationColor) {
        // Tapping an X (or any shape) already on the map picks that one up instead
        // of dropping another X on top of it.
        // (Not a room: an X goes inside those.)
        const hit = shownAnnotations.find((a) => !isRoom(a) && distToElement(point.x, point.y, a, elementKind(a), size.width, size.height) < 28);
        if (hit) onAnnotationPress?.(hit.id);
        else onAnnotationDrawn?.("x", annotationColor, norm, norm);
      }
    },
    snapPixels,
    12,
    chainStart && size.width > 0 ? { x: chainStart.x * size.width, y: chainStart.y * size.height } : null,
    (p) => onChainChange?.(p && size.width > 0 ? { x: p.x / size.width, y: p.y / size.height } : null)
  );
  const chainPx = mode === "wall" && chainStart && size.width > 0 ? { x: chainStart.x * size.width, y: chainStart.y * size.height } : null;

  // While the grid is being dragged it follows the finger; the new position
  // is only saved on release.
  const shownGrid = (() => {
    if (mode !== "grid" || !live || size.width === 0) return grid;
    const wrap = (v: number) => ((v % grid.cell) + grid.cell) % grid.cell;
    return { ...grid, ox: wrap(grid.ox + (live.end.x - live.start.x) / size.width), oy: wrap(grid.oy + (live.end.y - live.start.y) / size.height) };
  })();

  // While the map is being dragged around, tell whoever owns the view so
  // everything follows the finger.
  useEffect(() => {
    if (gestureMode !== "pan") return;
    onPanLive?.(live && size.width > 0 ? { dx: (live.end.x - live.start.x) / size.width, dy: (live.end.y - live.start.y) / size.height } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, gestureMode]);


  // Handles + a move surface for whichever wall/annotation is selected, so a
  // shape can be dragged to a new spot, or an end/corner dragged to resize it,
  // instead of deleting and redrawing it.
  function renderShapeEditor() {
    const W = size.width;
    const H = size.height;
    const selAnn = selectedAnnotationId ? annotations.find((a) => a.id === selectedAnnotationId) : undefined;
    const selWall = !selAnn && selectedWallId ? savedLines.find((l) => l.id === selectedWallId) : undefined;
    const target = selAnn ?? selWall;
    if (!target) return null;
    const kind: "annotation" | "wall" = selAnn ? "annotation" : "wall";
    const base: Geometry = { x1: target.x1, y1: target.y1, x2: (target as Geometry).x2, y2: (target as Geometry).y2 };
    const shown = draft && draft.kind === kind && draft.id === target.id ? draft.g : base;
    const sx2 = shown.x2 ?? shown.x1;
    const sy2 = shown.y2 ?? shown.y1;

    // Where the shape ends up for a drag of this handle: the raw finger
    // movement, pulled onto the grid / a nearby wall end (when snapping is
    // on). A wall end dragged also takes along every wall joined to it.
    const compute = (handle: HandleKind, dx: number, dy: number) => {
      const raw = applyDrag(base, handle, dx / W, dy / H);
      const isLine = selAnn ? selAnn.type === "arrow" || selAnn.type === "measure" : true;
      const isWall = !selAnn;
      const origEnd = handle === "p1" ? { x: base.x1, y: base.y1 } : handle === "p2" ? { x: base.x2 ?? base.x1, y: base.y2 ?? base.y1 } : null;
      // Wall ends other than the one being dragged (and anything joined to it).
      const ends = !isWall
        ? []
        : wallEnds(target.id).filter((e) => !origEnd || Math.hypot(e.x - origEnd.x, e.y - origEnd.y) > CORNER_EPS);
      let g = raw;
      if (snap && (handle === "p1" || handle === "p2") && isLine) {
        const moved = handle === "p1" ? { x: raw.x1, y: raw.y1 } : { x: raw.x2 ?? raw.x1, y: raw.y2 ?? raw.y1 };
        const fixed = handle === "p1" ? { x: base.x2 ?? base.x1, y: base.y2 ?? base.y1 } : { x: base.x1, y: base.y1 };
        const p = snapNormalized(moved, ends, W, H, fixed, grid);
        g = handle === "p1" ? { ...raw, x1: p.x, y1: p.y } : { ...raw, x2: p.x, y2: p.y };
      } else if (snap && (handle === "tl" || handle === "tr" || handle === "bl" || handle === "br")) {
        const p = snapNormalized({ x: raw.x1, y: raw.y1 }, selAnn && isRoom(selAnn) ? wallEnds(target.id) : [], W, H, undefined, grid);
        const x2 = raw.x2 ?? raw.x1;
        const y2 = raw.y2 ?? raw.y1;
        // Skip the snap if it would squash the shape below its minimum size.
        if (Math.abs(p.x - x2) >= 0.03 && Math.abs(p.y - y2) >= 0.03) g = { ...raw, x1: p.x, y1: p.y };
      } else if (snap && handle === "move") {
        // Slide so the shape's first corner / wall end lands on the grid or a wall end.
        const first = { x: raw.x1, y: raw.y1 };
        const p = snapNormalized(first, isWall || (selAnn && isRoom(selAnn)) ? wallEnds(target.id) : [], W, H, undefined, grid);
        g = applyDrag(base, "move", dx / W + (p.x - first.x), dy / H + (p.y - first.y));
      }
      let also: { id: string; g: Required<Geometry> }[] = [];
      if (isWall && origEnd && (handle === "p1" || handle === "p2")) {
        const np = handle === "p1" ? { x: g.x1, y: g.y1 } : { x: g.x2 ?? g.x1, y: g.y2 ?? g.y1 };
        for (const l of savedLines) {
          if (l.id === target.id) continue;
          const j1 = Math.hypot(l.x1 - origEnd.x, l.y1 - origEnd.y) <= CORNER_EPS;
          const j2 = Math.hypot(l.x2 - origEnd.x, l.y2 - origEnd.y) <= CORNER_EPS;
          if (!j1 && !j2) continue;
          also.push({ id: l.id, g: { x1: j1 ? np.x : l.x1, y1: j1 ? np.y : l.y1, x2: j2 ? np.x : l.x2, y2: j2 ? np.y : l.y2 } });
        }
      }
      return { g, also };
    };
    const drag = (handle: HandleKind) => (dx: number, dy: number) => {
      const { g, also } = compute(handle, dx, dy);
      setDraft({ kind, id: target.id, g, also });
    };
    const drop = (handle: HandleKind) => async (dx: number, dy: number) => {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) {
        setDraft(null); // a tap, not a drag
        return;
      }
      const { g, also } = compute(handle, dx, dy);
      setDraft({ kind, id: target.id, g, also });
      try {
        if (kind === "annotation") await onAnnotationChange?.(target.id, g);
        else if (also.length > 0 && onWallsChange) {
          await onWallsChange([{ id: target.id, geometry: g as Required<Geometry> }, ...also.map((o) => ({ id: o.id, geometry: o.g }))]);
        } else await onWallChange?.(target.id, g as Required<Geometry>);
      } finally {
        setDraft(null);
      }
    };
    const cancel = () => setDraft(null);

    const isRect = selAnn?.type === "rect";
    const isPoint = selAnn?.type === "x";
    const minX = Math.min(shown.x1, sx2) * W;
    const maxX = Math.max(shown.x1, sx2) * W;
    const minY = Math.min(shown.y1, sy2) * H;
    const maxY = Math.max(shown.y1, sy2) * H;
    const handles: { key: HandleKind; x: number; y: number }[] = isPoint
      ? []
      : selAnn?.symbol && !isRoom(selAnn)
        ? [{ key: "br", x: maxX + 14, y: maxY + 14 }]
      : isRect
        ? [
            { key: "tl", x: minX, y: minY },
            { key: "tr", x: maxX, y: minY },
            { key: "bl", x: minX, y: maxY },
            { key: "br", x: maxX, y: maxY },
          ]
        : [
            { key: "p1", x: shown.x1 * W, y: shown.y1 * H },
            { key: "p2", x: sx2 * W, y: sy2 * H },
          ];
    const moveRect = selAnn
      ? annotationHitRect({ ...selAnn, ...shown } as SiteMapAnnotation, W, H)
      : wallHitRect({ ...(target as WallLine), ...(shown as Required<Geometry>) }, W, H, 22);

    return (
      <>
        <DragSurface
          style={[styles.wallHitArea, moveRect]}
          onDrag={drag("move")}
          onDrop={drop("move")}
          onCancel={cancel}
          // A tap on the selected item's box that is really nearer a
          // different wall/shape selects that one instead.
          onTap={(x, y) => {
            const tapX = moveRect.left + x;
            const tapY = moveRect.top + y;
            const own = distToElement(tapX, tapY, shown, selAnn ? elementKind(selAnn) : "wall", W, H);
            const pick = pickAt(tapX, tapY, { kind: kind === "annotation" ? "annotation" : "wall", id: target.id }, true);
            if (pick.id === target.id) return;
            const other = pick.kind === "wall" ? shownWalls.find((l) => l.id === pick.id) : shownAnnotations.find((a) => a.id === pick.id);
            if (!other) return;
            const od = distToElement(tapX, tapY, other, pick.kind === "wall" ? "wall" : elementKind(other as SiteMapAnnotation), W, H);
            if (od < own) selectPicked(pick);
          }}
        />
        {handles.map((h) => (
          <DragSurface
            key={h.key}
            style={[styles.handleTouch, { left: h.x - 28, top: h.y - 28 }]}
            onDrag={drag(h.key)}
            onDrop={drop(h.key)}
            onCancel={cancel}
          >
            <View style={styles.handleDot} />
          </DragSurface>
        ))}
      </>
    );
  }

  // A single drag handle over the selected label, so it can be slid to a
  // new spot instead of the old delete-and-recreate-it-elsewhere workaround.
  // Never rendered at the same time as renderShapeEditor's handles - a wall
  // or shape selection always takes priority (matches SiteMapScreen, which
  // only ever keeps one of the three selection ids set at a time).
  function renderLabelDragHandle() {
    if (selectedAnnotationId || selectedWallId || !selectedLabelId) return null;
    const target = labels.find((l) => l.id === selectedLabelId);
    if (!target) return null;
    const shown = draftLabel && draftLabel.id === target.id ? draftLabel : target;

    const drag = (dx: number, dy: number) => {
      const g = applyDrag({ x1: target.x, y1: target.y }, "move", dx / size.width, dy / size.height);
      setDraftLabel({ id: target.id, x: g.x1, y: g.y1 });
    };
    const drop = async (dx: number, dy: number) => {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) {
        setDraftLabel(null); // a tap, not a drag
        return;
      }
      const g = applyDrag({ x1: target.x, y1: target.y }, "move", dx / size.width, dy / size.height);
      setDraftLabel({ id: target.id, x: g.x1, y: g.y1 });
      try {
        await onLabelChange?.(target.id, { x: g.x1, y: g.y1 });
      } finally {
        setDraftLabel(null);
      }
    };
    const cancel = () => setDraftLabel(null);

    // Renders the chip itself (not just an invisible hit-area) so the
    // selected label doesn't disappear now that its own plain Pressable is
    // filtered out of the list below to avoid the two fighting over the
    // touch - same z-order fix as the wall/annotation hit-areas above.
    return (
      <DragSurface style={[styles.structureLabel, styles.structureLabelSelected, labelHitRect(shown, size.width, size.height)]} onDrag={drag} onDrop={drop} onCancel={cancel}>
        <Text style={styles.structureLabelText} numberOfLines={1}>
          {target.text}
        </Text>
      </DragSurface>
    );
  }

  // What a room's name should keep clear of: symbols with their names, issue marks
  // and free labels.
  function roomObstacles() {
    const W = size.width;
    const H = size.height;
    return [
      ...shownAnnotations
        .filter((a) => a.symbol && !isRoom(a))
        .map((a) => {
          const b = shapeBox(a);
          return b;
        }),
      // Shape and symbol names: they start at the shape's left edge (or wherever
      // they were dragged to) and are often wider than the shape.
      ...shownAnnotations
        .filter((a) => a.type === "rect" && a.label && !isRoom(a))
        .map((a) => {
          const offset = captionOffset(annotations.find((x) => x.id === a.id) ?? a);
          return {
            x: Math.min(a.x1, a.x2 ?? a.x1) + offset.dx + 6 / W,
            y: Math.min(a.y1, a.y2 ?? a.y1) + offset.dy + 4 / H,
            w: Math.min(140, a.label!.length * 6.5 + 8) / W,
            h: 16 / H,
          };
        }),
      ...shownArrows.flatMap((a) => [
        { x: a.endX - 12 / W, y: a.endY - 12 / H, w: 24 / W, h: 24 / H },
        { x: a.startX - 40 / W, y: a.startY - 12 / H, w: 80 / W, h: 24 / H },
      ]),
      ...shownLabels.map((l) => ({ x: l.x - 30 / W, y: l.y - 12 / H, w: 60 / W, h: 24 / H })),
    ];
  }

  // Press and drag an issue's label or its X to move the whole marker.
  function arrowDragProps(a: SiteMapArrow) {
    const orig = arrows.find((x) => x.id === a.id) ?? a;
    return {
      pointerEvents: canGrabItems ? ("auto" as const) : ("none" as const),
      onDrag: (dx: number, dy: number) => setDraftArrow({ id: a.id, dx: dx / size.width, dy: dy / size.height }),
      onDrop: (dx: number, dy: number) => {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) {
          setDraftArrow(null);
          return;
        }
        const ndx = dx / size.width;
        const ndy = dy / size.height;
        setDraftArrow(null);
        onArrowMove?.(a.id, { x: orig.startX + ndx, y: orig.startY + ndy }, { x: orig.endX + ndx, y: orig.endY + ndy });
      },
      onCancel: () => setDraftArrow(null),
    };
  }

  // A small length tag sitting beside a line, nudged to the side of it and
  // kept inside the map.
  const lengthTag = (key: string, x1: number, y1: number, x2: number, y2: number, color: string, text = lengthText(x1, y1, x2, y2), emphasis = false) => {
    const W = size.width;
    const H = size.height;
    const px1 = x1 * W;
    const py1 = y1 * H;
    const px2 = x2 * W;
    const py2 = y2 * H;
    const len = Math.hypot(px2 - px1, py2 - py1);
    if (len < 24) return null; // too short to label legibly
    // Big enough to read on a phone; the selected wall's is larger still.
    const fs = emphasis ? 15 : 13;
    const w = text.length * fs * 0.62 + 16;
    const h = fs + 10;
    // Perpendicular, always towards the top of the screen.
    let nx = -(py2 - py1) / len;
    let ny = (px2 - px1) / len;
    if (ny > 0 || (ny === 0 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }
    // Far enough to the side that the tag clears the line, whichever way it runs.
    const d = 6 + (w / 2) * Math.abs(nx) + (h / 2) * Math.abs(ny);
    const cx = Math.min(Math.max((px1 + px2) / 2 + nx * d, w / 2 + 2), W - w / 2 - 2);
    const cy = Math.min(Math.max((py1 + py2) / 2 + ny * d, h / 2 + 2), H - h / 2 - 2);
    return (
      <React.Fragment key={key}>
        <Rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={h / 2} fill="#ffffff" fillOpacity={0.95} stroke={color} strokeWidth={emphasis ? 2 : 1} />
        <SvgText x={cx} y={cy + fs * 0.36} fontSize={fs} fontWeight="700" fontFamily={Platform.OS === "web" ? "-apple-system, system-ui, Helvetica, Arial, sans-serif" : undefined} fill={color} textAnchor="middle">
          {text}
        </SvgText>
      </React.Fragment>
    );
  };

  return (
    <View
      ref={canvasRef}
      style={[styles.container, NO_SELECT, gestureMode !== "view" ? NO_PAGE_SCROLL : null, drawCursor(gestureMode)]}
      onLayout={handleLayout}
      {...panHandlers}
      {...hoverProps}
    >
      {imageUri ? (
        // A photo stored on the server comes back as a path ("/api/media/...")
        // and sits behind login: give it the server's address and load it with
        // the person's access token (AuthImage), or it renders blank on the web.
        <AuthImage uri={imageUri.startsWith("/api/") ? `${API_BASE_URL}${imageUri}` : imageUri} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : null}
      {size.width > 0 ? (
        <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} pointerEvents="none">
          {!imageUri
            ? (() => {
                const lines = gridLines(size.width, size.height, shownGrid.cell, shownGrid.ox, shownGrid.oy);
                return (
                  <>
                    {lines.minor.map((g, i) => (
                      <SvgLine key={`grid-minor-${i}`} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="#D9E3F0" strokeWidth={0.75} />
                    ))}
                    {lines.major.map((g, i) => (
                      <SvgLine key={`grid-major-${i}`} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="#B6C4D8" strokeWidth={1.25} />
                    ))}
                  </>
                );
              })()
            : null}
          {/* Rooms are the floor of the plan: walls, stairs and marks sit on top. */}
          {shownAnnotations.filter(isRoom).map((a) => {
            const b = shapeBox(a);
            const selected = a.id === selectedAnnotationId;
            return (
              <Rect
                key={`room-${a.id}`}
                x={b.x * size.width}
                y={b.y * size.height}
                width={b.w * size.width}
                height={b.h * size.height}
                fill={ROOM_FILL}
                fillOpacity={0.6}
                stroke={selected ? colors.danger : colors.text}
                strokeWidth={selected ? 3 : 2.5}
              />
            );
          })}
          {shownWalls.map((l) => (
            <SvgLine
              key={`wall-${l.id}`}
              x1={l.x1 * size.width}
              y1={l.y1 * size.height}
              x2={l.x2 * size.width}
              y2={l.y2 * size.height}
              stroke={l.id === selectedWallId ? colors.danger : colors.text}
              strokeWidth={l.id === selectedWallId ? 5 : 3}
            />
          ))}
          {pendingLines.map((l) => (
            <SvgLine
              key={`pending-wall-${l.id}`}
              x1={l.x1 * size.width}
              y1={l.y1 * size.height}
              x2={l.x2 * size.width}
              y2={l.y2 * size.height}
              stroke={l.id === selectedWallId ? colors.danger : colors.primary}
              strokeWidth={l.id === selectedWallId ? 5 : 3}
            />
          ))}
          {/* Symbols sit on the walls (a door opens one) and under issue marks. */}
          {shownAnnotations.filter((a) => a.symbol).map((a) => symbolShapes(a, size))}
          {[...shownWalls, ...pendingLines]
            .filter((l) => grid.showLengths || l.id === selectedWallId || (draft?.kind === "wall" && (draft.id === l.id || draft.also?.some((o) => o.id === l.id))))
            .map((l) =>
              l.id === selectedWallId
                ? lengthTag(`wall-len-${l.id}`, l.x1, l.y1, l.x2, l.y2, colors.danger, undefined, true)
                : lengthTag(`wall-len-${l.id}`, l.x1, l.y1, l.x2, l.y2, colors.text)
            )}
          {shownArrows.map((a) => {
            const start = { x: a.startX * size.width, y: a.startY * size.height };
            const end = { x: a.endX * size.width, y: a.endY * size.height };
            const color = SEVERITY_COLOR[a.severity] ?? colors.text;
            return (
              <React.Fragment key={a.id}>
                <SvgLine x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={color} strokeWidth={2} />
                {/* The issue itself: an X right where it is. */}
                <Circle cx={end.x} cy={end.y} r={10} fill="#ffffff" fillOpacity={0.9} stroke={color} strokeWidth={1.5} />
                <SvgLine x1={end.x - 5.5} y1={end.y - 5.5} x2={end.x + 5.5} y2={end.y + 5.5} stroke={color} strokeWidth={3} strokeLinecap="round" />
                <SvgLine x1={end.x - 5.5} y1={end.y + 5.5} x2={end.x + 5.5} y2={end.y - 5.5} stroke={color} strokeWidth={3} strokeLinecap="round" />
              </React.Fragment>
            );
          })}
          {/* Lightweight X-mark/arrow/shape annotations, not tied to a
              Finding - Tate's "sometimes the technician simply needs to
              visually identify an area" ask. */}
          {shownAnnotations.map((a) => {
            const selected = a.id === selectedAnnotationId;
            if (a.type === "x") {
              const cx = a.x1 * size.width;
              const cy = a.y1 * size.height;
              const r = selected ? 10 : 8;
              return (
                <React.Fragment key={`ann-${a.id}`}>
                  <SvgLine x1={cx - r} y1={cy - r} x2={cx + r} y2={cy + r} stroke={a.color} strokeWidth={selected ? 4 : 3} strokeLinecap="round" />
                  <SvgLine x1={cx - r} y1={cy + r} x2={cx + r} y2={cy - r} stroke={a.color} strokeWidth={selected ? 4 : 3} strokeLinecap="round" />
                </React.Fragment>
              );
            }
            if (a.type === "measure") {
              const x1 = a.x1 * size.width;
              const y1 = a.y1 * size.height;
              const x2 = (a.x2 ?? a.x1) * size.width;
              const y2 = (a.y2 ?? a.y1) * size.height;
              const len = Math.hypot(x2 - x1, y2 - y1) || 1;
              // End ticks, square to the line, like a dimension line.
              const tx = (-(y2 - y1) / len) * 6;
              const ty = ((x2 - x1) / len) * 6;
              const sw = selected ? 3 : 2;
              return (
                <React.Fragment key={`ann-${a.id}`}>
                  <SvgLine x1={x1} y1={y1} x2={x2} y2={y2} stroke={a.color} strokeWidth={sw} />
                  <SvgLine x1={x1 - tx} y1={y1 - ty} x2={x1 + tx} y2={y1 + ty} stroke={a.color} strokeWidth={sw} />
                  <SvgLine x1={x2 - tx} y1={y2 - ty} x2={x2 + tx} y2={y2 + ty} stroke={a.color} strokeWidth={sw} />
                  {lengthTag(`ann-len-${a.id}`, a.x1, a.y1, a.x2 ?? a.x1, a.y2 ?? a.y1, a.color)}
                </React.Fragment>
              );
            }
            if (a.type === "arrow") {
              const start = { x: a.x1 * size.width, y: a.y1 * size.height };
              const end = { x: (a.x2 ?? a.x1) * size.width, y: (a.y2 ?? a.y1) * size.height };
              return (
                <React.Fragment key={`ann-${a.id}`}>
                  <SvgLine x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={a.color} strokeWidth={selected ? 4 : 2.5} />
                  <Polygon points={arrowHeadPoints(start, end)} fill={a.color} />
                </React.Fragment>
              );
            }
            const rx1 = Math.min(a.x1, a.x2 ?? a.x1) * size.width;
            const ry1 = Math.min(a.y1, a.y2 ?? a.y1) * size.height;
            const rw = Math.abs((a.x2 ?? a.x1) - a.x1) * size.width;
            const rh = Math.abs((a.y2 ?? a.y1) - a.y1) * size.height;
            // A symbol is already drawn above; only its selection outline goes here.
            if (a.symbol) {
              return selected ? <Rect key={`ann-${a.id}`} x={rx1 - 4} y={ry1 - 4} width={rw + 8} height={rh + 8} stroke={colors.danger} strokeWidth={1.5} strokeDasharray="5,4" fill="none" /> : null;
            }
            return (
              <Rect
                key={`ann-${a.id}`}
                x={rx1}
                y={ry1}
                width={rw}
                height={rh}
                stroke={a.color}
                strokeWidth={selected ? 3 : 2}
                fill={a.color}
                fillOpacity={0.15}
                rx={4}
              />
            );
          })}
          {dropPreview ? symbolShapes(dropPreview, size) : null}
          {live && gestureMode !== "pan" && mode !== "grid" ? (
            mode === "room" ? (
              <Rect
                x={Math.min(live.start.x, live.end.x)}
                y={Math.min(live.start.y, live.end.y)}
                width={Math.abs(live.end.x - live.start.x)}
                height={Math.abs(live.end.y - live.start.y)}
                stroke={colors.text}
                strokeWidth={2.5}
                fill={ROOM_FILL}
                fillOpacity={0.6}
              />
            ) : mode === "annotate" && annotationType === "rect" ? (
              <Rect
                x={Math.min(live.start.x, live.end.x)}
                y={Math.min(live.start.y, live.end.y)}
                width={Math.abs(live.end.x - live.start.x)}
                height={Math.abs(live.end.y - live.start.y)}
                stroke={annotationColor ?? colors.text}
                strokeWidth={2}
                strokeDasharray="4,3"
                fill={annotationColor ?? colors.text}
                fillOpacity={0.12}
                rx={4}
              />
            ) : (
              <>
                <SvgLine
                  x1={live.start.x}
                  y1={live.start.y}
                  x2={live.end.x}
                  y2={live.end.y}
                  stroke={mode === "wall" ? colors.primary : mode === "measure" ? MEASURE_COLOR : mode === "annotate" ? annotationColor ?? colors.text : colors.text}
                  strokeWidth={2.5}
                  strokeDasharray={mode === "wall" ? undefined : "4,3"}
                />
                {(mode === "wall" && grid.showLengths) || mode === "measure"
                  ? lengthTag("live-len", live.start.x / size.width, live.start.y / size.height, live.end.x / size.width, live.end.y / size.height, mode === "measure" ? MEASURE_COLOR : colors.primary)
                  : null}
                {mode === "arrow" || (mode === "annotate" && annotationType === "arrow") ? (
                  <Polygon points={arrowHeadPoints(live.start, live.end)} fill={mode === "annotate" ? annotationColor ?? colors.text : colors.text} />
                ) : null}
              </>
            )
          ) : null}
          {/* Where you are pointing, while a drawing tool is active: a ring at
              the exact spot with guide lines running the full width and height
              of the map. A fingertip hides the spot it touches, but the guide
              lines stick out on every side so the aim point stays readable. */}
          {mode !== "view" && mode !== "grid" && mode !== "pan" && pointer ? (
            <>
              <SvgLine x1={0} y1={pointer.y} x2={size.width} y2={pointer.y} stroke={AIM_COLOR} strokeWidth={1} strokeDasharray="5,4" opacity={0.7} />
              <SvgLine x1={pointer.x} y1={0} x2={pointer.x} y2={size.height} stroke={AIM_COLOR} strokeWidth={1} strokeDasharray="5,4" opacity={0.7} />
              <Circle cx={pointer.x} cy={pointer.y} r={10} stroke={AIM_COLOR} strokeWidth={2} fill="none" />
              <Circle cx={pointer.x} cy={pointer.y} r={2.5} fill={AIM_COLOR} />
            </>
          ) : null}
          {/* The spot just tapped for an issue, waiting to be confirmed. */}
          {pendingMarker && size.width > 0 ? (
            <>
              <Circle cx={pendingMarker.x * size.width} cy={pendingMarker.y * size.height} r={16} fill="#ffffff" fillOpacity={0.92} stroke={colors.danger} strokeWidth={2.5} />
              <SvgLine x1={pendingMarker.x * size.width - 8} y1={pendingMarker.y * size.height - 8} x2={pendingMarker.x * size.width + 8} y2={pendingMarker.y * size.height + 8} stroke={colors.danger} strokeWidth={4} strokeLinecap="round" />
              <SvgLine x1={pendingMarker.x * size.width - 8} y1={pendingMarker.y * size.height + 8} x2={pendingMarker.x * size.width + 8} y2={pendingMarker.y * size.height - 8} stroke={colors.danger} strokeWidth={4} strokeLinecap="round" />
            </>
          ) : null}
          {/* Tap-to-place walls: the corner the next wall starts from, and (with a
              mouse) the wall that tapping at the cursor would place. */}
          {chainPx ? (
            <>
              {!live && pointer ? (
                <>
                  <SvgLine x1={chainPx.x} y1={chainPx.y} x2={pointer.x} y2={pointer.y} stroke={colors.primary} strokeWidth={2.5} strokeDasharray="6,4" />
                  {grid.showLengths ? lengthTag("chain-len", chainPx.x / size.width, chainPx.y / size.height, pointer.x / size.width, pointer.y / size.height, colors.primary) : null}
                </>
              ) : null}
              <Circle cx={chainPx.x} cy={chainPx.y} r={12} stroke={AIM_COLOR} strokeWidth={2.5} fill="#ffffff" fillOpacity={0.95} />
              <Circle cx={chainPx.x} cy={chainPx.y} r={4} fill={AIM_COLOR} />
            </>
          ) : null}
          {/* Where the line/shape/arrow started. */}
          {mode !== "view" && mode !== "grid" && mode !== "pan" && live && (Math.abs(live.end.x - live.start.x) > 1 || Math.abs(live.end.y - live.start.y) > 1) ? (
            <>
              <Circle cx={live.start.x} cy={live.start.y} r={7} stroke={AIM_COLOR} strokeWidth={2} fill="#ffffff" fillOpacity={0.9} />
              <Circle cx={live.start.x} cy={live.start.y} r={2} fill={AIM_COLOR} />
            </>
          ) : null}
        </Svg>
      ) : null}
      {/* Rendered before (so it loses ties to) every other tappable thing
          below - a Finding's touch target is a fixed 120px-wide box
          centered on its arrow's start point, well past what the small
          colored bubble visually shows, so it can fully cover a wall/
          annotation/label placed nearby. A technician hit exactly this:
          an X mark dropped right next to a finding kept opening the
          finding's edit form instead of the X's own "Shape" panel. Placing
          this block first means anything more precisely-targeted underneath
          (a wall, a shape, a label) claims the touch when they overlap; the
          finding bubble still catches everything that isn't. */}
      {size.width > 0
        ? shownArrows.map((a) => {
            const left = Math.min(Math.max(a.startX * size.width - 60, 4), size.width - 124);
            const top = Math.min(Math.max(a.startY * size.height - 14, 4), size.height - 28);
            const orig = arrows.find((x) => x.id === a.id) ?? a;
            const color = SEVERITY_COLOR[a.severity] ?? colors.text;
            // A plain tap opens the issue. (Two markers close together can have
            // overlapping labels, so a tap picks the one whose label is nearest.)
            const dragProps = arrowDragProps(a);
            const pickNearest = (tapX: number, tapY: number) => {
              let best = orig;
              let bestDist = Infinity;
              for (const candidate of arrows) {
                const ddx = candidate.startX * size.width - tapX;
                const ddy = candidate.startY * size.height - tapY;
                const dist = ddx * ddx + ddy * ddy;
                if (dist < bestDist) {
                  bestDist = dist;
                  best = candidate;
                }
              }
              onArrowPress?.(best.id);
            };
            return (
              <React.Fragment key={a.id}>
                <DragSurface
                  {...dragProps}
                  onTap={(x, y) => pickNearest(left + x, top + y)}
                  style={[styles.labelBubble, { left, top, borderColor: color }]}
                >
                  <Text style={styles.labelText} numberOfLines={1}>
                    {a.label}
                  </Text>
                </DragSurface>
                <DragSurface
                  {...dragProps}
                  onTap={() => onArrowPress?.(orig.id)}
                  style={[styles.arrowXGrab, { left: a.endX * size.width - 24, top: a.endY * size.height - 24 }]}
                />
              </React.Fragment>
            );
          })
        : null}
      {size.width > 0 && mode === "view"
        ? [...shownWalls, ...pendingLines].filter((l) => l.id !== selectedWallId).map((l) => (
            <Pressable
              key={`wall-hit-${l.id}`}
              onPress={(e) => {
                const r = wallHitRect(l, size.width, size.height);
                selectPicked(pickAt(r.left + e.nativeEvent.locationX, r.top + e.nativeEvent.locationY, { kind: "wall", id: l.id }, true));
              }}
              style={[styles.wallHitArea, wallHitRect(l, size.width, size.height)]}
            />
          ))
        : null}
      {/* Also active while placing a new X mark (not arrow/rect - those
          complete on a drag, and letting an existing annotation's hit-area
          claim the touch-start would swallow that drag the same way labels
          used to swallow wall-drawing gestures). X placement is a tap, same
          gesture shape as selecting an existing one, so a tap landing on
          top of an already-placed annotation is far more likely to mean
          "that one" than "a new one exactly here" - lets a technician
          clean up a duplicate/misplaced X immediately without first
          backing out of X-mark mode. */}
      {size.width > 0 && (mode === "view" || (mode === "annotate" && annotationType === "x"))
        ? shownAnnotations
            .filter((a) => !(mode === "view" && (a.id === selectedAnnotationId || (a.symbol && !isRoom(a) && onAnnotationChange))))
            // With the X tool on, a tap in a room places the X there.
            .filter((a) => !(mode === "annotate" && isRoom(a)))
            .map((a) => (
            <Pressable
              key={`ann-hit-${a.id}`}
              onPress={(e) => {
                const r = annotationHitRect(a, size.width, size.height);
                selectPicked(
                  pickAt(r.left + e.nativeEvent.locationX, r.top + e.nativeEvent.locationY, { kind: "annotation", id: a.id }, mode === "view")
                );
              }}
              style={[styles.wallHitArea, annotationHitRect(a, size.width, size.height)]}
            />
          ))
        : null}
      {/* A symbol is dragged straight away, no selecting first (not on read-only maps). */}
      {size.width > 0 && mode === "view" && onAnnotationChange
        ? shownAnnotations
            // A room is dragged only once it is selected, so moving the map never moves it.
            .filter((a) => a.symbol && !isRoom(a) && a.id !== selectedAnnotationId)
            .map((a) => {
              const own = annotations.find((x) => x.id === a.id) ?? a;
              const box = annotationHitRect(a, size.width, size.height, 4);
              const moved = (dx: number, dy: number) => applyDrag({ x1: own.x1, y1: own.y1, x2: own.x2, y2: own.y2 }, "move", dx / size.width, dy / size.height);
              return (
                <DragSurface
                  key={`symbol-${a.id}`}
                  style={[styles.wallHitArea, box]}
                  onDrag={(dx, dy) => setDraft({ kind: "annotation", id: a.id, g: moved(dx, dy) })}
                  onDrop={async (dx, dy) => {
                    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) {
                      setDraft(null);
                      onAnnotationPress?.(a.id); // a tap selects it
                      return;
                    }
                    setDraft({ kind: "annotation", id: a.id, g: moved(dx, dy) });
                    try {
                      await onAnnotationChange?.(a.id, moved(dx, dy));
                    } finally {
                      setDraft(null);
                    }
                  }}
                  onCancel={() => setDraft(null)}
                />
              );
            })
        : null}
      {size.width > 0 && mode === "view" ? renderShapeEditor() : null}
      {/* An issue's X inside a symbol (say, in the garage) stays on top of it. */}
      {size.width > 0 && mode === "view" && onAnnotationChange
        ? shownArrows
            .filter((a) =>
              shownAnnotations.some(
                (s) =>
                  s.symbol &&
                  !isRoom(s) &&
                  a.endX >= Math.min(s.x1, s.x2 ?? s.x1) &&
                  a.endX <= Math.max(s.x1, s.x2 ?? s.x1) &&
                  a.endY >= Math.min(s.y1, s.y2 ?? s.y1) &&
                  a.endY <= Math.max(s.y1, s.y2 ?? s.y1)
              )
            )
            .map((a) => (
              <DragSurface
                key={`x-over-symbol-${a.id}`}
                {...arrowDragProps(a)}
                onTap={() => onArrowPress?.(a.id)}
                style={[styles.arrowXGrab, { left: a.endX * size.width - 24, top: a.endY * size.height - 24 }]}
              />
            ))
        : null}
      {size.width > 0 && mode === "view" ? renderLabelDragHandle() : null}
      {/* Room names, in the middle of the room unless stairs or a mark are there.
          Not touchable: a tap goes to the room underneath. */}
      {size.width > 0
        ? shownAnnotations.filter(isRoom).map((a) => {
            const box = shapeBox(a);
            const width = Math.max(44, Math.min(130, box.w * size.width - 4));
            const spot = roomNameSpot(box, roomObstacles(), { x: Math.min(width, 80) / 2 / size.width, y: 9 / size.height });
            return (
              <View key={`room-name-${a.id}`} pointerEvents="none" style={[styles.roomName, { width, left: spot.x * size.width - width / 2, top: spot.y * size.height - 9 }]}>
                <Text style={[styles.roomNameText, a.label ? null : styles.roomNameMissing]} numberOfLines={2}>
                  {a.label || "Name this room"}
                </Text>
              </View>
            );
          })
        : null}
      {/* A shape's own name, if it has one - rendered inside its box so a
          technician doesn't need a separate floating label just to name it
          (see the "Shape" selection panel in SiteMapScreen for editing it).
          Non-interactive: the shape's own hit-area/drag-surface underneath
          already handles taps and drags. */}
      {size.width > 0
        ? shownAnnotations
            .filter((a) => a.type === "rect" && a.label && !isRoom(a))
            .map((a) => {
              const own = annotations.find((x) => x.id === a.id) ?? a;
              const live = draftCaption && draftCaption.id === a.id ? draftCaption : null;
              const rest = captionOffset(own);
              const dx = live ? live.dx : rest.dx;
              const dy = live ? live.dy : rest.dy;
              const left = Math.min(Math.max((Math.min(a.x1, a.x2 ?? a.x1) + dx) * size.width + 6, 2), size.width - 40);
              const top = Math.min(Math.max((Math.min(a.y1, a.y2 ?? a.y1) + dy) * size.height + 4, 2), size.height - 22);
              // Drag a shape's name to wherever it reads best; it keeps its
              // place on the shape if the shape is later moved or resized.
              return (
                <DragSurface
                  key={`ann-caption-${a.id}`}
                  pointerEvents={mode === "view" ? "auto" : "none"}
                  style={[styles.shapeCaption, { left, top }]}
                  onDrag={(ddx, ddy) => setDraftCaption({ id: a.id, dx: rest.dx + ddx / size.width, dy: rest.dy + ddy / size.height })}
                  onDrop={async (ddx, ddy) => {
                    if (Math.abs(ddx) < 4 && Math.abs(ddy) < 4) {
                      setDraftCaption(null);
                      onAnnotationPress?.(a.id); // a tap selects the shape
                      return;
                    }
                    const next = { dx: rest.dx + ddx / size.width, dy: rest.dy + ddy / size.height };
                    setDraftCaption({ id: a.id, ...next });
                    try {
                      await onCaptionChange?.(a.id, next);
                    } finally {
                      setDraftCaption(null);
                    }
                  }}
                  onCancel={() => setDraftCaption(null)}
                >
                  <Text style={styles.shapeCaptionText} numberOfLines={1}>
                    {a.label}
                  </Text>
                </DragSurface>
              );
            })
        : null}
      {/* pointerEvents is forced to "none" while actively drawing (any mode
          but "view") - otherwise an existing label or marker sitting under
          where a technician is trying to draw a new wall/arrow/label
          silently claims that touch before the canvas's own PanResponder
          ever sees it, since a child Pressable wins the touch-responder
          negotiation by default. A technician hit exactly this: dragging
          through a label near the middle of the map did nothing, and
          placing a new marker in that same spot was just as stuck. */}
      {/* The selected label's own Pressable is skipped here - its
          DragSurface (renderLabelDragHandle, above) sits in the exact same
          spot and needs to win the touch, the same reasoning as the wall/
          annotation hit-areas above excluding their own selected item. */}
      {size.width > 0
        ? shownLabels.filter((l) => l.id !== selectedLabelId).map((l) => {
            const original = labels.find((x) => x.id === l.id) ?? l;
            return (
              // Press and drag a label anywhere to move it; a plain tap still
              // opens it for editing. Inert while a drawing tool is active, so
              // a label under the pen never steals the stroke.
              <DragSurface
                key={`label-${l.id}`}
                pointerEvents={canGrabItems ? "auto" : "none"}
                style={[
                  styles.structureLabel,
                  { left: Math.min(Math.max(l.x * size.width - 6, 4), size.width - 100), top: Math.min(Math.max(l.y * size.height - 10, 4), size.height - 22) },
                ]}
                onDrag={(dx, dy) => {
                  const g = applyDrag({ x1: original.x, y1: original.y }, "move", dx / size.width, dy / size.height);
                  setDraftLabel({ id: l.id, x: g.x1, y: g.y1 });
                }}
                onDrop={async (dx, dy) => {
                  if (Math.abs(dx) < 4 && Math.abs(dy) < 4) {
                    setDraftLabel(null);
                    onLabelPress?.(l.id); // a tap, not a drag
                    return;
                  }
                  const g = applyDrag({ x1: original.x, y1: original.y }, "move", dx / size.width, dy / size.height);
                  setDraftLabel({ id: l.id, x: g.x1, y: g.y1 });
                  try {
                    await onLabelChange?.(l.id, { x: g.x1, y: g.y1 });
                  } finally {
                    setDraftLabel(null);
                  }
                }}
                onCancel={() => setDraftLabel(null)}
              >
                <Text style={styles.structureLabelText} numberOfLines={1}>
                  {l.text}
                </Text>
              </DragSurface>
            );
          })
        : null}
    </View>
  );
}

// The map is an endless sheet. SiteMapCanvasInner draws and edits a fixed
// square window (0-1 = what is on screen); this wrapper owns the mapping
// between that window and the sheet: everything is shifted/scaled by the
// current view on the way in, and what the person draws or drags is mapped
// back to sheet coordinates on the way out. A sketch that never leaves the
// original square with the default view passes through unchanged.
export function SiteMapCanvas(
  props: React.ComponentProps<typeof SiteMapCanvasInner> & {
    view?: SiteMapView;
    onViewChange?: (view: SiteMapView) => void;
    showScrollbars?: boolean;
    // Changes when a half-finished run of tapped walls should be dropped (e.g. Undo).
    resetChainSignal?: number;
    onChainActiveChange?: (active: boolean) => void;
  }
) {
  const { view: viewProp, onViewChange, showScrollbars = false, resetChainSignal = 0, onChainActiveChange, ...rest } = props;
  const [panLive, setPanLive] = useState<{ dx: number; dy: number } | null>(null);
  // Tap-to-place walls: the corner the next wall starts from, in map coordinates
  // so it stays put when the map is zoomed or moved.
  const [chainWorld, setChainWorld] = useState<Point | null>(null);
  useEffect(() => {
    if (rest.mode !== "wall") setChainWorld(null);
  }, [rest.mode]);
  useEffect(() => {
    setChainWorld(null);
  }, [resetChainSignal]);
  useEffect(() => {
    onChainActiveChange?.(chainWorld !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainWorld !== null]);
  const base = viewProp ?? DEFAULT_SITE_MAP_VIEW;
  const k = base.zoom;
  // While a drag is moving the map, the view follows the finger.
  const v: SiteMapView = panLive ? { x: base.x - panLive.dx / k, y: base.y - panLive.dy / k, zoom: k } : base;

  const tx = (n: number) => (n - v.x) * k;
  const ty = (n: number) => (n - v.y) * k;
  const ux = (n: number) => n / k + v.x;
  const uy = (n: number) => n / k + v.y;
  const toWorld = (p: Point): Point => ({ x: ux(p.x), y: uy(p.y) });
  const near = (x: number, y: number) => x > -0.1 && x < 1.1 && y > -0.1 && y < 1.1;
  const worldGeometry = (g: Geometry): Geometry => ({
    x1: ux(g.x1),
    y1: uy(g.y1),
    ...(g.x2 !== undefined ? { x2: ux(g.x2) } : {}),
    ...(g.y2 !== undefined ? { y2: uy(g.y2) } : {}),
  });
  const viewLine = <T extends { x1: number; y1: number; x2: number; y2: number }>(l: T): T => ({ ...l, x1: tx(l.x1), y1: ty(l.y1), x2: tx(l.x2), y2: ty(l.y2) });

  const worldGrid = resolveGrid(rest.grid);
  const viewGrid: SiteMapGrid = { ...worldGrid, cell: worldGrid.cell * k, ox: (worldGrid.ox - v.x) * k, oy: (worldGrid.oy - v.y) * k };

  // How far the drawing reaches, for the scroll bars.
  const bounds = (() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const add = (x: number, y: number) => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    };
    for (const l of [...(rest.savedLines ?? []), ...(rest.pendingLines ?? [])]) {
      add(l.x1, l.y1);
      add(l.x2, l.y2);
    }
    for (const l of rest.labels ?? []) add(l.x, l.y);
    for (const a of rest.annotations ?? []) {
      add(a.x1, a.y1);
      add(a.x2 ?? a.x1, a.y2 ?? a.y1);
    }
    return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : { minX: 0, maxX: 1, minY: 0, maxY: 1 };
  })();
  const viewSize = 1 / k;

  const canvas = (
    <SiteMapCanvasInner
      {...rest}
      chainStart={chainWorld ? { x: tx(chainWorld.x), y: ty(chainWorld.y) } : null}
      onChainChange={(p) => setChainWorld(p ? toWorld(p) : null)}
      arrows={(rest.arrows ?? [])
        .map((a) => ({ ...a, startX: tx(a.startX), startY: ty(a.startY), endX: tx(a.endX), endY: ty(a.endY) }))
        .filter((a) => near(a.startX, a.startY) || near(a.endX, a.endY))}
      savedLines={(rest.savedLines ?? []).map(viewLine)}
      pendingLines={(rest.pendingLines ?? []).map(viewLine)}
      labels={(rest.labels ?? []).map((l) => ({ ...l, x: tx(l.x), y: ty(l.y) })).filter((l) => near(l.x, l.y))}
      annotations={(rest.annotations ?? []).map((a) => ({
        ...a,
        x1: tx(a.x1),
        y1: ty(a.y1),
        ...(a.x2 !== undefined ? { x2: tx(a.x2) } : {}),
        ...(a.y2 !== undefined ? { y2: ty(a.y2) } : {}),
        ...(a.labelDx !== undefined ? { labelDx: a.labelDx * k } : {}),
        ...(a.labelDy !== undefined ? { labelDy: a.labelDy * k } : {}),
      }))}
      grid={viewGrid}
      dropPreview={
        rest.dropPreview
          ? { ...rest.dropPreview, x1: tx(rest.dropPreview.x1), y1: ty(rest.dropPreview.y1), x2: tx(rest.dropPreview.x2 ?? rest.dropPreview.x1), y2: ty(rest.dropPreview.y2 ?? rest.dropPreview.y1) }
          : null
      }
      onGridChange={(ng) =>
        rest.onGridChange?.(resolveGrid({ ...worldGrid, cell: ng.cell / k, ox: ng.ox / k + v.x, oy: ng.oy / k + v.y }))
      }
      onPanLive={setPanLive}
      onPanEnd={(dx, dy) => {
        setPanLive(null);
        onViewChange?.({ x: base.x - dx / k, y: base.y - dy / k, zoom: k });
      }}
      onArrowDrawn={rest.onArrowDrawn ? (s, e) => rest.onArrowDrawn!(toWorld(s), toWorld(e)) : undefined}
      onWallDrawn={rest.onWallDrawn ? (s, e) => rest.onWallDrawn!(toWorld(s), toWorld(e)) : undefined}
      onMeasureDrawn={rest.onMeasureDrawn ? (s, e) => rest.onMeasureDrawn!(toWorld(s), toWorld(e)) : undefined}
      onAnnotationDrawn={rest.onAnnotationDrawn ? (t, c, s, e) => rest.onAnnotationDrawn!(t, c, toWorld(s), toWorld(e)) : undefined}
      onLabelTap={rest.onLabelTap ? (p) => rest.onLabelTap!(toWorld(p)) : undefined}
      onMarkerTap={rest.onMarkerTap ? (p) => rest.onMarkerTap!(toWorld(p)) : undefined}
      pendingMarker={rest.pendingMarker ? { x: tx(rest.pendingMarker.x), y: ty(rest.pendingMarker.y) } : null}
      onAnnotationChange={rest.onAnnotationChange ? (id, g) => rest.onAnnotationChange!(id, worldGeometry(g)) : undefined}
      onWallChange={rest.onWallChange ? (id, g) => rest.onWallChange!(id, worldGeometry(g) as Required<Geometry>) : undefined}
      onWallsChange={
        rest.onWallsChange
          ? (changes) => rest.onWallsChange!(changes.map((c) => ({ id: c.id, geometry: worldGeometry(c.geometry) as Required<Geometry> })))
          : undefined
      }
      onLabelChange={rest.onLabelChange ? (id, p) => rest.onLabelChange!(id, toWorld(p)) : undefined}
      onArrowMove={rest.onArrowMove ? (id, st, en) => rest.onArrowMove!(id, toWorld(st), toWorld(en)) : undefined}
      onCaptionChange={rest.onCaptionChange ? (id, o) => rest.onCaptionChange!(id, { dx: o.dx / k, dy: o.dy / k }) : undefined}
    />
  );

  if (!showScrollbars) return canvas;

  // Spreadsheet-style: the map with a scroll bar along the bottom and the right edge.
  const scrollTo = (x: number, y: number) => onViewChange?.({ x, y, zoom: k });
  const wheel =
    Platform.OS === "web"
      ? ({
          // A trackpad's sideways swipe (or Shift + wheel) scrolls the sheet sideways.
          onWheel: (e: { deltaX: number; deltaY: number; shiftKey: boolean }) => {
            const dx = e.deltaX !== 0 ? e.deltaX : e.shiftKey ? e.deltaY : 0;
            if (dx !== 0) scrollTo(base.x + dx / (k * 560), base.y);
          },
        } as object)
      : null;
  return (
    <View style={styles.frame} {...wheel}>
      <View style={styles.frameRow}>
        <View style={styles.frameCanvas}>{canvas}</View>
        <MapScrollbar vertical viewMin={base.y} viewSize={viewSize} contentMin={bounds.minY} contentMax={bounds.maxY} onScroll={(y) => scrollTo(base.x, y)} />
      </View>
      <View style={styles.frameBottom}>
        <View style={styles.frameCanvas}>
          <MapScrollbar viewMin={base.x} viewSize={viewSize} contentMin={bounds.minX} contentMax={bounds.maxX} onScroll={(x) => scrollTo(x, base.y)} />
        </View>
        <View style={{ width: SCROLLBAR_THICKNESS + 6 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: "center", width: "100%", maxWidth: 560 + SCROLLBAR_THICKNESS + 6 },
  frameRow: { flexDirection: "row" },
  frameCanvas: { flex: 1, minWidth: 0 },
  frameBottom: { flexDirection: "row" },
  // Always square, whatever the screen: the PDF report prints this map on a
  // square page, so a map drawn on a wide iPad screen used to come out
  // squeezed sideways. Same shape everywhere = what you draw is what prints.
  container: {
    aspectRatio: 1,
    maxWidth: 560,
    alignSelf: "center",
    width: "100%",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#ffffff",
    overflow: "hidden",
  },
  // Invisible, finger-sized target over an issue marker's X so it can be dragged.
  arrowXGrab: { position: "absolute", width: 48, height: 48, borderRadius: 24 },
  labelBubble: {
    position: "absolute",
    width: 120,
    paddingHorizontal: 6,
    paddingVertical: 3,
    backgroundColor: "rgba(255,255,255,0.92)",
    borderRadius: 6,
    borderWidth: 1.5,
  },
  labelText: { fontSize: 11, fontWeight: "600", color: colors.text },
  structureLabel: {
    position: "absolute",
    // Roomy enough to grab with a finger and drag.
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.chip,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  structureLabelText: { fontSize: 11, fontWeight: "700", color: colors.primaryText },
  structureLabelSelected: { borderWidth: 2, borderColor: colors.danger },
  shapeCaption: {
    position: "absolute",
    maxWidth: 140,
    paddingHorizontal: 4,
    paddingVertical: 1,
    backgroundColor: "rgba(255,255,255,0.85)",
    borderRadius: 3,
  },
  shapeCaptionText: { fontSize: 11, fontWeight: "700", color: colors.text },
  wallHitArea: { position: "absolute" },
  roomName: { position: "absolute", alignItems: "center" },
  roomNameText: { fontSize: 12, fontWeight: "700", color: colors.text, textAlign: "center" },
  roomNameMissing: { color: colors.textMuted, fontStyle: "italic", fontWeight: "500" },
  handleTouch: { position: "absolute", width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  handleDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: "#fff", borderWidth: 4, borderColor: colors.primary },
});
