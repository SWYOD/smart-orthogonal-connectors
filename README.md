# Smart Orthogonal Connectors for Figma Design

Smart connectors that stay linked to Figma Design layers and live at page level, so they never participate in auto-layout or grid.

## Features

- Two selected Figma Design layers become endpoints A and B.
- Automatic facing sides use the geometric center of each edge. Manual side and 0–100% edge offset remain available per endpoint.
- Multiple connectors for the same unordered pair receive deterministic symmetric lanes, including opposite-direction arrows.
- Orthogonal, smooth curved, and straight routing.
- Independent A/B arrowheads and margins; solid/dashed stroke, color, opacity, weight, corner radius, and dash/gap.
- Optional page-level labels with position, alignment, padding, typography, colors, background, border, and radius controls.
- Draw/Arrange automation and bulk connection for three or more selected layers.
- Live debounced rerouting on position/size/ancestor changes while the plugin is open.
- Existing connections can be selected, edited, updated, or deleted.
- Shared metadata namespace makes vectors interoperable with the Bridge Tools + Design Toolkit integration.
- Compact Flow / Style / Layout inspector UI, shared visually with the Design Toolkit instance.

## Development installation

1. Install dependencies:

   ```sh
   npm install
   ```

2. Build once or watch:

   ```sh
   npm run build
   npm run watch
   ```

3. In Figma Desktop open **Plugins → Development → Import plugin from manifest…**.
4. Choose this folder's `manifest.json`.
5. Run **Smart Orthogonal Connectors** from Development plugins.

The manifest contains a development placeholder ID. If Figma asks for an assigned ID, use **Create new plugin → Link existing plugin**, then copy the generated numeric `id` into `manifest.json`.

## Use

1. Select two layers for one connection, or three or more layers for bulk connection.
2. Keep endpoint sides on **Auto** for centered facing ports, or pin a side and edge offset manually.
3. Set routing, arrows, stroke, and optional label, then click **Connect**.
4. Keep the plugin open while moving/resizing layers for live updates.
5. Select a smart connector to edit it, or click it in the plugin list.

To draw two meeting arrows between the same cards, create one A → B and one B → A connector in Auto mode. They are placed on symmetric lanes automatically; their stroke and arrow styles remain independent.

## Important limits

- Figma plugins cannot run in the background after closing. Reopen the plugin and use **Update all** to repair stale geometry.
- Routing does not currently avoid unrelated obstacles.
- Rotated endpoint layers use their axis-aligned absolute bounding box.
- The vector is visible in the Layers panel because Figma Design exposes no custom non-layer overlay API. It remains a direct page child and does not affect auto-layout/grid sizing.

## Bridge Tools + Design Toolkit instance

The same engine is integrated into the local projects:

- Bridge Tools: a shared pure routing core, a Figma rendering engine, `smart_connector_*` commands, and a filtered `documentchange` watcher.
- Design Toolkit: a new **Smart Connectors** tool page using the existing Canvas Bridge connection.

After rebuilding, manually restart **Bridge Tools** in Figma; Figma cannot hot-reload an already running plugin. Start Design Toolkit, open the new Smart Connectors card, and keep Bridge Tools open. The Toolkit connection is automatic.

Standalone and Toolkit-created connectors share the namespace `swyod_smart_connectors`, so either host recognizes the same page-level vector nodes.

The metadata schema is version 2. Version-1 connectors are normalized when read and keep their prior manual port settings.

See `ARCHITECTURE.md` for the API decisions and the Bridge Tools integration model.
