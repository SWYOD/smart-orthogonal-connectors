export type SmartConnectorSide = 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM'
export type SmartConnectorArrow = 'NONE' | 'ARROW_LINES' | 'ARROW_EQUILATERAL'

export interface SmartConnectorConfig {
  sideA: SmartConnectorSide
  sideB: SmartConnectorSide
  offsetA: number
  offsetB: number
  margin: number
  cornerRadius: number
  strokeWeight: number
  strokeStyle: 'SOLID' | 'DASHED'
  dash: number
  gap: number
  arrowA: SmartConnectorArrow
  arrowB: SmartConnectorArrow
  color: string
}

interface SmartConnectorData {
  version: 1
  aId: string
  bId: string
  config: SmartConnectorConfig
}

interface Point { x: number; y: number }

// Figma only permits alphanumeric characters and underscores in shared-data namespaces.
const NAMESPACE = 'swyod_smart_connectors'
const DATA_KEY = 'smart-connector'
const DEBOUNCE_MS = 250
const GEOMETRY_PROPERTIES = new Set<string>([
  'x', 'y', 'width', 'height', 'rotation', 'relativeTransform',
  'layoutMode', 'layoutPositioning', 'layoutGrow',
  'primaryAxisSizingMode', 'counterAxisSizingMode',
  'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'itemSpacing'
])
let knownConnectorIds = new Set<string>()
const defaults: SmartConnectorConfig = {
  sideA: 'RIGHT', sideB: 'LEFT', offsetA: 0.35, offsetB: 0.35,
  margin: 16, cornerRadius: 8, strokeWeight: 2, strokeStyle: 'SOLID',
  dash: 8, gap: 6, arrowA: 'NONE', arrowB: 'ARROW_LINES', color: '#1F2937'
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))

function isSceneNode(node: BaseNode | null | undefined): node is SceneNode {
  return !!node && node.type !== 'DOCUMENT' && node.type !== 'PAGE'
}

function isSmartConnector(node: BaseNode | null | undefined): node is VectorNode {
  return !!node && node.type === 'VECTOR' && node.getSharedPluginData(NAMESPACE, DATA_KEY) !== ''
}

function readData(node: VectorNode): SmartConnectorData | null {
  try {
    const value = JSON.parse(node.getSharedPluginData(NAMESPACE, DATA_KEY)) as SmartConnectorData
    return value.version === 1 ? value : null
  } catch { return null }
}

function configFrom(input: Partial<SmartConnectorConfig> = {}): SmartConnectorConfig {
  const value = { ...defaults, ...input }
  value.offsetA = clamp(Number(value.offsetA), 0, 1)
  value.offsetB = clamp(Number(value.offsetB), 0, 1)
  value.margin = clamp(Number(value.margin), 0, 500)
  value.cornerRadius = clamp(Number(value.cornerRadius), 0, 100)
  value.strokeWeight = clamp(Number(value.strokeWeight), 0.25, 32)
  value.dash = clamp(Number(value.dash), 1, 100)
  value.gap = clamp(Number(value.gap), 1, 100)
  value.color = /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : defaults.color
  return value
}

function edgePoint(box: Rect, side: SmartConnectorSide, offset: number): Point {
  if (side === 'LEFT') return { x: box.x, y: box.y + box.height * offset }
  if (side === 'RIGHT') return { x: box.x + box.width, y: box.y + box.height * offset }
  if (side === 'TOP') return { x: box.x + box.width * offset, y: box.y }
  return { x: box.x + box.width * offset, y: box.y + box.height }
}

function normal(side: SmartConnectorSide): Point {
  if (side === 'LEFT') return { x: -1, y: 0 }
  if (side === 'RIGHT') return { x: 1, y: 0 }
  if (side === 'TOP') return { x: 0, y: -1 }
  return { x: 0, y: 1 }
}

const isHorizontal = (side: SmartConnectorSide): boolean => side === 'LEFT' || side === 'RIGHT'

function simplify(points: Point[]): Point[] {
  const unique = points.filter((p, i) => i === 0 || p.x !== points[i - 1]!.x || p.y !== points[i - 1]!.y)
  return unique.filter((p, i) => {
    if (i === 0 || i === unique.length - 1) return true
    const before = unique[i - 1]!
    const after = unique[i + 1]!
    return !((before.x === p.x && p.x === after.x) || (before.y === p.y && p.y === after.y))
  })
}

function route(aBox: Rect, bBox: Rect, config: SmartConnectorConfig): Point[] {
  const a = edgePoint(aBox, config.sideA, config.offsetA)
  const b = edgePoint(bBox, config.sideB, config.offsetB)
  const an = normal(config.sideA)
  const bn = normal(config.sideB)
  const al = { x: a.x + an.x * config.margin, y: a.y + an.y * config.margin }
  const bl = { x: b.x + bn.x * config.margin, y: b.y + bn.y * config.margin }
  const points: Point[] = [a, al]
  if (isHorizontal(config.sideA) && isHorizontal(config.sideB)) {
    const x = (al.x + bl.x) / 2
    points.push({ x, y: al.y }, { x, y: bl.y })
  } else if (!isHorizontal(config.sideA) && !isHorizontal(config.sideB)) {
    const y = (al.y + bl.y) / 2
    points.push({ x: al.x, y }, { x: bl.x, y })
  } else if (isHorizontal(config.sideA)) points.push({ x: bl.x, y: al.y })
  else points.push({ x: al.x, y: bl.y })
  points.push(bl, b)
  return simplify(points)
}

function rgb(hex: string): RGB {
  return { r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 }
}

async function render(node: VectorNode, data: SmartConnectorData): Promise<'ok' | 'broken'> {
  const [a, b] = await Promise.all([figma.getNodeByIdAsync(data.aId), figma.getNodeByIdAsync(data.bId)])
  if (!isSceneNode(a) || !isSceneNode(b) || !a.absoluteBoundingBox || !b.absoluteBoundingBox) return 'broken'
  const points = route(a.absoluteBoundingBox, b.absoluteBoundingBox, data.config)
  const minX = Math.min(...points.map((p) => p.x)); const minY = Math.min(...points.map((p) => p.y))
  const local = points.map((p) => ({ x: p.x - minX, y: p.y - minY }))
  const vertices: VectorVertex[] = local.map((p, i) => ({
    ...p,
    strokeCap: i === 0 ? data.config.arrowA : i === local.length - 1 ? data.config.arrowB : 'NONE',
    strokeJoin: 'ROUND',
    cornerRadius: i > 0 && i < local.length - 1 ? data.config.cornerRadius : 0
  }))
  const segments: VectorSegment[] = local.slice(1).map((_, i) => ({ start: i, end: i + 1 }))
  await node.setVectorNetworkAsync({ vertices, segments, regions: [] })
  node.x = minX; node.y = minY; node.fills = []
  node.strokes = [{ type: 'SOLID', color: rgb(data.config.color) }]
  node.strokeWeight = data.config.strokeWeight; node.strokeJoin = 'ROUND'
  node.dashPattern = data.config.strokeStyle === 'DASHED' ? [data.config.dash, data.config.gap] : []
  return 'ok'
}

function all(): VectorNode[] {
  // Smart connectors are guaranteed to be direct PageNode children. A deep
  // findAll here made every selection poll and document-change batch traverse
  // very large design-system pages and could freeze Figma.
  return figma.currentPage.children.filter(isSmartConnector)
}

function refreshKnownConnectorIds(): void {
  knownConnectorIds = new Set(all().map((node) => node.id))
}

async function details(node: VectorNode): Promise<Record<string, unknown> | null> {
  const data = readData(node); if (!data) return null
  const [a, b] = await Promise.all([figma.getNodeByIdAsync(data.aId), figma.getNodeByIdAsync(data.bId)])
  return { id: node.id, name: node.name, aName: a?.name ?? 'Missing layer', bName: b?.name ?? 'Missing layer', broken: !isSceneNode(a) || !isSceneNode(b), config: data.config }
}

export async function getSmartConnectorState(): Promise<Record<string, unknown>> {
  const selection = figma.currentPage.selection
  const selectedConnector = selection.length === 1 && isSmartConnector(selection[0]) ? await details(selection[0]) : null
  const targetNames = selection.filter((node) => !isSmartConnector(node)).map((node) => node.name)
  return { connected: true, targetNames, canCreate: targetNames.length === 2, selectedConnector, connectors: (await Promise.all(all().map(details))).filter(Boolean) }
}

export async function createSmartConnector(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  let endpoints: SceneNode[] = []
  const requested = [params.aId, params.bId].filter((id): id is string => typeof id === 'string')
  if (requested.length === 2) {
    for (const id of requested) { const node = await figma.getNodeByIdAsync(id); if (isSceneNode(node)) endpoints.push(node) }
  } else endpoints = figma.currentPage.selection.filter((node) => !isSmartConnector(node))
  if (endpoints.length !== 2) throw new Error('Select exactly two non-connector layers in Figma.')
  const config = configFrom((params.config ?? {}) as Partial<SmartConnectorConfig>)
  const node = figma.createVector()
  const data: SmartConnectorData = { version: 1, aId: endpoints[0]!.id, bId: endpoints[1]!.id, config }
  node.name = `Smart Connector · ${endpoints[0]!.name} → ${endpoints[1]!.name}`
  node.setSharedPluginData(NAMESPACE, DATA_KEY, JSON.stringify(data))
  knownConnectorIds.add(node.id)
  if (await render(node, data) === 'broken') { node.remove(); throw new Error('Endpoint bounds are unavailable.') }
  figma.currentPage.selection = [node]
  return (await details(node)) ?? {}
}

export async function updateSmartConnector(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const node = await figma.getNodeByIdAsync(String(params.connectorId ?? ''))
  if (!isSmartConnector(node)) throw new Error('Smart connector not found.')
  const data = readData(node); if (!data) throw new Error('Invalid smart connector data.')
  data.config = configFrom({ ...data.config, ...((params.config ?? {}) as Partial<SmartConnectorConfig>) })
  node.setSharedPluginData(NAMESPACE, DATA_KEY, JSON.stringify(data))
  await render(node, data)
  return (await details(node)) ?? {}
}

export async function updateAllSmartConnectors(): Promise<{ updated: number; broken: number }> {
  let updated = 0; let broken = 0
  for (const node of all()) {
    const data = readData(node)
    if (data && await render(node, data) === 'ok') updated += 1; else broken += 1
  }
  return { updated, broken }
}

export async function selectSmartConnector(params: Record<string, unknown>): Promise<void> {
  const node = await figma.getNodeByIdAsync(String(params.connectorId ?? ''))
  if (!isSmartConnector(node)) throw new Error('Smart connector not found.')
  figma.currentPage.selection = [node]; figma.viewport.scrollAndZoomIntoView([node])
}

export async function deleteSmartConnector(params: Record<string, unknown>): Promise<void> {
  const node = await figma.getNodeByIdAsync(String(params.connectorId ?? ''))
  if (!isSmartConnector(node)) throw new Error('Smart connector not found.')
  knownConnectorIds.delete(node.id)
  node.remove()
}

let installed = false
export function installSmartConnectorWatcher(): void {
  if (installed) return
  installed = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let watchedPage: PageNode | null = null

  const onNodeChange = (event: NodeChangeEvent): void => {
    const relevant = event.nodeChanges.some((change) => {
      const id = change.node.id
      if (knownConnectorIds.has(id)) {
        if (change.type === 'DELETE') knownConnectorIds.delete(id)
        return false
      }
      if (change.type === 'CREATE' || change.type === 'DELETE') return true
      return change.type === 'PROPERTY_CHANGE' && change.properties.some((property) => GEOMETRY_PROPERTIES.has(property))
    })
    if (!relevant) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      refreshKnownConnectorIds()
      void updateAllSmartConnectors()
    }, DEBOUNCE_MS)
  }

  const watchCurrentPage = (): void => {
    if (watchedPage) watchedPage.off('nodechange', onNodeChange)
    watchedPage = figma.currentPage
    watchedPage.on('nodechange', onNodeChange)
    refreshKnownConnectorIds()
  }

  watchCurrentPage()
  figma.on('currentpagechange', () => {
    watchCurrentPage()
    void updateAllSmartConnectors()
  })
  void updateAllSmartConnectors()
}
