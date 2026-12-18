import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  applyLevelEdit,
  getSiteMapLevelRank,
  clampZoom,
  DOOR_REACH,
  seatDoor,
  severityForStatus,
  isRoom,
  ROOM_NAMES,
  ROOM_SYMBOL,
  roomNameAt,
  roomWalls,
  DEFAULT_SITE_MAP_VIEW,
  fitView,
  formatFeet,
  getWizardStepStatus,
  gridFeet,
  levelPoints,
  MAX_GRID_CELL,
  MIN_GRID_CELL,
  DEFAULT_SITE_MAP_GRID,
  parseRawSketch,
  placeSymbol,
  resolveGrid,
  rotateSymbol,
  siteMapSymbol,
  SiteMapSymbolId,
  RawLevel,
  RawSketch,
  SITE_MAP_LEVEL_SUGGESTIONS,
  SiteMapAnnotationType,
  SiteMapGrid,
  SiteMapLevel,
  SiteMapView,
  visibleSketch,
} from "@pest-app/shared";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { getCachedProperty, getCachedTemplateSections, isSiteMapSketchDirty, primeCache } from "../../db/cache";
import { pushDirtySketches, saveSketchLocally } from "../../sync/siteMapSync";
import { generateId } from "../../lib/uuid";
import { addLocalFinding, addLocalFindingPhoto, deleteLocalFinding, getLocalInspectionDetail, LocalInspectionDetail, markLocalInspectionMeasured, updateLocalFinding } from "../../db/inspectionStore";
import { deleteFinding, deleteRecommendation } from "../../api/inspections";
import { clearPendingIssue, getPendingIssue, PendingIssue, setPendingIssue } from "../../lib/pendingIssue";
import { PhotoThumb } from "../../components/PhotoThumb";
import { runSync } from "../../sync/syncEngine";
import { deleteSiteMap, uploadSiteMap } from "../../api/properties";
import { parseSiteMapSketch, propertyHasPlan } from "../../lib/siteMapSketch";
import { findChecklistResponseSummary } from "../../lib/checklist";
import { choosePhoto } from "../../lib/photo";
import { ApiError } from "../../api/client";
import { useCompletedLock } from "../../lib/useCompletedLock";
import { InspectionsStackParamList } from "../../navigation/navigationTypes";
import { Geometry, MEASURE_COLOR, siteMapHintText, SiteMapArrow, SiteMapCanvas, SiteMapMode } from "../../components/ArrowCanvas";
import { FindingEditorForm } from "../../components/FindingEditorForm";
import { SymbolPalette } from "../../components/SymbolPalette";
import { Badge, Card, Field, PrimaryButton, colors, fonts } from "../../components/ui";
import type { LocalProperty } from "../../db/types";
import type { Point } from "../../lib/arrowGeometry";

type Props = NativeStackScreenProps<InspectionsStackParamList, "SiteMap">;

// Lightweight X-mark/arrow/shape annotation tools, offered alongside the
// full Finding marker flow - "not every annotation needs to become a full
// detailed finding, sometimes the technician simply needs to visually
// identify an area" (Tate). A small fixed palette rather than a full color
// picker, since the point is speed, not precision.
// Floors without rooms to name.
const isOutdoorLevel = (name: string) => /exterior|outside|yard/i.test(name);

// The map level that goes with each checklist area.
const CATEGORY_LEVEL: Record<string, { pattern: RegExp; name: string }> = {
  EXTERIOR: { pattern: /exterior|outside|yard/i, name: "Exterior" },
  FIRST_FLOOR: { pattern: /1st|first|main|ground/i, name: "1st Floor" },
  SECOND_FLOOR: { pattern: /2nd|second/i, name: "2nd Floor" },
  THIRD_FLOOR: { pattern: /3rd|third/i, name: "3rd Floor" },
  BASEMENT: { pattern: /basement|cellar/i, name: "Basement" },
  ATTIC: { pattern: /attic/i, name: "Attic" },
  CRAWLSPACE: { pattern: /crawl/i, name: "Crawlspace" },
};

// A drawing-tool button: outlined when idle, filled while that tool is in use.
function ToolButton({ title, active, onPress }: { title: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.toolBtn, active && styles.toolBtnOn]}
    >
      <Text style={[styles.toolBtnText, active && styles.toolBtnTextOn]} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

const ANNOTATION_TYPES: { type: SiteMapAnnotationType; label: string }[] = [
  { type: "x", label: "✕ X mark" },
  { type: "arrow", label: "↗ Arrow" },
  { type: "rect", label: "▭ Shape" },
];
const ANNOTATION_COLORS = [
  { label: "Red", value: "#C0392B" },
  { label: "Orange", value: "#E67300" },
  { label: "Yellow", value: "#FFC20D" },
  { label: "Green", value: "#007A66" },
  { label: "Blue", value: "#0079FF" },
];

// Whichever wall/label/annotation was just auto-saved, so a one-tap "Undo"
// can remove it - see the auto-save note below.
type LastAction =
  | { kind: "wall"; id: string }
  | { kind: "label"; id: string; text: string }
  | { kind: "annotation"; id: string; name?: string };

export default function SiteMapScreen({ route, navigation }: Props) {
  // Wide screen (tablet / landscape): the map on the left, and everything that
  // goes with it (selection panels, tools, forms) beside it on the right, so
  // editing never means scrolling away from the map.
  const windowWidth = useWindowDimensions().width;
  const wide = windowWidth >= 900;
  // On a tablet or bigger, dragging the map moves it. On a phone the map fills
  // the screen width and the same drag is how the page scrolls, so there it is
  // the "Move map" button instead.
  const wideEnoughToDrag = windowWidth >= 600;
  const { inspectionId, propertyId, fromChecklistResponseId } = route.params;
  useCompletedLock(inspectionId, navigation);
  // Opened from a property page (no inspection yet): the person is drawing the
  // property's site plan on its own. Everything about findings, markers and the
  // checklist belongs to an inspection, so those parts are left out.
  const propertyOnly = !inspectionId;
  const [detail, setDetail] = useState<LocalInspectionDetail | null>(null);
  const [property, setProperty] = useState<LocalProperty | null>(null);
  const [selectedLevelId, setSelectedLevelId] = useState<string | null>(null);
  const [addingLevel, setAddingLevel] = useState(false);
  const [newLevelName, setNewLevelName] = useState("");
  const [mode, setMode] = useState<SiteMapMode>("view");
  const [pendingLabelPoint, setPendingLabelPoint] = useState<{ x: number; y: number } | null>(null);
  const [labelText, setLabelText] = useState("");
  const [lastAction, setLastAction] = useState<LastAction | null>(null);
  // A just-drawn, not-yet-saved marker position - opens the inline finding
  // editor below the canvas instead of navigating away (Tate: "keep the map
  // visible while entering/editing findings"). Editing an existing marker
  // works the same way, via editingFindingId.
  const [draftArrow, setDraftArrow] = useState<{ start: Point; end: Point } | null>(null);
  const [editingFindingId, setEditingFindingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState<{ id: string; text: string } | null>(null);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [annotationType, setAnnotationType] = useState<SiteMapAnnotationType>("x");
  const [annotationColor, setAnnotationColor] = useState(ANNOTATION_COLORS[0].value);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  // The "Label" field text shown in the Shape panel while a rect shape is
  // selected - seeded from the shape's current label on selection, saved
  // explicitly (not on every keystroke) via handleSaveShapeLabel.
  const [shapeLabelText, setShapeLabelText] = useState("");
  // True only when the Shape panel was opened to NAME a shape (right after
  // drawing one, or by tapping inside it in +Label mode) - so the keyboard
  // comes up ready to type, but a plain tap-to-select (to move/delete) doesn't.
  const [nameAutoFocus, setNameAutoFocus] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmingRemovePhoto, setConfirmingRemovePhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  // Pull drawn/dragged points onto the grid and nearby wall ends.
  const [snap, setSnap] = useState(true);
  // Ready-made symbols: the map's surface (to drop onto) and the one being dragged over it.
  const canvasRef = useRef<View>(null);
  const [dragSymbol, setDragSymbol] = useState<{ id: SiteMapSymbolId; at: Point } | null>(null);
  // The level as it was before each edit, newest last - what Undo steps back
  // through. `undoCount` is just so the button re-renders when it changes.
  const undoStack = useRef<{ levelId: string; level: SiteMapLevel }[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  // Tap-to-place walls: whether a run of tapped corners is going (changes the hint),
  // and a counter that drops a half-finished run (Undo).
  const [wallRun, setWallRun] = useState(false);
  // Placing an issue from the checklist: where on the map it was tapped (map
  // coordinates) before "Yes, place it".
  const [markerPoint, setMarkerPoint] = useState<Point | null>(null);
  // The issue just dropped on the map: kept so it can be undone, or moved by dragging its X.
  const [placedIssue, setPlacedIssue] = useState<{ findingId: string; pending: PendingIssue } | null>(null);
  const [placing, setPlacing] = useState(false);
  const [chainReset, setChainReset] = useState(0);
  // Grid tools: the "each square is N feet" box, and the real length typed in
  // to turn a measured line into the map's scale.
  const [feetText, setFeetText] = useState("");
  // The window onto each level's sheet, remembered while this screen is open
  // (it is just where you are looking, so it is not saved or synced).
  const [views, setViews] = useState<Record<string, SiteMapView>>({});
  // The "Length (feet)" box of the selected wall while it is being typed in.
  const [wallLenText, setWallLenText] = useState<string | null>(null);
  const [knownLengthText, setKnownLengthText] = useState("");
  const [saving, setSaving] = useState(false);
  // This device holds map edits the server hasn't confirmed yet.
  const [sketchPending, setSketchPending] = useState(false);
  const [addingLevelSaving, setAddingLevelSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Collapsed by default (a long checklist is a lot to push the map down by)
  // - Tate: "Site Map + Checklist + Finding Editor, all in one workspace",
  // so this is embedded here rather than behind a separate screen a
  // technician would have to navigate to and back from.
  const [checklistExpanded, setChecklistExpanded] = useState(false);

  const refresh = useCallback(() => {
    const d = inspectionId ? getLocalInspectionDetail(inspectionId) : null;
    setDetail(d);
    const pid = d?.inspection.propertyId ?? propertyId;
    if (pid) {
      const p = getCachedProperty(pid);
      setProperty(p);
      setSketchPending(p ? isSiteMapSketchDirty(p.id) : false);
      const sketch = parseSiteMapSketch(p?.siteMapSketchJson);
      setSelectedLevelId((current) => {
        if (current && sketch.levels.some((l) => l.id === current)) return current;
        return sketch.levels[0]?.id ?? null;
      });
    }
  }, [inspectionId, propertyId]);

  // A property added moments ago (or on another device) may not be in this
  // device's copy yet - fetch the latest once and try again.
  useEffect(() => {
    if (!propertyOnly || !propertyId || getCachedProperty(propertyId)) return;
    primeCache()
      .catch(() => {})
      .finally(refresh);
  }, [propertyOnly, propertyId, refresh]);
  useFocusEffect(
    useCallback(() => {
      refresh();
      // Arriving from "Add to site map" on a checklist issue: the next thing is
      // tapping where it is, so go straight to that.
      const placingIssue = Boolean(inspectionId && fromChecklistResponseId && getPendingIssue(inspectionId, fromChecklistResponseId));
      setMode(placingIssue ? "marker" : "view");
      setMarkerPoint(null);
      if (placingIssue) selectLevelForIssue();
      setPendingLabelPoint(null);
      setAddingLevel(false);
      setEditingLabel(null);
      setSelectedWallId(null);
      setSelectedAnnotationId(null);
      setShapeLabelText("");
      setDraftArrow(null);
      setEditingFindingId(null);
      setLastAction(null);
    }, [refresh, fromChecklistResponseId, inspectionId])
  );

  if (propertyOnly ? !property : !detail) return null;

  const imageUri = property?.siteMapLocalUri || property?.siteMapImageUrl || null;
  const isPhotoMode = Boolean(imageUri);
  const savedSketch = parseSiteMapSketch(property?.siteMapSketchJson);
  // Exterior -> 1st Floor -> ... -> Attic, same fixed sequence as the
  // checklist wizard (Matt: the house should be walked in one consistent
  // order) - not whatever order a technician happened to draw/add levels
  // in, which is all `sortOrder` reflects.
  const levels = [...savedSketch.levels].sort((a, b) => {
    const rankDiff = getSiteMapLevelRank(a.name) - getSiteMapLevelRank(b.name);
    return rankDiff !== 0 ? rankDiff : a.sortOrder - b.sortOrder;
  });
  const selectedLevel = levels.find((l) => l.id === selectedLevelId) ?? null;
  // Photo mode is one flat canvas (no levels); sketch mode needs a level
  // selected before anything can be drawn on it.
  const canDraw = isPhotoMode || Boolean(selectedLevel);
  // Step 1 of an inspection is measuring and mapping the property (confirmed on
  // the inspection page). Until then this screen is only for building the
  // diagram: no finding markers, no checklist.
  const measureFirst = !propertyOnly && !detail?.inspection.measuredAt;
  // The level's layout grid, which is also its ruler (a square = feetPerCell feet).
  const grid = resolveGrid(selectedLevel?.grid);
  // The map is an endless sheet and the screen a window onto it. Until it is
  // moved or zoomed, the window fits everything drawn (the original square when
  // nothing has left it).
  const fit = selectedLevel ? fitView(levelPoints(selectedLevel)) : DEFAULT_SITE_MAP_VIEW;
  const view: SiteMapView = (selectedLevelId ? views[selectedLevelId] : undefined) ?? fit;
  // The finding editor is open (drafting a new marker or editing an
  // existing one) - every other map-editing affordance (drawing walls,
  // placing labels, switching levels) is hidden while it's open, so the
  // technician's attention and the map's state stay on the one thing
  // they're doing, and so a stray tap elsewhere can't swap out the form
  // mid-edit and lose what they've typed.
  const editorOpen = Boolean(draftArrow) || Boolean(editingFindingId);
  const checklistSummary = fromChecklistResponseId && detail
    ? findChecklistResponseSummary(
        fromChecklistResponseId,
        detail.checklistResponses,
        detail.inspection.templateId ? getCachedTemplateSections(detail.inspection.templateId) : []
      )
    : null;

  const pendingIssue = inspectionId && fromChecklistResponseId ? getPendingIssue(inspectionId, fromChecklistResponseId) : null;
  const findings = detail?.findings ?? [];
  const issueFloor = pendingIssue && !isPhotoMode ? issueLevel() : null;
  const wantedLevel = issueFloor && !issueFloor.levelId && !isOutdoorLevel(issueFloor.name) ? issueFloor : null;
  // The room an issue's X is in, on the level the issue was placed on (which is
  // not necessarily the level being shown).
  const roomOf = (id: string) => {
    const f = findings.find((x) => x.id === id);
    if (isPhotoMode || !f || f.floorPlanX == null || f.floorPlanY == null) return null;
    return roomNameAt(levels.find((l) => l.id === f.siteMapLevel)?.annotations ?? [], { x: f.floorPlanX, y: f.floorPlanY });
  };
  const allArrows: SiteMapArrow[] = findings
    .filter((f) => f.floorPlanX != null && f.floorPlanY != null && f.siteMapArrowStartX != null && f.siteMapArrowStartY != null)
    .map((f) => ({
      id: f.id,
      startX: f.siteMapArrowStartX!,
      startY: f.siteMapArrowStartY!,
      endX: f.floorPlanX!,
      endY: f.floorPlanY!,
      label: f.areaLocation,
      severity: f.severity,
    }));
  // In sketch mode an arrow only belongs on the level it was drawn on;
  // in photo mode every arrow shares the one flat canvas.
  const visibleArrows = isPhotoMode ? allArrows : allArrows.filter((a) => findings.find((f) => f.id === a.id)?.siteMapLevel === selectedLevelId);

  const wallCount = selectedLevel?.lines.length ?? 0;
  // Undo is available whenever there is anything on the level to take back -
  // not only after drawing something in this visit (see handleUndo).
  const canUndo =
    undoStack.current.some((u) => u.levelId === selectedLevel?.id) ||
    (selectedLevel ? selectedLevel.lines.length + selectedLevel.annotations.length + selectedLevel.labels.length > 0 : false);
  const roomCount = selectedLevel?.annotations.filter(isRoom).length ?? 0;
  // An indoor floor with no rooms yet: the homeowner couldn't tell where anything is.
  const needsRooms = Boolean(selectedLevel) && !isOutdoorLevel(selectedLevel!.name) && roomCount === 0;
  // The next step, in plain words, for someone who has not drawn on this map before.
  const drawCoach =
    isPhotoMode || editorOpen
      ? null
      : levels.length === 0
        ? "Start by adding a floor: tap + Add level and choose Exterior (the outside of the building), or the floor you are drawing."
        : needsRooms
          ? wallCount === 0
            ? "Draw the first room: drag from one corner to the opposite corner, then pick its name. Add Stairs from the symbols so the homeowner can find their way."
            : "Name the rooms so the homeowner knows where each issue is: tap + Room and drag over each one. Add Stairs from the symbols."
          : roomCount > 0
            ? null
          : wallCount === 0
          ? "Draw the first wall: tap the map where it starts, then tap where it ends (or press and drag). Its length shows beside it. Tap the next corner to keep going."
          : wallCount < 4
            ? "Keep tapping corners - each tap adds a wall. Tap the last corner again to stop. Tap a wall to see its length or change it."
            : null;
  const annotationCount = (selectedLevel?.annotations.length ?? 0) - roomCount;
  const selectedAnnotation = selectedLevel?.annotations.find((a) => a.id === selectedAnnotationId) ?? null;
  const roomSelected = selectedAnnotation ? isRoom(selectedAnnotation) : false;

  // Every checklist step is open (they can be done in any order), so every
  // category is offered here (see ChecklistPanel's allowedCategories prop /
  // ChecklistScreen).
  const wizardStatus = detail?.inspection.templateId
    ? getWizardStepStatus(getCachedTemplateSections(detail.inspection.templateId), detail.checklistResponses, property ?? undefined, detail.sectionSkips)
    : null;
  const unlockedCategories = wizardStatus ? wizardStatus.steps.slice(0, wizardStatus.furthestUnlockedIndex + 1).map((s) => s.category) : [];
  const checklistItemCount = wizardStatus ? wizardStatus.steps.reduce((sum, s) => sum + s.itemsTotal, 0) : 0;
  const checklistAnsweredCount = wizardStatus ? wizardStatus.steps.reduce((sum, s) => sum + s.itemsAnswered, 0) : 0;

  // The map level a checklist issue belongs on (Exterior, 1st Floor, Basement, ...).
  function issueLevel(): { name: string; levelId: string | null } | null {
    if (!inspectionId || !fromChecklistResponseId) return null;
    const d = getLocalInspectionDetail(inspectionId);
    const prop = d ? getCachedProperty(d.inspection.propertyId) : null;
    if (!d || !prop || !d.inspection.templateId) return null;
    const response = d.checklistResponses.find((r) => r.id === fromChecklistResponseId);
    const category = getCachedTemplateSections(d.inspection.templateId).find((s) => s.items.some((i) => i.id === response?.templateItemId))?.category;
    const wanted = category ? CATEGORY_LEVEL[category] : undefined;
    if (!wanted) return null;
    const level = parseSiteMapSketch(prop.siteMapSketchJson).levels.find((l) => wanted.pattern.test(l.name));
    return { name: wanted.name, levelId: level?.id ?? null };
  }

  // So the map opens on the right one.
  function selectLevelForIssue() {
    const levelId = issueLevel()?.levelId;
    if (levelId) setSelectedLevelId(levelId);
  }

  // Tapping the map drops the issue right there - no "is this right?" step. It is
  // saved with its photo and linked to the checklist item; the person can drag
  // the X to a better spot, or Undo, and then goes back to the checklist.
  function handlePlaceIssue(point: Point) {
    const pending = inspectionId && fromChecklistResponseId ? getPendingIssue(inspectionId, fromChecklistResponseId) : null;
    if (!pending || !inspectionId || placing) return;
    setPlacing(true);
    try {
      // The label sits a little up and to the side of the X - toward the middle of
      // the room the X is in, so it doesn't read as belonging to the next one.
      const room = isPhotoMode
        ? undefined
        : selectedLevel?.annotations.find((a) => isRoom(a) && a.x2 != null && a.y2 != null && point.x >= Math.min(a.x1, a.x2) && point.x <= Math.max(a.x1, a.x2) && point.y >= Math.min(a.y1, a.y2) && point.y <= Math.max(a.y1, a.y2));
      const flip = isPhotoMode ? point.x > 0.9 : Boolean(room) && point.x > (room!.x1 + room!.x2!) / 2;
      const down = Boolean(room) && point.y < (room!.y1 + room!.y2!) / 2;
      const dx = flip ? -0.07 : 0.07;
      const dy = down ? 0.07 : -0.07;
      const tail = {
        x: isPhotoMode ? Math.min(0.98, Math.max(0.02, point.x + dx)) : point.x + dx,
        y: isPhotoMode ? Math.min(0.98, Math.max(0.02, point.y + dy)) : point.y + dy,
      };
      const finding = addLocalFinding(inspectionId, {
        areaLocation: checklistSummary?.prompt ?? "Checklist issue",
        locationDetail: null,
        severity: severityForStatus(getLocalInspectionDetail(inspectionId)?.checklistResponses.find((r) => r.id === pending.responseId)?.status),
        description: pending.description,
        lat: null,
        lng: null,
        floorPlanX: point.x,
        floorPlanY: point.y,
        siteMapArrowStartX: tail.x,
        siteMapArrowStartY: tail.y,
        siteMapLevel: isPhotoMode ? null : selectedLevelId,
        checklistResponseId: pending.responseId,
      });
      addLocalFindingPhoto(finding.id, { localUri: pending.photoUri, caption: null, lat: null, lng: null, sortOrder: 0 });
      clearPendingIssue();
      runSync().catch(() => {});
      setPlacedIssue({ findingId: finding.id, pending });
      setMarkerPoint(null);
      setMode("view");
      refresh();
    } finally {
      setPlacing(false);
    }
  }

  // Takes the just-placed issue back off the map and returns to tapping where it goes.
  function handleUndoPlacement() {
    if (!placedIssue) return;
    const { recommendationId } = deleteLocalFinding(placedIssue.findingId);
    deleteFinding(placedIssue.findingId).catch(() => {});
    if (recommendationId) deleteRecommendation(recommendationId).catch(() => {});
    setPendingIssue(placedIssue.pending);
    setPlacedIssue(null);
    setMarkerPoint(null);
    setMode("marker");
    refresh();
  }

  // An issue's X (and its label) dragged to a new spot on the map.
  function handleArrowMove(id: string, start: Point, end: Point) {
    updateLocalFinding(id, { floorPlanX: end.x, floorPlanY: end.y, siteMapArrowStartX: start.x, siteMapArrowStartY: start.y });
    runSync().catch(() => {});
    refresh();
  }

  function handleCancelPlacing() {
    clearPendingIssue();
    navigation.goBack();
  }

  // The map is done: that confirms the property is measured and mapped, which
  // opens the checklist, and starts it.
  function handleContinueToInspection() {
    if (!inspectionId) return;
    markLocalInspectionMeasured(inspectionId);
    runSync().catch(() => {});
    // Straight into the checklist (the first thing to do once the property is
    // mapped); an inspection with no checklist goes back to its page.
    if (detail?.inspection.templateId) navigation.replace("InspectionWizard", { inspectionId });
    else navigation.navigate("InspectionWorkspace", { inspectionId });
  }

  function toggleMode(next: SiteMapMode) {
    setMode((current) => (current === next ? "view" : next));
    setPendingLabelPoint(null);
    setEditingLabel(null);
    setSelectedWallId(null);
    setSelectedAnnotationId(null);
    setShapeLabelText("");
  }

  // Opens the grid tools: drag the map to move the grid, buttons to scale it.
  function toggleGridMode() {
    toggleMode("grid");
    setFeetText(String(Number(grid.feetPerCell.toFixed(3))));
  }

  // Each annotation type gets its own one-tap button (mirroring +Marker/
  // +Wall/+Label) rather than a nested "pick a type, then start drawing"
  // step - tapping "✕ X mark" both switches into annotate mode and picks
  // that type in one go; the color row alongside it can still be changed
  // between draws without leaving the mode.
  function toggleAnnotationType(type: SiteMapAnnotationType) {
    setMode((current) => (current === "annotate" && annotationType === type ? "view" : "annotate"));
    setAnnotationType(type);
    setPendingLabelPoint(null);
    setEditingLabel(null);
    setSelectedWallId(null);
    setSelectedAnnotationId(null);
    setShapeLabelText("");
  }

  // Takes the site-plan photo off the property (the picture is deleted from the
  // server) and goes back to the drawn map. Needs a connection, like uploading.
  async function handleRemovePhoto() {
    if (!property) return;
    setRemovingPhoto(true);
    setError(null);
    try {
      await deleteSiteMap(property.id);
      await primeCache().catch(() => {});
      setConfirmingRemovePhoto(false);
      refresh();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't remove the photo. Check your connection and try again.");
    } finally {
      setRemovingPhoto(false);
    }
  }

  async function handleUpload() {
    if (!property) return;
    const uri = await choosePhoto();
    if (!uri) return;
    setUploading(true);
    setError(null);
    try {
      await uploadSiteMap(property.id, uri);
      setError(null);
      // Pull the new photo down and show it right here, so it's obvious the
      // picture was saved (before, the screen closed and the photo only
      // appeared after the next sync).
      await primeCache().catch(() => {});
      refresh();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Failed to upload site plan");
    } finally {
      setUploading(false);
    }
  }

  // Every map edit goes through here: it is written to this device first
  // (so it works offline and is never lost to a failed request), then pushed
  // to the server in the background, where it's merged per wall/label/shape
  // with whatever other devices saved - see sync/siteMapSync.ts.
  function commitSketch(next: RawSketch): void {
    if (!property) return;
    saveSketchLocally(property.id, next);
    setSketchPending(true);
    refresh();
    pushDirtySketches().finally(() => setSketchPending(isSiteMapSketchDirty(property.id)));
  }

  // Reads the stored sketch fresh rather than from this render's copy, so a
  // background merge that just landed (or a previous edit) is never clobbered.
  function currentRawSketch(): RawSketch {
    return parseRawSketch(property ? getCachedProperty(property.id)?.siteMapSketchJson : null);
  }

  function handleAddLevel(name: string) {
    if (!property || !name.trim()) return;
    const raw = currentRawSketch();
    const newLevel: RawLevel = {
      id: generateId(),
      name: name.trim(),
      sortOrder: raw.levels.length,
      lines: [],
      labels: [],
      annotations: [],
      // A new level follows the property's measurements switch.
      ...(grid.showLengths ? { grid: { ...resolveGrid(null), showLengths: true, updatedAt: Date.now() } } : {}),
    };
    commitSketch({ levels: [...raw.levels, newLevel] });
    setAddingLevel(false);
    setNewLevelName("");
    setSelectedLevelId(newLevel.id);
    // A floor with nothing on it yet: the next thing to do is draw, so start there -
    // rooms indoors, walls outside.
    setMode(isOutdoorLevel(newLevel.name) ? "wall" : "room");
  }

  // Shared by every action that adds/edits/deletes a wall, label or shape:
  // applies the change to the selected level and saves it (see commitSketch).
  // Returns whether it was applied so callers (e.g. the label-edit card) can
  // decide whether to dismiss themselves.
  async function persistSelectedLevel(mutate: (level: SiteMapLevel) => SiteMapLevel): Promise<boolean> {
    if (!property || !selectedLevel) return false;
    const raw = currentRawSketch();
    const rawLevel = raw.levels.find((l) => l.id === selectedLevel.id);
    if (!rawLevel) return false;
    const visibleLevel = visibleSketch({ levels: [rawLevel] }).levels[0];
    undoStack.current.push({ levelId: rawLevel.id, level: visibleLevel });
    if (undoStack.current.length > 40) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
    const edited = applyLevelEdit(rawLevel, mutate(visibleLevel), Date.now());
    commitSketch({ levels: raw.levels.map((l) => (l.id === edited.id ? edited : l)) });
    return true;
  }

  // Undoes whichever wall, label, or annotation was auto-saved most
  // recently - the safety net Jaida asked for once saving stopped being a
  // manual step: one tap removes exactly the thing that was just added,
  // without having to hunt for it on the canvas.
  async function handleUndoLastAction() {
    if (!lastAction) return;
    handleUndo();
    setLastAction(null);
  }

  // Steps the selected level back to how it was before its latest change -
  // moves, resizes, deletes and recolours as well as additions. Anything
  // restored is saved (and synced) as a fresh edit.
  function handleUndo() {
    if (!property || !selectedLevel) return;
    const stack = undoStack.current;
    let i = stack.length - 1;
    while (i >= 0 && stack[i].levelId !== selectedLevel.id) i--;
    if (i < 0) {
      // Nothing drawn since this screen was opened (the step-back history isn't
      // kept between visits), but Undo must still work on what's already there:
      // take off the newest wall, else the newest shape, else the newest label.
      if (selectedLevel.lines.length > 0) {
        persistSelectedLevel((l) => ({ ...l, lines: l.lines.slice(0, -1) }));
      } else if (selectedLevel.annotations.length > 0) {
        persistSelectedLevel((l) => ({ ...l, annotations: l.annotations.slice(0, -1) }));
      } else if (selectedLevel.labels.length > 0) {
        persistSelectedLevel((l) => ({ ...l, labels: l.labels.slice(0, -1) }));
      }
      // persistSelectedLevel logged the pre-removal state as a step; drop it, or the
      // next Undo would just put this wall back instead of removing the one before it.
      stack.pop();
      setUndoCount(stack.length);
      setChainReset((n) => n + 1);
      setSelectedWallId(null);
      setSelectedAnnotationId(null);
      setShapeLabelText("");
      setLastAction(null);
      return;
    }
    const [{ level }] = stack.splice(i, 1);
    setUndoCount(stack.length);
    setChainReset((n) => n + 1);
    const raw = currentRawSketch();
    const rawLevel = raw.levels.find((l) => l.id === selectedLevel.id);
    if (!rawLevel) return;
    // A level that had no grid of its own goes back to the default one.
    const edited = applyLevelEdit(rawLevel, { ...level, grid: level.grid ?? resolveGrid(null) }, Date.now());
    commitSketch({ levels: raw.levels.map((l) => (l.id === edited.id ? edited : l)) });
    // Whatever was selected may no longer exist.
    if (selectedWallId && !level.lines.some((l) => l.id === selectedWallId)) setSelectedWallId(null);
    if (selectedAnnotationId && !level.annotations.some((a) => a.id === selectedAnnotationId)) {
      setSelectedAnnotationId(null);
      setShapeLabelText("");
    }
    setEditingLabel((cur) => (cur && !level.labels.some((l) => l.id === cur.id) ? null : cur));
  }

  async function handleWallDrawn(start: Point, end: Point) {
    const id = generateId();
    const ok = await persistSelectedLevel((l) => ({ ...l, lines: [...l.lines, { id, x1: start.x, y1: start.y, x2: end.x, y2: end.y }] }));
    if (ok) setLastAction({ kind: "wall", id });
  }

  // A technician stays in "+Wall" mode after drawing one segment, ready to
  // draw the next - which meant the just-drawn wall wasn't tappable yet (its
  // hit-area only appears in view mode) and the "✓ Wall saved / Undo" card
  // only ever remembers the single most recent action, so it stops covering
  // an earlier segment the moment a second one is drawn. This link stays
  // available the whole time wall mode is active, always targeting whichever
  // segment on this level was drawn last, regardless of what else happened
  // since - the reliable "get rid of the last one" a technician asked for.
  function handleDeleteLastWall() {
    persistSelectedLevel((l) => ({ ...l, lines: l.lines.slice(0, -1) }));
    setLastAction((current) => (current?.kind === "wall" ? null : current));
  }

  async function handleAnnotationDrawn(type: SiteMapAnnotationType, color: string, start: Point, end: Point) {
    const id = generateId();
    const annotation = type === "x" ? { id, type, color, x1: start.x, y1: start.y } : { id, type, color, x1: start.x, y1: start.y, x2: end.x, y2: end.y };
    const ok = await persistSelectedLevel((l) => ({ ...l, annotations: [...l.annotations, annotation] }));
    if (!ok) return;
    // A freshly drawn shape opens straight into its Name field, so labelling
    // it is the very next step - no separate floating label to place on top.
    if (type === "rect") selectShapeForNaming(id, "");
    else setLastAction({ kind: "annotation", id });
  }

  // A room dragged out on the map; its name is picked next, from the card that opens.
  async function handleRoomDrawn(start: Point, end: Point) {
    // A slip of the finger, not a room.
    if (Math.abs(end.x - start.x) < grid.cell * 1.5 || Math.abs(end.y - start.y) < grid.cell * 1.5) return;
    const id = generateId();
    const ok = await persistSelectedLevel((l) => ({
      ...l,
      annotations: [...l.annotations, { id, type: "rect", color: "#002255", symbol: ROOM_SYMBOL, x1: start.x, y1: start.y, x2: end.x, y2: end.y }],
    }));
    if (!ok) return;
    selectShapeForNaming(id, "");
    setNameAutoFocus(false);
  }

  function handleNameRoom(name: string) {
    const id = selectedAnnotationId;
    if (!id) return;
    setShapeLabelText(name);
    persistSelectedLevel((l) => ({ ...l, annotations: l.annotations.map((a) => (a.id === id ? { ...a, label: name } : a)) }));
  }

  function handleAddAnotherRoom() {
    handleSaveShapeLabel();
    setSelectedAnnotationId(null);
    setShapeLabelText("");
    setMode("room");
  }

  // Where a symbol would go for a finger at `at` (0-1 within the map on screen).
  function symbolAt(id: SiteMapSymbolId, at: Point) {
    const point = { x: view.x + at.x / view.zoom, y: view.y + at.y / view.zoom };
    return placeSymbol(id, point, view.zoom, [...(selectedLevel?.lines ?? []), ...roomWalls(selectedLevel?.annotations ?? [])], snap ? grid : null);
  }

  // A ready-made symbol put on the map: drawn and named already, so there is nothing
  // more to do. Tapping it later offers turn, resize and delete.
  async function handleAddSymbol(symbol: SiteMapSymbolId, at: Point) {
    const def = siteMapSymbol(symbol);
    if (!def) return;
    const id = generateId();
    const place = symbolAt(symbol, at);
    const ok = await persistSelectedLevel((l) => ({
      ...l,
      annotations: [...l.annotations, { id, type: "rect", color: "#002255", label: def.name, symbol, ...place }],
    }));
    if (!ok) return;
    // Put down any drawing tool, so the next touch moves things rather than drawing.
    setMode("view");
    setPendingLabelPoint(null);
    setEditingLabel(null);
    setSelectedWallId(null);
    setSelectedAnnotationId(null);
    setShapeLabelText("");
    setLastAction({ kind: "annotation", id, name: def.name });
  }

  function handleRotateSymbol() {
    const id = selectedAnnotationId;
    if (!id) return;
    persistSelectedLevel((l) => ({ ...l, annotations: l.annotations.map((a) => (a.id === id ? { ...a, ...rotateSymbol(a) } : a)) }));
  }

  function selectShapeForNaming(id: string, currentName: string) {
    setMode("view");
    setPendingLabelPoint(null);
    setEditingLabel(null);
    setSelectedWallId(null);
    setLastAction(null);
    setSelectedAnnotationId(id);
    setShapeLabelText(currentName);
    setNameAutoFocus(true);
  }

  // In +Label mode, a tap that lands inside a shape names THAT shape rather
  // than dropping a second box on top of it. Returns whether it did.
  function nameShapeAt(point: Point): boolean {
    const PAD = 0.02;
    let best: { id: string; label: string; area: number } | null = null;
    for (const a of selectedLevel?.annotations ?? []) {
      if (a.type !== "rect" || a.symbol || a.x2 == null || a.y2 == null) continue;
      const minX = Math.min(a.x1, a.x2) - PAD;
      const maxX = Math.max(a.x1, a.x2) + PAD;
      const minY = Math.min(a.y1, a.y2) - PAD;
      const maxY = Math.max(a.y1, a.y2) + PAD;
      if (point.x < minX || point.x > maxX || point.y < minY || point.y > maxY) continue;
      const area = (maxX - minX) * (maxY - minY);
      if (!best || area < best.area) best = { id: a.id, label: a.label ?? "", area };
    }
    if (!best) return false;
    selectShapeForNaming(best.id, best.label);
    return true;
  }

  function handleDeleteSavedAnnotation(id: string) {
    persistSelectedLevel((l) => ({ ...l, annotations: l.annotations.filter((a) => a.id !== id) }));
  }

  // Tapping an annotation directly on the canvas (view mode only) selects
  // it and shows a small Delete action, mirroring how walls are selected -
  // there's no text to edit on an annotation, only geometry/color, so
  // Delete (draw a fresh one to replace it) is the whole affordance.
  function handleAnnotationPress(id: string) {
    if (editorOpen) return;
    // Picked up while an X/arrow/shape tool is on: stop drawing so it can be dragged.
    setMode((m) => (m === "annotate" ? "view" : m));
    setSelectedWallId(null);
    setSelectedAnnotationId(id);
    setShapeLabelText(selectedLevel?.annotations.find((a) => a.id === id)?.label ?? "");
    setNameAutoFocus(false);
  }

  function handleDeleteSelectedAnnotation() {
    if (!selectedAnnotationId) return;
    handleDeleteSavedAnnotation(selectedAnnotationId);
    setSelectedAnnotationId(null);
    setShapeLabelText("");
  }

  // Saves the shape's own name directly on it - lets a technician label a
  // shape ("Garage", "Porch") without placing a separate floating Label on
  // top of it, which was hard to reposition (see the Shape panel below).
  function handleSaveShapeLabel() {
    const id = selectedAnnotationId;
    if (!id) return;
    const text = shapeLabelText.trim();
    if (text === (selectedLevel?.annotations.find((a) => a.id === id)?.label ?? "")) return;
    persistSelectedLevel((l) => ({
      ...l,
      annotations: l.annotations.map((a) => (a.id === id ? { ...a, label: text || undefined } : a)),
    }));
  }

  // Moving the selected label to a new spot on the map - the fix for a
  // label that could be renamed but never repositioned, which made
  // technicians delete-and-recreate one just to move it (see ArrowCanvas's
  // renderLabelDragHandle).
  function handleUpdateLabelPosition(id: string, point: Point) {
    return persistSelectedLevel((l) => ({
      ...l,
      labels: l.labels.map((label) => (label.id === id ? { ...label, x: point.x, y: point.y } : label)),
    }));
  }

  // A shape's name dragged to a new spot (stored as an offset from the shape).
  function handleUpdateCaption(id: string, offset: { dx: number; dy: number }) {
    return persistSelectedLevel((l) => ({
      ...l,
      annotations: l.annotations.map((a) => (a.id === id ? { ...a, labelDx: offset.dx, labelDy: offset.dy } : a)),
    }));
  }

  // Moving or resizing a selected shape: called once when the finger lifts,
  // and saved like every other edit on this screen.
  function handleUpdateAnnotation(id: string, g: Geometry) {
    return persistSelectedLevel((l) => ({
      ...l,
      annotations: l.annotations.map((a) => {
        if (a.id !== id) return a;
        if (a.type === "x") return { ...a, x1: g.x1, y1: g.y1 };
        const next = { ...a, x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 };
        // A front door that was moved (not resized) settles into the wall it lands by.
        if (a.symbol !== "front_door" || g.x2 === undefined || g.y2 === undefined) return next;
        const w = Math.abs(g.x2 - g.x1);
        const h = Math.abs(g.y2 - g.y1);
        const moved = Math.abs(w - Math.abs((a.x2 ?? a.x1) - a.x1)) < 1e-6 && Math.abs(h - Math.abs((a.y2 ?? a.y1) - a.y1)) < 1e-6;
        const seat = moved ? seatDoor({ x: (g.x1 + g.x2) / 2, y: (g.y1 + g.y2) / 2 }, Math.max(w, h), Math.min(w, h), DOOR_REACH / view.zoom, [...l.lines, ...roomWalls(l.annotations)]) : null;
        return seat ? { ...next, ...seat } : next;
      }),
    }));
  }

  function handleUpdateWall(id: string, g: Required<Geometry>) {
    return persistSelectedLevel((l) => ({
      ...l,
      lines: l.lines.map((line) => (line.id === id ? { ...line, x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 } : line)),
    }));
  }

  // One drag that moved a wall end together with the walls joined to it.
  function handleUpdateWalls(changes: { id: string; geometry: Required<Geometry> }[]) {
    const byId = new Map(changes.map((c) => [c.id, c.geometry]));
    return persistSelectedLevel((l) => ({
      ...l,
      lines: l.lines.map((line) => {
        const g = byId.get(line.id);
        return g ? { ...line, x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 } : line;
      }),
    }));
  }

  // Arrow-button nudge of whatever wall / shape is selected: one grid square
  // at a time, for an exact placement a finger can't give.
  function handleNudgeSelected(dx: number, dy: number) {
    const STEP = grid.cell;
    const shift = (g: { x1: number; y1: number; x2?: number; y2?: number }) => {
      const sx = dx * STEP;
      const sy = dy * STEP;
      return { x1: g.x1 + sx, y1: g.y1 + sy, ...(g.x2 !== undefined ? { x2: g.x2 + sx, y2: (g.y2 ?? g.y1) + sy } : {}) };
    };
    if (selectedWallId) {
      const id = selectedWallId;
      persistSelectedLevel((l) => ({ ...l, lines: l.lines.map((line) => (line.id === id ? { ...line, ...shift(line) } : line)) }));
    } else if (selectedAnnotationId) {
      const id = selectedAnnotationId;
      persistSelectedLevel((l) => ({ ...l, annotations: l.annotations.map((a) => (a.id === id ? { ...a, ...shift(a) } : a)) }));
    }
  }

  // Makes the selected wall exactly level or plumb (whichever it is closer
  // to), keeping its first end where it is. Walls joined to the moved end
  // follow it, so corners stay closed.
  function handleStraightenSelectedWall() {
    const id = selectedWallId;
    if (!id) return;
    persistSelectedLevel((l) => {
      const wall = l.lines.find((line) => line.id === id);
      if (!wall) return l;
      const horizontal = Math.abs(wall.x2 - wall.x1) >= Math.abs(wall.y2 - wall.y1);
      const nx = horizontal ? wall.x2 : wall.x1;
      const ny = horizontal ? wall.y1 : wall.y2;
      const EPS = 0.006;
      return {
        ...l,
        lines: l.lines.map((line) => {
          if (line.id === id) return { ...line, x2: nx, y2: ny };
          const j1 = Math.hypot(line.x1 - wall.x2, line.y1 - wall.y2) <= EPS;
          const j2 = Math.hypot(line.x2 - wall.x2, line.y2 - wall.y2) <= EPS;
          return {
            ...line,
            ...(j1 ? { x1: nx, y1: ny } : {}),
            ...(j2 ? { x2: nx, y2: ny } : {}),
          };
        }),
      };
    });
  }

  // --- Moving around the endless sheet ----------------------------------
  function setView(next: SiteMapView) {
    if (selectedLevelId) setViews((cur) => ({ ...cur, [selectedLevelId]: next }));
  }

  // Zoom about the middle of the screen, so what you are looking at stays put.
  function handleZoom(factor: number) {
    const zoom = clampZoom(view.zoom * factor);
    const cx = view.x + 0.5 / view.zoom;
    const cy = view.y + 0.5 / view.zoom;
    setView({ x: cx - 0.5 / zoom, y: cy - 0.5 / zoom, zoom });
  }

  // Step the window a quarter of a screen in a direction (the buttons for
  // moving without dragging).
  function handleMoveView(dx: number, dy: number) {
    setView({ ...view, x: view.x + (dx * 0.25) / view.zoom, y: view.y + (dy * 0.25) / view.zoom });
  }

  function handleFitView() {
    setView(fit);
  }

  // --- Extending walls ---------------------------------------------------
  // Sets the selected wall to a length, keeping its first end where it is and
  // moving the other along the same line. Walls joined to the moved end follow
  // it, so the outline stays closed.
  function setSelectedWallLength(worldLength: number) {
    const id = selectedWallId;
    if (!id || !(worldLength > 0)) return;
    persistSelectedLevel((l) => {
      const wall = l.lines.find((line) => line.id === id);
      if (!wall) return l;
      const dx = wall.x2 - wall.x1;
      const dy = wall.y2 - wall.y1;
      const len = Math.hypot(dx, dy);
      if (len === 0) return l;
      const nx = wall.x1 + (dx / len) * worldLength;
      const ny = wall.y1 + (dy / len) * worldLength;
      const EPS = 0.006;
      return {
        ...l,
        lines: l.lines.map((line) => {
          if (line.id === id) return { ...line, x2: nx, y2: ny };
          const j1 = Math.hypot(line.x1 - wall.x2, line.y1 - wall.y2) <= EPS;
          const j2 = Math.hypot(line.x2 - wall.x2, line.y2 - wall.y2) <= EPS;
          return { ...line, ...(j1 ? { x1: nx, y1: ny } : {}), ...(j2 ? { x2: nx, y2: ny } : {}) };
        }),
      };
    });
  }

  // One grid square longer / shorter.
  function handleStretchSelectedWall(squares: number) {
    const wall = selectedLevel?.lines.find((l) => l.id === selectedWallId);
    if (!wall) return;
    const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
    setSelectedWallLength(Math.max(grid.cell, len + squares * grid.cell));
    setWallLenText(null);
  }

  // The typed-in length, in feet.
  function handleSaveWallLength() {
    const feet = parseFloat(wallLenText ?? "");
    setWallLenText(null);
    if (!Number.isFinite(feet) || feet <= 0) return;
    setSelectedWallLength((feet / grid.feetPerCell) * grid.cell);
  }

  // --- Grid & measurements ---------------------------------------------
  function handleGridChange(next: SiteMapGrid) {
    return persistSelectedLevel((l) => ({ ...l, grid: next }));
  }

  // The grid's squares can be made any size without touching the scale: what a
  // length on the map is worth in feet (feet per unit of the sheet) stays as it
  // is, so every measurement stays right whatever the grid looks like. Only
  // "Set scale" (from a measured line) changes the scale. The squares are
  // resized around the middle of what is on screen so they stay where they are.
  function gridWithSquareFeet(feet: number): SiteMapGrid {
    const feetPerUnit = grid.feetPerCell / grid.cell;
    const cell = Math.min(MAX_GRID_CELL, Math.max(MIN_GRID_CELL, feet / feetPerUnit));
    const cx = view.x + 0.5 / view.zoom;
    const cy = view.y + 0.5 / view.zoom;
    const wrap = (v: number) => ((v % cell) + cell) % cell;
    const kx = (cx - grid.ox) / grid.cell;
    const ky = (cy - grid.oy) / grid.cell;
    return { ...grid, cell, ox: wrap(cx - kx * cell), oy: wrap(cy - ky * cell), feetPerCell: cell * feetPerUnit };
  }

  // Bigger / smaller squares: steps through everyday sizes (6 in, 1 ft, 2 ft, 5 ft ...).
  const SQUARE_SIZES_FT = [0.25, 0.5, 1, 2, 2.5, 3, 4, 5, 10, 20, 25, 50, 100, 200];
  function handleResizeGrid(direction: 1 | -1) {
    const cur = grid.feetPerCell;
    const next =
      direction > 0 ? SQUARE_SIZES_FT.find((f) => f > cur * 1.0001) : [...SQUARE_SIZES_FT].reverse().find((f) => f < cur * 0.9999);
    if (next === undefined) return;
    const g = gridWithSquareFeet(next);
    handleGridChange(g);
    setFeetText(String(Number(g.feetPerCell.toFixed(3))));
  }

  function handleNudgeGrid(dx: number, dy: number) {
    const wrap = (v: number) => ((v % grid.cell) + grid.cell) % grid.cell;
    handleGridChange({ ...grid, ox: wrap(grid.ox + (dx * grid.cell) / 4), oy: wrap(grid.oy + (dy * grid.cell) / 4) });
  }

  function handleSaveFeetPerSquare() {
    const n = parseFloat(feetText);
    if (!Number.isFinite(n) || n <= 0) {
      setFeetText(String(Number(grid.feetPerCell.toFixed(3))));
      return;
    }
    // The box shows a rounded value, so leaving it untouched is not an edit.
    if (Math.abs(n - grid.feetPerCell) > 0.001) handleGridChange(gridWithSquareFeet(n));
  }

  function handleResetGrid() {
    // Back to the standard squares and position - but the scale (what a length
    // is worth in feet) is left alone, so measurements do not change.
    const feetPerUnit = grid.feetPerCell / grid.cell;
    const cell = DEFAULT_SITE_MAP_GRID.cell;
    handleGridChange({ ...DEFAULT_SITE_MAP_GRID, cell, feetPerCell: cell * feetPerUnit, showLengths: grid.showLengths });
    setFeetText(String(Number((cell * feetPerUnit).toFixed(3))));
  }

  // One switch for the whole property: every level shows its wall measurements, or none
  // does (a termite job needs them; most jobs don't, and the numbers crowd the map).
  function handleToggleLengths() {
    if (!property) return;
    const next = !grid.showLengths;
    const now = Date.now();
    const raw = currentRawSketch();
    commitSketch({ levels: raw.levels.map((l) => ({ ...l, grid: { ...resolveGrid(l.grid), showLengths: next, updatedAt: now } })) });
  }

  // A distance dragged out in Measure mode is kept on the map as a dimension
  // line (it can be selected, moved, adjusted or deleted like a shape).
  async function handleMeasureDrawn(start: Point, end: Point) {
    const id = generateId();
    await persistSelectedLevel((l) => ({
      ...l,
      annotations: [...l.annotations, { id, type: "measure", color: MEASURE_COLOR, x1: start.x, y1: start.y, x2: end.x, y2: end.y }],
    }));
  }

  // "This line is really 12 feet": works out what one grid square must be
  // worth for it to be, and uses that for the whole level.
  function handleCalibrateFromMeasure() {
    const a = selectedLevel?.annotations.find((x) => x.id === selectedAnnotationId);
    const actual = parseFloat(knownLengthText);
    if (!a || a.type !== "measure" || !Number.isFinite(actual) || actual <= 0) return;
    const cells = Math.hypot((a.x2 ?? a.x1) - a.x1, (a.y2 ?? a.y1) - a.y1) / grid.cell;
    if (cells <= 0) return;
    handleGridChange({ ...grid, feetPerCell: Number((actual / cells).toFixed(4)) });
    setKnownLengthText("");
  }

  function handleRecolorSelectedAnnotation(color: string) {
    const id = selectedAnnotationId;
    if (!id) return;
    persistSelectedLevel((l) => ({ ...l, annotations: l.annotations.map((a) => (a.id === id ? { ...a, color } : a)) }));
  }

  function handleDeleteSavedWall(id: string) {
    persistSelectedLevel((l) => ({ ...l, lines: l.lines.filter((line) => line.id !== id) }));
  }

  // Tapping a wall directly on the canvas (view mode only) selects it and
  // shows a small Delete action right there, instead of a separate list of
  // every wall segment sitting permanently below the map.
  function handleWallPress(id: string) {
    if (editorOpen) return;
    setSelectedAnnotationId(null);
    setShapeLabelText("");
    setWallLenText(null);
    setSelectedWallId(id);
  }

  function handleDeleteSelectedWall() {
    if (!selectedWallId) return;
    handleDeleteSavedWall(selectedWallId);
    setSelectedWallId(null);
  }

  async function handleConfirmLabel() {
    if (!pendingLabelPoint || !labelText.trim()) return;
    const id = generateId();
    const text = labelText.trim();
    const ok = await persistSelectedLevel((l) => ({ ...l, labels: [...l.labels, { id, x: pendingLabelPoint.x, y: pendingLabelPoint.y, text }] }));
    if (ok) {
      setLastAction({ kind: "label", id, text });
      setPendingLabelPoint(null);
      setLabelText("");
    }
    // Left open (retryable) on failure, same reasoning as handleAddLevel -
    // the error banner already explains what went wrong.
  }

  // Tapping a label reopens its text for editing - Tate suggested
  // double-clicking on desktop, but a tap is the equivalent touch gesture
  // and matches how markers are already selected on this map.
  function handleLabelPress(id: string) {
    if (editorOpen) return;
    const saved = selectedLevel?.labels.find((l) => l.id === id);
    if (!saved) return;
    // Tapping a label while the Label tool is on picks that label up instead of
    // starting a new one: drop the half-typed new label and go to view mode, where
    // the selected label has its drag handle.
    setPendingLabelPoint(null);
    setMode("view");
    setEditingLabel({ id, text: saved.text });
  }

  async function handleSaveLabelEdit() {
    if (!editingLabel || !editingLabel.text.trim()) return;
    const text = editingLabel.text.trim();
    // Kept open (retryable) on failure rather than dismissed, same as
    // handleAddLevel - otherwise a network error would silently discard the
    // correction the technician just typed.
    const ok = await persistSelectedLevel((l) => ({
      ...l,
      labels: l.labels.map((label) => (label.id === editingLabel.id ? { ...label, text } : label)),
    }));
    if (ok) setEditingLabel(null);
  }

  async function handleDeleteLabelEdit() {
    if (!editingLabel) return;
    const ok = await persistSelectedLevel((l) => ({ ...l, labels: l.labels.filter((label) => label.id !== editingLabel.id) }));
    if (ok) setEditingLabel(null);
  }

  function handleSelectLevel(levelId: string) {
    if (editorOpen) return; // avoid silently dropping an in-progress finding edit
    setSelectedLevelId(levelId);
    // Same for an existing floor that is still empty.
    const next = levels.find((l) => l.id === levelId);
    const empty = Boolean(next) && next!.lines.length === 0 && !next!.annotations.some(isRoom);
    setMode(!isPhotoMode && empty ? (isOutdoorLevel(next!.name) ? "wall" : "room") : "view");
    setEditingLabel(null);
    setSelectedWallId(null);
    setSelectedAnnotationId(null);
    setShapeLabelText("");
    // A stale Undo would otherwise target the level it was drawn on, not
    // whichever level is selected when the tap actually happens.
    setLastAction(null);
  }

  const symbolPalette =
    canDraw && !isPhotoMode && !editorOpen && mode !== "marker" ? (
      <SymbolPalette
        canvasRef={canvasRef}
        onHover={(id, at) => setDragSymbol(at ? { id, at } : null)}
        onDrop={handleAddSymbol}
        onTap={(id) => handleAddSymbol(id, { x: 0.5, y: 0.5 })}
      />
    ) : null;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {propertyOnly && property ? (
        <Text style={styles.hint}>
          Site plan for {property.addressLine1}. Findings get marked on this map during an inspection.
        </Text>
      ) : null}
      {measureFirst ? (
        <Card style={styles.checklistBannerCard}>
          <Text style={styles.checklistBannerLabel}>Step 1 · Measure and map the property</Text>
          {drawCoach ? <Text style={styles.checklistBannerPrompt}>{drawCoach}</Text> : null}
          {drawCoach ? null : (
            <Text style={styles.hint}>
              Draw each level (or add a photo of the plan): walls outside, named rooms and stairs inside. When it matches the property, tap Continue at the
              bottom of this page - the checklist and findings open then.
            </Text>
          )}
        </Card>
      ) : drawCoach && (wallCount === 0 || needsRooms) ? (
        <Card style={styles.checklistBannerCard}>
          <Text style={styles.checklistBannerLabel}>How to draw</Text>
          <Text style={styles.checklistBannerPrompt}>{drawCoach}</Text>
        </Card>
      ) : null}
      {pendingIssue ? (
        <Card style={styles.pendingCard}>
          <View style={styles.pendingPhotoRow}>
            <PhotoThumb uri={pendingIssue.photoUri} style={styles.pendingPhoto} />
            <View style={styles.pendingText}>
              <Text style={styles.checklistBannerLabel}>📍 Place this issue on the map</Text>
              <Text style={styles.checklistBannerPrompt} numberOfLines={2}>
                {checklistSummary?.prompt ?? "Checklist issue"}
              </Text>
              <Text style={styles.pendingDesc} numberOfLines={2}>
                {pendingIssue.description}
              </Text>
            </View>
            <Text style={styles.pendingCancel} onPress={handleCancelPlacing}>
              Cancel
            </Text>
          </View>
        </Card>
      ) : null}
      {wantedLevel ? (
        <Card style={styles.checklistBannerCard}>
          <Text style={styles.checklistBannerLabel}>No {wantedLevel.name} map yet</Text>
          <Text style={styles.checklistBannerPrompt}>
            This issue is {/Floor/.test(wantedLevel.name) ? "on" : "in"} the {wantedLevel.name}. Add that map and draw its rooms, so the report shows which room it is in.
          </Text>
          <PrimaryButton title={`+ Add ${wantedLevel.name} map`} onPress={() => handleAddLevel(wantedLevel.name)} />
        </Card>
      ) : null}
      {!isPhotoMode ? (
        <>
          <Text style={styles.label}>Level</Text>
          <View style={styles.levelRow}>
            {levels.map((level) => (
              <Pressable
                key={level.id}
                onPress={() => handleSelectLevel(level.id)}
                style={[styles.levelChip, level.id === selectedLevelId && styles.levelChipActive]}
              >
                <Text style={[styles.levelChipText, level.id === selectedLevelId && styles.levelChipTextActive]}>{level.name}</Text>
              </Pressable>
            ))}
            {!editorOpen ? (
              <Pressable onPress={() => setAddingLevel((v) => !v)} style={styles.levelChipAdd}>
                <Text style={styles.levelChipAddText}>+ Add level</Text>
              </Pressable>
            ) : null}
          </View>

          {addingLevel ? (
            <Card style={styles.addLevelCard}>
              <Text style={styles.label}>Common levels</Text>
              <View style={styles.levelRow}>
                {SITE_MAP_LEVEL_SUGGESTIONS.filter((s) => !levels.some((l) => l.name === s)).map((suggestion) => (
                  <Pressable key={suggestion} onPress={() => handleAddLevel(suggestion)} style={styles.levelChip}>
                    <Text style={styles.levelChipText}>{suggestion}</Text>
                  </Pressable>
                ))}
              </View>
              <Field label="Or a custom name" value={newLevelName} onChangeText={setNewLevelName} placeholder="e.g. Basement" />
              <PrimaryButton title="Add level" onPress={() => handleAddLevel(newLevelName)} disabled={!newLevelName.trim()} loading={addingLevelSaving} />
            </Card>
          ) : null}

          {levels.length === 0 && !addingLevel ? (
            <Text style={styles.hint}>Add a level (Exterior, 1st Floor, Attic, ...) to start sketching this property's layout.</Text>
          ) : null}
        </>
      ) : null}

      {/* Rendered above the canvas, in normal document flow, rather than as
          an overlay on top of it - a technician found that an in-canvas
          instructional banner sitting over the drawing surface could
          swallow the touch used to draw through that spot. */}
      {/* Always rendered (with a calm idle message) so the map keeps the same
          spot on screen - it used to appear only while a drawing tool was
          active, which shoved the whole map down and back up each time. */}
      {canDraw && !editorOpen ? (
        <Text style={[styles.drawHint, !siteMapHintText(mode, annotationType, wallRun) && styles.drawHintIdle]}>
          {siteMapHintText(mode, annotationType, wallRun) ?? (wideEnoughToDrag && !isPhotoMode ? "Tap a shape or wall to edit it. Drag a label to move it. Drag the grid to move around" : "Tap a shape or wall to edit it. Drag a label to move it")}
        </Text>
      ) : null}
      {canDraw && !editorOpen ? (
        <View style={styles.toolsRow}>
          {isPhotoMode ? null : (
            <>
              <Pressable onPress={() => toggleMode("pan")} style={[styles.toolChip, mode === "pan" && styles.toolChipOn]}>
                <Text style={[styles.toolChipText, mode === "pan" && styles.toolChipTextOn]}>✋ Move map</Text>
              </Pressable>
              <Pressable onPress={() => handleZoom(1 / 1.3)} accessibilityLabel="Zoom out" style={styles.toolChip}>
                <Text style={styles.toolChipText}>− Zoom</Text>
              </Pressable>
              <Pressable onPress={() => handleZoom(1.3)} accessibilityLabel="Zoom in" style={styles.toolChip}>
                <Text style={styles.toolChipText}>+ Zoom</Text>
              </Pressable>
            </>
          )}
          {isPhotoMode ? null : (
            <Pressable onPress={handleToggleLengths} style={[styles.toolChip, grid.showLengths && styles.toolChipOn]}>
              <Text style={[styles.toolChipText, grid.showLengths && styles.toolChipTextOn]}>Measurements: {grid.showLengths ? "On" : "Off"}</Text>
            </Pressable>
          )}
          <Pressable onPress={() => setSnap((v) => !v)} style={[styles.toolChip, snap && styles.toolChipOn]}>
            <Text style={[styles.toolChipText, snap && styles.toolChipTextOn]}>Snap to grid: {snap ? "On" : "Off"}</Text>
          </Pressable>
        </View>
      ) : null}
      {sketchPending ? <Text style={styles.hint}>Saved on this device - will sync when there's a connection</Text> : null}
      {/* On a phone or upright tablet the symbols sit just above the map, so both are on screen for the drag. */}
      {wide ? null : symbolPalette}
      <View style={wide ? styles.wideRow : null}>
      <View style={wide ? styles.wideMap : null}>
      <SiteMapCanvas
        imageUri={imageUri}
        canvasRef={canvasRef}
        dropPreview={dragSymbol ? { id: "drop-preview", type: "rect", color: "#002255", symbol: dragSymbol.id, ...symbolAt(dragSymbol.id, dragSymbol.at) } : null}
        resetChainSignal={chainReset}
        onChainActiveChange={setWallRun}
        arrows={visibleArrows}
        savedLines={selectedLevel?.lines ?? []}
        labels={selectedLevel?.labels ?? []}
        annotations={selectedLevel?.annotations ?? []}
        mode={canDraw && !editorOpen ? mode : "view"}
        annotationType={annotationType}
        annotationColor={annotationColor}
        onArrowPress={(id) => {
          if (editorOpen) return;
          setEditingFindingId(id);
        }}
        onLabelPress={handleLabelPress}
        onWallPress={handleWallPress}
        onAnnotationPress={handleAnnotationPress}
        onAnnotationChange={handleUpdateAnnotation}
        onWallChange={handleUpdateWall}
        onWallsChange={handleUpdateWalls}
        snap={snap}
        grid={grid}
        view={view}
        onViewChange={setView}
        showScrollbars={!isPhotoMode}
        panOnDrag={!isPhotoMode && wideEnoughToDrag}
        onGridChange={handleGridChange}
        onMeasureDrawn={handleMeasureDrawn}
        onRoomDrawn={handleRoomDrawn}
        onLabelChange={handleUpdateLabelPosition}
        onCaptionChange={handleUpdateCaption}
        selectedLabelId={editingLabel?.id ?? null}
        selectedWallId={selectedWallId}
        selectedAnnotationId={selectedAnnotationId}
        pendingMarker={pendingIssue ? markerPoint : null}
        onMarkerTap={(point) => handlePlaceIssue(point)}
        onArrowMove={handleArrowMove}
        onArrowDrawn={(start, end) => {
          setMode("view");
          setDraftArrow({ start, end });
        }}
        onWallDrawn={handleWallDrawn}
        onAnnotationDrawn={handleAnnotationDrawn}
        onLabelTap={(point) => {
          if (nameShapeAt(point)) return;
          setPendingLabelPoint(point);
          setLabelText("");
        }}
      />
      </View>
      <View style={wide ? styles.widePanel : null}>

      {wide ? symbolPalette : null}

      {canDraw && !editorOpen ? (
        <View style={styles.undoRow}>
          <View style={styles.buttonHalf}>
            <PrimaryButton title="↶ Undo" onPress={handleUndo} disabled={!canUndo} />
          </View>
          {mode === "wall" && wallCount > 0 ? (
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Delete last wall" onPress={handleDeleteLastWall} />
            </View>
          ) : null}
        </View>
      ) : null}
      {canDraw && !editorOpen && pendingIssue && mode !== "marker" ? (
        <View style={styles.undoRow}>
          <View style={styles.buttonHalf}>
            <PrimaryButton variant="cta" title="📍 Place the issue" onPress={() => { toggleMode("marker"); setMarkerPoint(null); }} />
          </View>
        </View>
      ) : null}

      {placedIssue ? (
        <Card style={styles.confirmCard}>
          <Text style={styles.confirmTitle}>✓ Issue placed {roomOf(placedIssue.findingId) ? `in the ${roomOf(placedIssue.findingId)}` : "on the map"}</Text>
          <Text style={styles.hint}>Not quite right? Drag its X to the right spot, or take it back with Undo placing.</Text>
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Undo placing" onPress={handleUndoPlacement} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton variant="cta" title="Back to checklist" onPress={() => navigation.goBack()} />
            </View>
          </View>
        </Card>
      ) : null}

      {/* Drawing a marker or tapping an existing one opens this editor right
          here, below the still-visible map, instead of navigating to a
          separate screen - Tate's "keep the map visible" feedback. */}
      {draftArrow ? (
        <Card style={styles.editorCard}>
          <Text style={styles.editorTitle}>New marker</Text>
          <FindingEditorForm
            inspectionId={inspectionId ?? ""}
            arrowStartX={draftArrow.start.x}
            arrowStartY={draftArrow.start.y}
            arrowEndX={draftArrow.end.x}
            arrowEndY={draftArrow.end.y}
            arrowLevel={isPhotoMode ? undefined : selectedLevelId ?? undefined}
            fromChecklistResponseId={fromChecklistResponseId}
            onSaved={() => {
              setDraftArrow(null);
              refresh();
              // Clears the checklist-linked route param once it's been used,
              // so the "placing marker for..." banner and auto-arrow-mode
              // don't come right back for a checklist item that already has
              // its marker (they'd otherwise reappear on every refocus,
              // since useFocusEffect re-derives mode from this param).
              if (fromChecklistResponseId) navigation.setParams({ fromChecklistResponseId: undefined });
            }}
            onCancel={() => setDraftArrow(null)}
          />
        </Card>
      ) : null}

      {editingFindingId ? (
        <Card style={styles.editorCard}>
          <Text style={styles.editorTitle}>Edit marker</Text>
          <FindingEditorForm
            inspectionId={inspectionId ?? ""}
            editingFindingId={editingFindingId}
            onSaved={() => {
              setEditingFindingId(null);
              refresh();
            }}
            onCancel={() => setEditingFindingId(null)}
          />
        </Card>
      ) : null}

      {pendingLabelPoint ? (
        <Card style={styles.labelPromptCard}>
          <Field
            label="Label text"
            value={labelText}
            onChangeText={setLabelText}
            placeholder="e.g. Garage, Porch"
            autoFocus
          />
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Add label" onPress={handleConfirmLabel} disabled={!labelText.trim()} loading={saving} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Cancel" onPress={() => setPendingLabelPoint(null)} />
            </View>
          </View>
        </Card>
      ) : null}

      {editingLabel ? (
        <Card style={styles.labelPromptCard}>
          <Text style={styles.editHint}>Drag the label on the map to move it, or edit its text below.</Text>
          <Field
            label="Label text"
            value={editingLabel.text}
            onChangeText={(text) => setEditingLabel((prev) => (prev ? { ...prev, text } : prev))}
            autoFocus
          />
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Save changes" onPress={handleSaveLabelEdit} disabled={!editingLabel.text.trim()} loading={saving} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Delete label" onPress={handleDeleteLabelEdit} />
            </View>
          </View>
          <Text style={styles.dismissLink} onPress={() => setEditingLabel(null)}>
            Cancel
          </Text>
        </Card>
      ) : null}

      {mode === "pan" && !editorOpen ? (
        <Card style={styles.labelPromptCard}>
          <Text style={styles.editorTitle}>Move around</Text>
          <Text style={styles.editHint}>
            The map has no edge. Drag it to move around, or use the arrows. Zoom out to get room to extend your walls, then draw or drag them out as far as you need.
          </Text>
          <View style={styles.nudgeRow}>
            <Text style={styles.nudgeLabel}>Move</Text>
            {([["←", -1, 0], ["↑", 0, -1], ["↓", 0, 1], ["→", 1, 0]] as const).map(([arrow, dx, dy]) => (
              <Pressable key={arrow} onPress={() => handleMoveView(dx, dy)} accessibilityLabel={`Move view ${arrow}`} style={styles.nudgeBtn}>
                <Text style={styles.nudgeBtnText}>{arrow}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Show everything" onPress={handleFitView} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Done" onPress={() => setMode("view")} />
            </View>
          </View>
        </Card>
      ) : null}

      {mode === "grid" && !editorOpen ? (
        <Card style={styles.labelPromptCard}>
          <Text style={styles.editorTitle}>Grid</Text>
          <Text style={styles.editHint}>
            Drag the map to slide the grid, and use the buttons to make its squares bigger or smaller. Squares can be any size and measurements stay accurate whatever you pick. To change the scale itself, measure something you know and tap Set scale. The original map area is about {formatFeet((1 / grid.cell) * grid.feetPerCell)} across.
          </Text>
          <View style={styles.nudgeRow}>
            <Text style={styles.nudgeLabel}>Size</Text>
            <Pressable onPress={() => handleResizeGrid(-1)} accessibilityLabel="Smaller squares" style={[styles.nudgeBtn, styles.nudgeWide]}>
              <Text style={styles.nudgeBtnText}>− Smaller</Text>
            </Pressable>
            <Pressable onPress={() => handleResizeGrid(1)} accessibilityLabel="Larger squares" style={[styles.nudgeBtn, styles.nudgeWide]}>
              <Text style={styles.nudgeBtnText}>+ Larger</Text>
            </Pressable>
          </View>
          <View style={styles.nudgeRow}>
            <Text style={styles.nudgeLabel}>Move</Text>
            {([["←", -1, 0], ["↑", 0, -1], ["↓", 0, 1], ["→", 1, 0]] as const).map(([arrow, dx, dy]) => (
              <Pressable key={arrow} onPress={() => handleNudgeGrid(dx, dy)} accessibilityLabel={`Move grid ${arrow}`} style={styles.nudgeBtn}>
                <Text style={styles.nudgeBtnText}>{arrow}</Text>
              </Pressable>
            ))}
          </View>
          <Field
            label="Each square is (feet)"
            value={feetText}
            onChangeText={setFeetText}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={handleSaveFeetPerSquare}
            onBlur={handleSaveFeetPerSquare}
          />
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Reset grid" onPress={handleResetGrid} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Done" onPress={() => { handleSaveFeetPerSquare(); setMode("view"); }} />
            </View>
          </View>
        </Card>
      ) : null}

      {selectedWallId ? (
        <Card style={styles.labelPromptCard}>
          <Text style={styles.editorTitle}>Wall segment</Text>
          {(() => {
            const w = selectedLevel?.lines.find((l) => l.id === selectedWallId);
            return w ? <Text style={styles.measureReadout}>{formatFeet(gridFeet(grid, w.x2 - w.x1, w.y2 - w.y1))} long</Text> : null;
          })()}
          <Text style={styles.editHint}>Drag the wall to move it, or drag a dot to change its length or angle. Walls joined to a dot move with it.</Text>
          <View style={styles.nudgeRow}>
            <Text style={styles.nudgeLabel}>Nudge</Text>
            {([["←", -1, 0], ["↑", 0, -1], ["↓", 0, 1], ["→", 1, 0]] as const).map(([arrow, dx, dy]) => (
              <Pressable key={arrow} onPress={() => handleNudgeSelected(dx, dy)} accessibilityLabel={`Nudge ${arrow}`} style={styles.nudgeBtn}>
                <Text style={styles.nudgeBtnText}>{arrow}</Text>
              </Pressable>
            ))}
            <Pressable onPress={handleStraightenSelectedWall} style={[styles.nudgeBtn, styles.nudgeWide]}>
              <Text style={styles.nudgeBtnText}>Straighten</Text>
            </Pressable>
          </View>
          {(() => {
            const w = selectedLevel?.lines.find((l) => l.id === selectedWallId);
            if (!w) return null;
            const feet = gridFeet(grid, w.x2 - w.x1, w.y2 - w.y1);
            return (
              <View>
                <View style={styles.nudgeRow}>
                  <Text style={styles.nudgeLabel}>Length</Text>
                  <Pressable onPress={() => handleStretchSelectedWall(-1)} accessibilityLabel="Shorter" style={[styles.nudgeBtn, styles.nudgeWide]}>
                    <Text style={styles.nudgeBtnText}>− Shorter</Text>
                  </Pressable>
                  <Pressable onPress={() => handleStretchSelectedWall(1)} accessibilityLabel="Longer" style={[styles.nudgeBtn, styles.nudgeWide]}>
                    <Text style={styles.nudgeBtnText}>+ Longer</Text>
                  </Pressable>
                </View>
                <Field
                  label={`Length in feet (now ${formatFeet(feet)})`}
                  value={wallLenText ?? String(Number(feet.toFixed(2)))}
                  onChangeText={setWallLenText}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  onSubmitEditing={handleSaveWallLength}
                  onBlur={() => (wallLenText !== null ? handleSaveWallLength() : undefined)}
                />
              </View>
            );
          })()}
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Delete" onPress={handleDeleteSelectedWall} loading={saving} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Done" onPress={() => setSelectedWallId(null)} />
            </View>
          </View>
        </Card>
      ) : null}

      {selectedAnnotationId ? (
        <Card style={styles.labelPromptCard}>
          <Text style={styles.editorTitle}>
            {roomSelected ? "Room" : siteMapSymbol(selectedAnnotation?.symbol)?.name ?? (selectedAnnotation?.type === "measure" ? "Measurement" : "Shape")}
          </Text>
          <Text style={styles.editHint}>
            {roomSelected
              ? "Pick what this room is. Drag it to move it, or drag a corner dot to resize it."
              : selectedAnnotation?.symbol
              ? "Drag it to move it, drag the dot to resize it, or turn it to face the right way."
              : selectedLevel?.annotations.find((a) => a.id === selectedAnnotationId)?.type === "x"
              ? "Drag the mark to move it."
              : selectedLevel?.annotations.find((a) => a.id === selectedAnnotationId)?.type === "measure"
                ? "Drag the line to move it, or drag a dot to measure something else."
                : "Drag the shape to move it, or drag a dot to resize it."}
          </Text>
          {roomSelected ? (
            <View style={styles.levelRow}>
              {ROOM_NAMES.map((name) => (
                <Pressable
                  key={name}
                  onPress={() => handleNameRoom(name)}
                  accessibilityRole="button"
                  style={[styles.levelChip, selectedAnnotation?.label === name && styles.levelChipActive]}
                >
                  <Text style={[styles.levelChipText, selectedAnnotation?.label === name && styles.levelChipTextActive]}>{name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {(() => {
            const m = selectedLevel?.annotations.find((a) => a.id === selectedAnnotationId);
            if (!m || m.type !== "measure") return null;
            const feet = gridFeet(grid, (m.x2 ?? m.x1) - m.x1, (m.y2 ?? m.y1) - m.y1);
            return (
              <View>
                <Text style={styles.measureReadout}>{formatFeet(feet)}</Text>
                <Text style={styles.editHint}>Know what this really measures? Type it in to set the scale for this whole level.</Text>
                <View style={styles.shapeLabelRow}>
                  <View style={styles.shapeLabelField}>
                    <Field
                      label="Actual length (feet)"
                      value={knownLengthText}
                      onChangeText={setKnownLengthText}
                      keyboardType="decimal-pad"
                      placeholder="e.g. 12.5"
                      returnKeyType="done"
                      onSubmitEditing={handleCalibrateFromMeasure}
                    />
                  </View>
                  <Text style={styles.dismissLink} onPress={handleCalibrateFromMeasure}>
                    Set scale
                  </Text>
                </View>
              </View>
            );
          })()}
          <View style={styles.nudgeRow}>
            <Text style={styles.nudgeLabel}>Nudge</Text>
            {([["←", -1, 0], ["↑", 0, -1], ["↓", 0, 1], ["→", 1, 0]] as const).map(([arrow, dx, dy]) => (
              <Pressable key={arrow} onPress={() => handleNudgeSelected(dx, dy)} accessibilityLabel={`Nudge ${arrow}`} style={styles.nudgeBtn}>
                <Text style={styles.nudgeBtnText}>{arrow}</Text>
              </Pressable>
            ))}
          </View>
          {selectedLevel?.annotations.find((a) => a.id === selectedAnnotationId)?.type === "rect" ? (
            <View style={styles.shapeLabelRow}>
              <View style={styles.shapeLabelField}>
                <Field
                  label={roomSelected ? "Or type a room name" : "Name (shown on the shape)"}
                  value={shapeLabelText}
                  onChangeText={setShapeLabelText}
                  placeholder={roomSelected ? "e.g. Sunroom" : "e.g. Garage, Porch"}
                  autoFocus={nameAutoFocus}
                  returnKeyType="done"
                  onSubmitEditing={handleSaveShapeLabel}
                  onBlur={handleSaveShapeLabel}
                />
              </View>
              <Text style={styles.dismissLink} onPress={handleSaveShapeLabel}>
                Save
              </Text>
            </View>
          ) : null}
          {roomSelected ? (
            <View style={styles.buttonRow}>
              <View style={styles.buttonHalf}>
                <PrimaryButton variant="cta" title="+ Add another room" onPress={handleAddAnotherRoom} />
              </View>
            </View>
          ) : selectedAnnotation?.symbol ? (
            <View style={styles.buttonRow}>
              <View style={styles.buttonHalf}>
                <PrimaryButton title="⟳ Turn" onPress={handleRotateSymbol} />
              </View>
            </View>
          ) : null}
          <View style={[styles.colorRow, selectedAnnotation?.symbol ? styles.hidden : null]}>
            {ANNOTATION_COLORS.map((c) => (
              <Pressable
                key={c.value}
                onPress={() => handleRecolorSelectedAnnotation(c.value)}
                accessibilityLabel={c.label}
                style={[
                  styles.colorSwatch,
                  { backgroundColor: c.value },
                  c.value === selectedLevel?.annotations.find((a) => a.id === selectedAnnotationId)?.color && styles.colorSwatchSelected,
                ]}
              />
            ))}
          </View>
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Delete" onPress={handleDeleteSelectedAnnotation} loading={saving} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Done" onPress={() => { handleSaveShapeLabel(); setSelectedAnnotationId(null); setShapeLabelText(""); setNameAutoFocus(false); }} />
            </View>
          </View>
        </Card>
      ) : null}

      {/* Every wall/label/annotation write above already saved itself the
          instant it happened - this is just a one-tap way to undo that
          specific write if it was a mistake, not a "did you remember to
          save" prompt. */}
      {lastAction ? (
        <Card style={styles.lastActionCard}>
          <Text style={styles.editorTitle}>
            {lastAction.kind === "wall" ? "✓ Wall saved" : lastAction.kind === "annotation" ? (lastAction.name ? `✓ ${lastAction.name} added - tap it to turn or resize` : "✓ Annotation saved") : `✓ Label saved: "${lastAction.text}"`}
          </Text>
          <View style={styles.buttonRow}>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Undo" onPress={handleUndoLastAction} loading={saving} />
            </View>
            <View style={styles.buttonHalf}>
              <PrimaryButton title="Keep" onPress={() => setLastAction(null)} />
            </View>
          </View>
        </Card>
      ) : null}

      {/* One tidy block of drawing tools. The tool in use is highlighted
          (tap it again to put it down); the line under the map says what to do. */}
      {canDraw && !editorOpen ? (
        <View style={styles.toolGrid}>
          <View style={styles.toolGridRow}>
            {isPhotoMode ? null : <ToolButton title="+ Room" active={mode === "room"} onPress={() => toggleMode("room")} />}
            <ToolButton title="+ Wall" active={mode === "wall"} onPress={() => toggleMode("wall")} />
            <ToolButton title="+ Label" active={mode === "label"} onPress={() => toggleMode("label")} />
            {ANNOTATION_TYPES.filter((t) => t.type === "x").map(({ type, label }) => (
              <ToolButton key={type} title={label} active={mode === "annotate" && annotationType === type} onPress={() => toggleAnnotationType(type)} />
            ))}
          </View>
          <View style={styles.toolGridRow}>
            {ANNOTATION_TYPES.filter((t) => t.type === "arrow").map(({ type, label }) => (
              <ToolButton key={type} title={label} active={mode === "annotate" && annotationType === type} onPress={() => toggleAnnotationType(type)} />
            ))}
            {ANNOTATION_TYPES.filter((t) => t.type === "rect").map(({ type, label }) => (
              <ToolButton key={type} title={label} active={mode === "annotate" && annotationType === type} onPress={() => toggleAnnotationType(type)} />
            ))}
            {isPhotoMode ? null : (
              <>
                <ToolButton title="Measure" active={mode === "measure"} onPress={() => toggleMode("measure")} />
                <ToolButton title="▦ Grid" active={mode === "grid"} onPress={toggleGridMode} />
              </>
            )}
          </View>
        </View>
      ) : null}

      {mode === "annotate" && !editorOpen ? (
        <View style={styles.colorRow}>
          {ANNOTATION_COLORS.map((c) => (
            <Pressable
              key={c.value}
              onPress={() => setAnnotationColor(c.value)}
              accessibilityLabel={c.label}
              style={[styles.colorSwatch, { backgroundColor: c.value }, c.value === annotationColor && styles.colorSwatchSelected]}
            />
          ))}
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Text style={styles.hint}>
        {visibleArrows.length} marker(s) · {roomCount} room(s) · {wallCount} wall segment(s) · {annotationCount} annotation(s)
        {isPhotoMode ? "" : selectedLevel ? ` on ${selectedLevel.name}` : ""}
        {(wallCount > 0 || annotationCount > 0) && mode === "view" && !editorOpen ? " · tap one to edit it" : ""}
      </Text>

      {!imageUri && !editorOpen ? (
        <View style={styles.uploadRow}>
          <PrimaryButton title="Upload a site plan photo instead" onPress={handleUpload} loading={uploading} />
        </View>
      ) : null}

      {imageUri && !editorOpen ? (
        <View style={styles.uploadRow}>
          {confirmingRemovePhoto ? (
            <Card style={styles.labelPromptCard}>
              <Text style={styles.editorTitle}>Delete this site plan photo?</Text>
              <Text style={styles.editHint}>
                The picture is deleted for everyone who uses this property, and the map goes back to the drawing tools. Markers placed on the photo won't show on the drawn map, but the findings themselves are kept.
              </Text>
              <View style={styles.buttonRow}>
                <View style={styles.buttonHalf}>
                  <PrimaryButton title="Delete photo" onPress={handleRemovePhoto} loading={removingPhoto} />
                </View>
                <View style={styles.buttonHalf}>
                  <PrimaryButton title="Keep it" onPress={() => setConfirmingRemovePhoto(false)} disabled={removingPhoto} />
                </View>
              </View>
            </Card>
          ) : (
            <PrimaryButton title="Delete site plan photo" onPress={() => setConfirmingRemovePhoto(true)} />
          )}
        </View>
      ) : null}

      {/* Existing findings placed on this level/map, listed alongside the
          canvas so a technician can jump straight into editing one without
          having to precisely tap its small arrow label - Tate's "Site Map +
          Existing Findings + Finding Editor, all in one workspace" ask. */}
      {visibleArrows.length > 0 && !editorOpen ? (
        <Card style={styles.findingsListCard}>
          <Text style={styles.label}>
            Findings {isPhotoMode ? "on this map" : selectedLevel ? `on ${selectedLevel.name}` : ""} ({visibleArrows.length})
          </Text>
          {visibleArrows.map((a) => (
            <Pressable key={a.id} onPress={() => setEditingFindingId(a.id)} style={styles.findingsListRow}>
              <Text style={styles.findingsListRowTitle} numberOfLines={1}>
                {roomOf(a.id) ? `${roomOf(a.id)} · ` : ""}
                {a.label}
              </Text>
              <Badge label={a.severity} tone={a.severity === "CRITICAL" || a.severity === "HIGH" ? "danger" : "warning"} />
            </Pressable>
          ))}
        </Card>
      ) : null}

      </View>
      </View>

      {measureFirst ? (
        <View style={styles.continueBlock}>
          <PrimaryButton variant="cta" title="Continue to inspection" onPress={handleContinueToInspection} disabled={!propertyHasPlan(property)} />
          {!propertyHasPlan(property) ? <Text style={styles.hint}>Draw the walls (or add a photo of the plan) first, then continue.</Text> : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  continueBlock: { marginTop: 24, gap: 4 },
  pendingCard: { marginBottom: 10, paddingVertical: 10, borderColor: colors.primary, borderWidth: 2 },
  pendingPhotoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  pendingPhoto: { width: 52, height: 52, borderRadius: 8 },
  pendingText: { flex: 1, gap: 1 },
  pendingDesc: { fontSize: 13, color: colors.textMuted },
  pendingCancel: { color: colors.primaryText, fontWeight: "700", fontSize: 14, paddingVertical: 10, paddingHorizontal: 6 },
  confirmCard: { marginTop: 12, marginBottom: 4, gap: 10, borderColor: colors.danger, borderWidth: 2 },
  confirmTitle: { fontFamily: fonts.display, fontSize: 16, fontWeight: "700", color: colors.text },
  wideRow: { flexDirection: "row", gap: 16, alignItems: "flex-start" },
  wideMap: { flex: 5 },
  widePanel: { flex: 4 },
  content: { padding: 16, paddingBottom: 40 },
  label: { fontSize: 13, color: colors.textMuted, marginBottom: 8, fontWeight: "500" },
  levelRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  levelChip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  levelChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  levelChipText: { fontSize: 13, color: colors.text },
  levelChipTextActive: { color: "#fff", fontWeight: "600" },
  levelChipAdd: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.primary, borderStyle: "dashed" },
  levelChipAddText: { fontSize: 13, color: colors.primaryText, fontWeight: "600" },
  addLevelCard: { marginBottom: 14, gap: 8 },
  checklistBannerCard: { marginBottom: 14, gap: 4, borderColor: colors.primary, borderWidth: 2 },
  checklistBannerLabel: { fontSize: 12, color: colors.textMuted, fontWeight: "600" },
  checklistBannerPrompt: { fontSize: 15, fontWeight: "700", color: colors.text },
  section: { marginTop: 14 },
  checklistHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  checklistHeaderTitle: { fontSize: 15, fontWeight: "700", color: colors.text },
  toggleRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  shapeLabelRow: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  shapeLabelField: { flex: 1 },
  colorRow: { flexDirection: "row", gap: 10, marginTop: 12, justifyContent: "center" },
  colorSwatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: "transparent" },
  colorSwatchSelected: { borderColor: colors.text },
  buttonThird: { flex: 1 },
  buttonHalf: { flex: 1 },
  buttonRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  hidden: { display: "none" },
  hint: { fontSize: 12, color: colors.textMuted, textAlign: "center", marginTop: 10 },
  drawHint: {
    fontSize: 12,
    fontWeight: "600",
    color: "#fff",
    backgroundColor: "rgba(26,36,33,0.75)",
    textAlign: "center",
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 8,
  },
  drawHintIdle: { backgroundColor: "transparent", color: colors.textMuted, fontWeight: "500" },
  editHint: { fontSize: 12, color: colors.textMuted, marginBottom: 8 },
  uploadRow: { marginTop: 14 },
  labelPromptCard: { marginTop: 12, gap: 4 },
  editorCard: { marginTop: 14, gap: 4, borderColor: colors.primary, borderWidth: 2 },
  editorTitle: { fontFamily: fonts.display, fontSize: 15, fontWeight: "700", color: colors.text, marginBottom: 4 },
  lastActionCard: { marginTop: 12, gap: 4, borderColor: colors.primary, borderWidth: 1 },
  toolsRow: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  undoRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  toolGrid: { marginTop: 14, gap: 8 },
  toolGridRow: { flexDirection: "row", gap: 8 },
  toolBtn: { flex: 1, minHeight: 48, paddingHorizontal: 4, borderRadius: 12, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.card, alignItems: "center", justifyContent: "center" },
  toolBtnOn: { backgroundColor: colors.primary },
  toolBtnText: { fontSize: 14, fontWeight: "700", color: colors.primaryText },
  toolBtnTextOn: { color: "#fff" },
  toolChip: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  toolChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  toolChipOff: { opacity: 0.4 },
  toolChipText: { fontSize: 14, fontWeight: "600", color: colors.text },
  toolChipTextOn: { color: "#fff" },
  measureReadout: { fontSize: 26, fontWeight: "800", color: colors.text, marginTop: 6, marginBottom: 4 },
  nudgeRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, flexWrap: "wrap" },
  nudgeLabel: { fontSize: 13, fontWeight: "600", color: colors.textMuted },
  nudgeBtn: { minWidth: 48, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.card },
  nudgeWide: { paddingHorizontal: 14 },
  nudgeBtnText: { fontSize: 18, fontWeight: "700", color: colors.text },
  dismissLink: { color: colors.primaryText, fontWeight: "600", fontSize: 13, marginTop: 4, paddingVertical: 12 },
  error: { color: colors.danger, textAlign: "center", marginTop: 10 },
  findingsListCard: { marginTop: 16, gap: 4 },
  findingsListRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  findingsListRowTitle: { fontSize: 14, fontWeight: "600", color: colors.text, flex: 1 },
});
