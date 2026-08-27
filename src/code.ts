/// <reference types="@figma/plugin-typings" />

type Side = "LEFT" | "RIGHT" | "TOP" | "BOTTOM";
type Arrowhead = "NONE" | "ARROW_LINES" | "ARROW_EQUILATERAL";
type StrokeStyle = "SOLID" | "DASHED";

interface ConnectorConfig {
  sideA: Side;
  sideB: Side;
  offsetA: number;
  offsetB: number;
  margin: number;
  cornerRadius: number;
  strokeWeight: number;
  strokeStyle: StrokeStyle;
  dash: number;
  gap: number;
  arrowA: Arrowhead;
  arrowB: Arrowhead;
  color: string;
}

interface ConnectorData {
  version: 1;
  aId: string;
  bId: string;
  config: ConnectorConfig;
}

interface Point {
  x: number;
  y: number;
}

const DATA_KEY = "smart-connector";
// Figma only permits alphanumeric characters and underscores in shared-data namespaces.
const SHARED_NAMESPACE = "swyod_smart_connectors";
const DEBOUNCE_MS = 250;
const GEOMETRY_PROPERTIES = new Set<string>([
  "x", "y", "width", "height", "rotation", "relativeTransform",
  "layoutMode", "layoutPositioning", "layoutGrow",
  "primaryAxisSizingMode", "counterAxisSizingMode",
  "paddingLeft", "paddingRight", "paddingTop", "paddingBottom", "itemSpacing"
]);
let knownConnectorIds = new Set<string>();

const defaults: ConnectorConfig = {
  sideA: "RIGHT",
  sideB: "LEFT",
  offsetA: 0.35,
  offsetB: 0.35,
  margin: 16,
  cornerRadius: 8,
  strokeWeight: 2,
  strokeStyle: "SOLID",
  dash: 8,
  gap: 6,
  arrowA: "NONE",
  arrowB: "ARROW_LINES",
  color: "#1F2937"
};

figma.showUI(__html__, { width: 320, height: 620, themeColors: true });

function isSceneNode(node: BaseNode | null): node is SceneNode {
  return !!node && node.type !== "DOCUMENT" && node.type !== "PAGE";
}

function isConnector(node: BaseNode | null): node is VectorNode {
  return !!node && node.type === "VECTOR" && node.getSharedPluginData(SHARED_NAMESPACE, DATA_KEY) !== "";
}

function readData(node: VectorNode): ConnectorData | null {
  try {
    const data = JSON.parse(node.getSharedPluginData(SHARED_NAMESPACE, DATA_KEY)) as ConnectorData;
    return data.version === 1 ? data : null;
  } catch {
    return null;
  }
}

function normalizeConfig(input: Partial<ConnectorConfig>): ConnectorConfig {
  const value = { ...defaults, ...input };
  value.offsetA = clamp(Number(value.offsetA), 0, 1);
  value.offsetB = clamp(Number(value.offsetB), 0, 1);
  value.margin = clamp(Number(value.margin), 0, 500);
  value.cornerRadius = clamp(Number(value.cornerRadius), 0, 100);
  value.strokeWeight = clamp(Number(value.strokeWeight), 0.25, 32);
  value.dash = clamp(Number(value.dash), 1, 100);
  value.gap = clamp(Number(value.gap), 1, 100);
  value.color = /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : defaults.color;
  return value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function edgePoint(box: Rect, side: Side, offset: number): Point {
  switch (side) {
    case "LEFT": return { x: box.x, y: box.y + box.height * offset };
    case "RIGHT": return { x: box.x + box.width, y: box.y + box.height * offset };
    case "TOP": return { x: box.x + box.width * offset, y: box.y };
    case "BOTTOM": return { x: box.x + box.width * offset, y: box.y + box.height };
  }
}

function normal(side: Side): Point {
  switch (side) {
    case "LEFT": return { x: -1, y: 0 };
    case "RIGHT": return { x: 1, y: 0 };
    case "TOP": return { x: 0, y: -1 };
    case "BOTTOM": return { x: 0, y: 1 };
  }
}

function add(a: Point, b: Point, scale = 1): Point {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale };
}

function horizontal(side: Side): boolean {
  return side === "LEFT" || side === "RIGHT";
}

function route(aBox: Rect, bBox: Rect, config: ConnectorConfig): Point[] {
  const portA = edgePoint(aBox, config.sideA, config.offsetA);
  const portB = edgePoint(bBox, config.sideB, config.offsetB);
  const leadA = add(portA, normal(config.sideA), config.margin);
  const leadB = add(portB, normal(config.sideB), config.margin);
  const points: Point[] = [portA, leadA];

  if (horizontal(config.sideA) && horizontal(config.sideB)) {
    const middleX = (leadA.x + leadB.x) / 2;
    points.push({ x: middleX, y: leadA.y }, { x: middleX, y: leadB.y });
  } else if (!horizontal(config.sideA) && !horizontal(config.sideB)) {
    const middleY = (leadA.y + leadB.y) / 2;
    points.push({ x: leadA.x, y: middleY }, { x: leadB.x, y: middleY });
  } else if (horizontal(config.sideA)) {
    points.push({ x: leadB.x, y: leadA.y });
  } else {
    points.push({ x: leadA.x, y: leadB.y });
  }

  points.push(leadB, portB);
  return simplify(points);
}

function simplify(points: Point[]): Point[] {
  const unique = points.filter((point, index) => {
    if (index === 0) return true;
    const previous = points[index - 1];
    return point.x !== previous.x || point.y !== previous.y;
  });

  return unique.filter((point, index) => {
    if (index === 0 || index === unique.length - 1) return true;
    const before = unique[index - 1];
    const after = unique[index + 1];
    return !((before.x === point.x && point.x === after.x) ||
      (before.y === point.y && point.y === after.y));
  });
}

function hexToRgb(hex: string): RGB {
  return {
    r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255,
    b: parseInt(hex.slice(5, 7), 16) / 255
  };
}

async function draw(node: VectorNode, data: ConnectorData): Promise<"ok" | "broken"> {
  const [a, b] = await Promise.all([
    figma.getNodeByIdAsync(data.aId),
    figma.getNodeByIdAsync(data.bId)
  ]);
  if (!isSceneNode(a) || !isSceneNode(b) || !a.absoluteBoundingBox || !b.absoluteBoundingBox) {
    return "broken";
  }

  // The router intentionally works in page coordinates. This keeps the vector at
  // page level and therefore out of both objects' auto-layout/grid hierarchies.
  const points = route(a.absoluteBoundingBox, b.absoluteBoundingBox, data.config);
  const minX = Math.min(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const local = points.map((point) => ({ x: point.x - minX, y: point.y - minY }));

  const vertices: VectorVertex[] = local.map((point, index) => ({
    x: point.x,
    y: point.y,
    strokeCap: index === 0
      ? data.config.arrowA
      : index === local.length - 1
        ? data.config.arrowB
        : "NONE",
    strokeJoin: "ROUND",
    cornerRadius: index > 0 && index < local.length - 1 ? data.config.cornerRadius : 0
  }));
  const segments: VectorSegment[] = local.slice(1).map((_, index) => ({
    start: index,
    end: index + 1
  }));

  await node.setVectorNetworkAsync({ vertices, segments, regions: [] });
  node.x = minX;
  node.y = minY;
  node.fills = [];
  node.strokes = [{ type: "SOLID", color: hexToRgb(data.config.color) }];
  node.strokeWeight = data.config.strokeWeight;
  node.strokeJoin = "ROUND";
  node.dashPattern = data.config.strokeStyle === "DASHED"
    ? [data.config.dash, data.config.gap]
    : [];
  return "ok";
}

function connectorsOnPage(): VectorNode[] {
  // Connectors are direct page children by design. Avoid a deep scan of every
  // node on large pages whenever UI state or document changes are processed.
  return figma.currentPage.children.filter(isConnector);
}

function refreshKnownConnectorIds(): void {
  knownConnectorIds = new Set(connectorsOnPage().map((node) => node.id));
}

async function createConnector(configInput: Partial<ConnectorConfig>): Promise<void> {
  const targets = figma.currentPage.selection.filter((node) => !isConnector(node));
  if (targets.length !== 2) {
    throw new Error("Select exactly two non-connector layers: A first, then B.");
  }
  const config = normalizeConfig(configInput);
  const node = figma.createVector();
  const data: ConnectorData = { version: 1, aId: targets[0].id, bId: targets[1].id, config };
  node.name = `Smart Connector · ${targets[0].name} → ${targets[1].name}`;
  node.setSharedPluginData(SHARED_NAMESPACE, DATA_KEY, JSON.stringify(data));
  knownConnectorIds.add(node.id);
  node.setRelaunchData({ edit: "Edit smart connector" });
  const status = await draw(node, data);
  if (status === "broken") {
    node.remove();
    throw new Error("One of the selected layers has no usable bounds.");
  }
  figma.currentPage.selection = [node];
  figma.viewport.scrollAndZoomIntoView([node]);
}

async function updateConnector(node: VectorNode, configInput?: Partial<ConnectorConfig>): Promise<"ok" | "broken"> {
  const data = readData(node);
  if (!data) return "broken";
  if (configInput) {
    data.config = normalizeConfig({ ...data.config, ...configInput });
    node.setSharedPluginData(SHARED_NAMESPACE, DATA_KEY, JSON.stringify(data));
  }
  return draw(node, data);
}

async function updateAll(): Promise<{ updated: number; broken: number }> {
  let updated = 0;
  let broken = 0;
  for (const node of connectorsOnPage()) {
    if (await updateConnector(node) === "ok") updated += 1;
    else broken += 1;
  }
  return { updated, broken };
}

async function describe(node: VectorNode) {
  const data = readData(node);
  if (!data) return null;
  const [a, b] = await Promise.all([
    figma.getNodeByIdAsync(data.aId),
    figma.getNodeByIdAsync(data.bId)
  ]);
  return {
    id: node.id,
    name: node.name,
    aName: a?.name ?? "Missing layer",
    bName: b?.name ?? "Missing layer",
    broken: !isSceneNode(a) || !isSceneNode(b),
    config: data.config
  };
}

async function sendState(message?: string): Promise<void> {
  const selection = figma.currentPage.selection;
  const selectedConnector = selection.length === 1 && isConnector(selection[0])
    ? await describe(selection[0])
    : null;
  const targetNames = selection.filter((node) => !isConnector(node)).map((node) => node.name);
  const connectorDetails = await Promise.all(connectorsOnPage().map(describe));
  figma.ui.postMessage({
    type: "state",
    targetNames,
    canCreate: targetNames.length === 2,
    selectedConnector,
    connectors: connectorDetails.filter(Boolean),
    message
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
let watchedPage: PageNode | null = null;

const onNodeChange = (event: NodeChangeEvent): void => {
  const externalGeometryChange = event.nodeChanges.some((change) => {
    const id = change.node.id;
    if (knownConnectorIds.has(id)) {
      if (change.type === "DELETE") knownConnectorIds.delete(id);
      return false;
    }
    if (change.type === "CREATE" || change.type === "DELETE") return true;
    return change.type === "PROPERTY_CHANGE" &&
      change.properties.some((property) => GEOMETRY_PROPERTIES.has(property));
  });
  if (!externalGeometryChange) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    refreshKnownConnectorIds();
    const result = await updateAll();
    await sendState(result.broken ? `${result.broken} connector(s) have missing endpoints.` : undefined);
  }, DEBOUNCE_MS);
};

function watchCurrentPage(): void {
  if (watchedPage) watchedPage.off("nodechange", onNodeChange);
  watchedPage = figma.currentPage;
  watchedPage.on("nodechange", onNodeChange);
  refreshKnownConnectorIds();
}

figma.on("selectionchange", () => { void sendState(); });
figma.on("currentpagechange", () => {
  watchCurrentPage();
  void updateAll().then(() => sendState());
});
watchCurrentPage();

figma.ui.onmessage = async (message: {
  type: string;
  config?: Partial<ConnectorConfig>;
  id?: string;
}) => {
  try {
    if (message.type === "create") {
      await createConnector(message.config ?? {});
      await sendState("Connector created.");
    } else if (message.type === "save") {
      const node = message.id ? await figma.getNodeByIdAsync(message.id) : null;
      if (!isConnector(node)) throw new Error("Select an existing smart connector first.");
      await updateConnector(node, message.config ?? {});
      await sendState("Connector updated.");
    } else if (message.type === "update-all") {
      const result = await updateAll();
      await sendState(`Updated ${result.updated}; broken ${result.broken}.`);
    } else if (message.type === "select") {
      const node = message.id ? await figma.getNodeByIdAsync(message.id) : null;
      if (!isConnector(node)) throw new Error("Connector no longer exists.");
      figma.currentPage.selection = [node];
      figma.viewport.scrollAndZoomIntoView([node]);
    } else if (message.type === "delete") {
      const node = message.id ? await figma.getNodeByIdAsync(message.id) : null;
      if (!isConnector(node)) throw new Error("Connector no longer exists.");
      knownConnectorIds.delete(node.id);
      node.remove();
      await sendState("Connector deleted.");
    }
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    figma.notify(text, { error: true });
    await sendState(text);
  }
};

void updateAll().then(() => sendState());
