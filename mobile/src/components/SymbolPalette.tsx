import { SITE_MAP_SYMBOLS, SiteMapSymbolId, symbolDrawing } from "@pest-app/shared";
import React, { useMemo, useRef, useState } from "react";
import { PanResponder, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { colors } from "./ui";
import { MEASURE_COLOR } from "./ArrowCanvas";

// The ready-made symbols. Press one and drag it onto the map; a tap drops it in the
// middle of what is showing.

type Point = { x: number; y: number }; // 0-1 within the map on screen

interface Props {
  // The map's drawing surface, to know where on it the finger is.
  canvasRef: React.RefObject<View | null>;
  // While dragging: where the finger is over the map, or null when it is elsewhere.
  onHover: (id: SiteMapSymbolId, at: Point | null) => void;
  onDrop: (id: SiteMapSymbolId, at: Point) => void;
  onTap: (id: SiteMapSymbolId) => void;
}

// Keeps the page from scrolling (and the text from being selected) while a symbol is dragged.
const WEB_DRAG = Platform.OS === "web" ? ({ touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", cursor: "grab" } as object) : null;

function Icon({ id }: { id: SiteMapSymbolId }) {
  const def = SITE_MAP_SYMBOLS.find((s) => s.id === id)!;
  const scale = 36 / Math.max(def.width, def.height);
  const w = def.width * scale;
  const h = def.height * scale;
  const drawing = symbolDrawing(id, 0, { x: (44 - w) / 2, y: (44 - h) / 2, w, h })!;
  return (
    <Svg width={44} height={44}>
      {drawing.masks.map((m, i) => (
        <Rect key={`m${i}`} x={m.x} y={m.y} width={m.w} height={m.h} fill="#ffffff" />
      ))}
      {drawing.lines.map((l, i) => (
        <Line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.accent ? MEASURE_COLOR : colors.text} strokeWidth={l.heavy ? 2 : l.accent ? 1.5 : 1} />
      ))}
    </Svg>
  );
}

function PaletteItem({ id, name, ...props }: Props & { id: SiteMapSymbolId; name: string }) {
  const latest = useRef(props);
  latest.current = props;
  const start = useRef({ x: 0, y: 0 });
  const frame = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  // How far the item has been carried, while it is not yet over the map.
  const [carry, setCarry] = useState<{ x: number; y: number } | null>(null);

  const responder = useMemo(() => {
    const overMap = (pageX: number, pageY: number): Point | null => {
      const f = frame.current;
      if (!f || f.w === 0) return null;
      // Measurements are relative to the window; touches to the page.
      const px = pageX - (Platform.OS === "web" ? window.scrollX : 0);
      const py = pageY - (Platform.OS === "web" ? window.scrollY : 0);
      const at = { x: (px - f.x) / f.w, y: (py - f.y) / f.h };
      return at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1 ? at : null;
    };
    const moved = (pageX: number, pageY: number) => Math.hypot(pageX - start.current.x, pageY - start.current.y) >= 8;
    const finish = () => {
      setCarry(null);
      latest.current.onHover(id, null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        frame.current = null;
        latest.current.canvasRef.current?.measureInWindow((x, y, w, h) => {
          frame.current = { x, y, w, h };
        });
      },
      onPanResponderMove: (e) => {
        const { pageX, pageY } = e.nativeEvent;
        if (!moved(pageX, pageY)) return;
        const at = overMap(pageX, pageY);
        latest.current.onHover(id, at);
        // Over the map the map shows the symbol itself; elsewhere the button follows the finger.
        setCarry(at ? null : { x: pageX - start.current.x, y: pageY - start.current.y });
      },
      onPanResponderRelease: (e) => {
        const { pageX, pageY } = e.nativeEvent;
        finish();
        if (!moved(pageX, pageY)) return latest.current.onTap(id);
        const at = overMap(pageX, pageY);
        if (at) latest.current.onDrop(id, at); // let go anywhere else = changed their mind
      },
      onPanResponderTerminate: finish,
    });
  }, [id]);

  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Add ${name}`}
      style={[styles.item, WEB_DRAG, carry ? [styles.carried, { transform: [{ translateX: carry.x }, { translateY: carry.y }] }] : null]}
    >
      <View pointerEvents="none" style={styles.inner}>
        <Icon id={id} />
        <Text style={styles.name} numberOfLines={2}>
          {name}
        </Text>
      </View>
    </View>
  );
}

export function SymbolPalette(props: Props) {
  return (
    <View style={styles.palette}>
      <Text style={styles.title}>Drag a symbol onto the map</Text>
      <View style={styles.row}>
        {SITE_MAP_SYMBOLS.map((s) => (
          <PaletteItem key={s.id} id={s.id} name={s.name} {...props} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  palette: { marginTop: 10, marginBottom: 10, zIndex: 10 },
  title: { fontSize: 12, fontWeight: "600", color: colors.textMuted, marginBottom: 6 },
  // Four to a row, so each stays big enough to press on a phone.
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  item: { width: "22.6%", borderRadius: 12, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.card, paddingVertical: 6, paddingHorizontal: 2 },
  inner: { alignItems: "center", gap: 2 },
  carried: { opacity: 0.85, zIndex: 20 },
  name: { fontSize: 11, fontWeight: "700", color: colors.text, textAlign: "center" },
});
