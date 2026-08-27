# Architecture

## Constraints that shape the design

- A Figma plugin only receives `documentchange` events while it is running. Live rerouting therefore works while the standalone UI or Bridge Tools is open. `Update all` repairs geometry after reopening.
- The watcher uses the current page's granular `nodechange` event, filters for geometry/layout properties, waits 250 ms after the latest batch, then redraws the small tracked set of page-level connectors. It never performs a deep page scan during interaction.
- A connector is a normal `VectorNode`; Figma Design has no public custom always-on overlay primitive. To keep it out of auto-layout/grid, the node is a direct child of `PageNode`, never of either endpoint or their container.
- Both integrations use `setSharedPluginData("swyod_smart_connectors", "smart-connector", ...)`. Connectors created by either plugin can therefore be recognized by the other. The namespace deliberately contains only alphanumeric characters and underscores, as required by Figma.

## Data model

Each connector vector owns its complete versioned record:

```ts
interface ConnectorData {
  version: 1
  aId: string
  bId: string
  config: {
    sideA: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM'
    sideB: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM'
    offsetA: number // 0..1 along A's chosen edge
    offsetB: number // 0..1 along B's chosen edge
    margin: number
    cornerRadius: number
    strokeWeight: number
    strokeStyle: 'SOLID' | 'DASHED'
    dash: number
    gap: number
    arrowA: StrokeCap
    arrowB: StrokeCap
    color: string
  }
}
```

There is no page registry to corrupt. Listing connections filters only `figma.currentPage.children`, because the engine guarantees that every connector is a direct page child. This is O(top-level layers), not O(all descendants), which is critical on large design-system pages.

## Geometry pipeline

1. Read each endpoint's page-coordinate `absoluteBoundingBox`.
2. Convert `(side, edgeOffset)` to a precise port on that box.
3. Add an outward lead point at `margin` pixels.
4. Connect both leads with an orthogonal H/V route (one bend for mixed sides, a centered dogleg for parallel side axes).
5. Remove duplicate and collinear points.
6. Normalize to vector-local coordinates and write a `VectorNetwork`.
7. Put independent arrow caps on the first/last vertex and `cornerRadius` on internal vertices.
8. position the vector at the page-level minimum X/Y.

This router does not yet perform obstacle avoidance. Rotated endpoints are treated through their axis-aligned absolute bounds in the MVP.

## Two hosts

### Standalone plugin

The Figma UI talks directly to `src/code.ts`. It supports create, edit, select, delete, and update-all.

### Design Toolkit through Bridge Tools

Design Toolkit cannot call `figma.*`. Its page sends `smart_connector_*` commands over its existing Canvas Bridge. Bridge Tools handles those commands in its Figma main sandbox, owns the `documentchange` watcher, and returns serializable state. This keeps one active Figma plugin and avoids competing plugin lifetimes.

## Future routing upgrades

- A* or visibility-graph obstacle avoidance over expanded endpoint/obstacle rectangles.
- Rotated edge ports using `absoluteTransform`, with a page-axis orthogonal route after a short normal-aligned stub.
- Manual waypoints stored in the same versioned record.
- Page index caching if connector counts become large; the vector remains the source of truth.
