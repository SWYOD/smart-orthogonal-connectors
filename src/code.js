"use strict";
/// <reference types="@figma/plugin-typings" />
const DATA_KEY = "smart-connector";
const SHARED_NAMESPACE = "com.swyod.smart-connectors";
const DEBOUNCE_MS = 80;
const defaults = {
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
figma.showUI(__html__, { width: 380, height: 690, themeColors: true });
function isSceneNode(node) {
    return !!node && node.type !== "DOCUMENT" && node.type !== "PAGE";
}
function isConnector(node) {
    return !!node && node.type === "VECTOR" && node.getSharedPluginData(SHARED_NAMESPACE, DATA_KEY) !== "";
}
function readData(node) {
    try {
        const data = JSON.parse(node.getSharedPluginData(SHARED_NAMESPACE, DATA_KEY));
        return data.version === 1 ? data : null;
    }
    catch {
        return null;
    }
}
function normalizeConfig(input) {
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
function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}
function edgePoint(box, side, offset) {
    switch (side) {
        case "LEFT": return { x: box.x, y: box.y + box.height * offset };
        case "RIGHT": return { x: box.x + box.width, y: box.y + box.height * offset };
        case "TOP": return { x: box.x + box.width * offset, y: box.y };
        case "BOTTOM": return { x: box.x + box.width * offset, y: box.y + box.height };
    }
}
function normal(side) {
    switch (side) {
        case "LEFT": return { x: -1, y: 0 };
        case "RIGHT": return { x: 1, y: 0 };
        case "TOP": return { x: 0, y: -1 };
        case "BOTTOM": return { x: 0, y: 1 };
    }
}
function add(a, b, scale = 1) {
    return { x: a.x + b.x * scale, y: a.y + b.y * scale };
}
function horizontal(side) {
    return side === "LEFT" || side === "RIGHT";
}
function route(aBox, bBox, config) {
    const portA = edgePoint(aBox, config.sideA, config.offsetA);
    const portB = edgePoint(bBox, config.sideB, config.offsetB);
    const leadA = add(portA, normal(config.sideA), config.margin);
    const leadB = add(portB, normal(config.sideB), config.margin);
    const points = [portA, leadA];
    if (horizontal(config.sideA) && horizontal(config.sideB)) {
        const middleX = (leadA.x + leadB.x) / 2;
        points.push({ x: middleX, y: leadA.y }, { x: middleX, y: leadB.y });
    }
    else if (!horizontal(config.sideA) && !horizontal(config.sideB)) {
        const middleY = (leadA.y + leadB.y) / 2;
        points.push({ x: leadA.x, y: middleY }, { x: leadB.x, y: middleY });
    }
    else if (horizontal(config.sideA)) {
        points.push({ x: leadB.x, y: leadA.y });
    }
    else {
        points.push({ x: leadA.x, y: leadB.y });
    }
    points.push(leadB, portB);
    return simplify(points);
}
function simplify(points) {
    const unique = points.filter((point, index) => {
        if (index === 0)
            return true;
        const previous = points[index - 1];
        return point.x !== previous.x || point.y !== previous.y;
    });
    return unique.filter((point, index) => {
        if (index === 0 || index === unique.length - 1)
            return true;
        const before = unique[index - 1];
        const after = unique[index + 1];
        return !((before.x === point.x && point.x === after.x) ||
            (before.y === point.y && point.y === after.y));
    });
}
function hexToRgb(hex) {
    return {
        r: parseInt(hex.slice(1, 3), 16) / 255,
        g: parseInt(hex.slice(3, 5), 16) / 255,
        b: parseInt(hex.slice(5, 7), 16) / 255
    };
}
async function draw(node, data) {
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
    const vertices = local.map((point, index) => ({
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
    const segments = local.slice(1).map((_, index) => ({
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
function connectorsOnPage() {
    return figma.currentPage.findAll((node) => isConnector(node));
}
async function createConnector(configInput) {
    const targets = figma.currentPage.selection.filter((node) => !isConnector(node));
    if (targets.length !== 2) {
        throw new Error("Select exactly two non-connector layers: A first, then B.");
    }
    const config = normalizeConfig(configInput);
    const node = figma.createVector();
    const data = { version: 1, aId: targets[0].id, bId: targets[1].id, config };
    node.name = `Smart Connector · ${targets[0].name} → ${targets[1].name}`;
    node.setSharedPluginData(SHARED_NAMESPACE, DATA_KEY, JSON.stringify(data));
    node.setRelaunchData({ edit: "Edit smart connector" });
    const status = await draw(node, data);
    if (status === "broken") {
        node.remove();
        throw new Error("One of the selected layers has no usable bounds.");
    }
    figma.currentPage.selection = [node];
    figma.viewport.scrollAndZoomIntoView([node]);
}
async function updateConnector(node, configInput) {
    const data = readData(node);
    if (!data)
        return "broken";
    if (configInput) {
        data.config = normalizeConfig({ ...data.config, ...configInput });
        node.setSharedPluginData(SHARED_NAMESPACE, DATA_KEY, JSON.stringify(data));
    }
    return draw(node, data);
}
async function updateAll() {
    let updated = 0;
    let broken = 0;
    for (const node of connectorsOnPage()) {
        if (await updateConnector(node) === "ok")
            updated += 1;
        else
            broken += 1;
    }
    return { updated, broken };
}
async function describe(node) {
    const data = readData(node);
    if (!data)
        return null;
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
async function sendState(message) {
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
let timer;
figma.on("documentchange", (event) => {
    const connectorIds = new Set(connectorsOnPage().map((node) => node.id));
    const externalGeometryChange = event.documentChanges.some((change) => {
        if (change.type !== "PROPERTY_CHANGE" && change.type !== "CREATE" && change.type !== "DELETE")
            return false;
        return !connectorIds.has(change.id);
    });
    if (!externalGeometryChange)
        return;
    if (timer)
        clearTimeout(timer);
    timer = setTimeout(async () => {
        const result = await updateAll();
        await sendState(result.broken ? `${result.broken} connector(s) have missing endpoints.` : undefined);
    }, DEBOUNCE_MS);
});
figma.on("selectionchange", () => { void sendState(); });
figma.on("currentpagechange", () => { void sendState(); });
figma.ui.onmessage = async (message) => {
    try {
        if (message.type === "create") {
            await createConnector(message.config ?? {});
            await sendState("Connector created.");
        }
        else if (message.type === "save") {
            const node = message.id ? await figma.getNodeByIdAsync(message.id) : null;
            if (!isConnector(node))
                throw new Error("Select an existing smart connector first.");
            await updateConnector(node, message.config ?? {});
            await sendState("Connector updated.");
        }
        else if (message.type === "update-all") {
            const result = await updateAll();
            await sendState(`Updated ${result.updated}; broken ${result.broken}.`);
        }
        else if (message.type === "select") {
            const node = message.id ? await figma.getNodeByIdAsync(message.id) : null;
            if (!isConnector(node))
                throw new Error("Connector no longer exists.");
            figma.currentPage.selection = [node];
            figma.viewport.scrollAndZoomIntoView([node]);
        }
        else if (message.type === "delete") {
            const node = message.id ? await figma.getNodeByIdAsync(message.id) : null;
            if (!isConnector(node))
                throw new Error("Connector no longer exists.");
            node.remove();
            await sendState("Connector deleted.");
        }
    }
    catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        figma.notify(text, { error: true });
        await sendState(text);
    }
};
void updateAll().then(() => sendState());
