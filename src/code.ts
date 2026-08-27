/// <reference types="@figma/plugin-typings" />

import {
  bakeSmartConnectors,
  bulkCreateSmartConnectors,
  createSmartConnector,
  deleteSmartConnector,
  getSmartConnectorState,
  installSmartConnectorWatcher,
  selectSmartConnector,
  swapSmartConnector,
  unbakeSmartConnectors,
  updateAllSmartConnectors,
  updateSmartConnector
} from './connectorEngine'

figma.showUI(__html__, { width: 300, height: 700, themeColors: true })

let stateQueued = false
async function sendState(message = ''): Promise<void> {
  if (stateQueued && !message) return
  stateQueued = true
  try {
    figma.ui.postMessage({ type: 'state', ...(await getSmartConnectorState()), message })
  } finally {
    stateQueued = false
  }
}

figma.on('selectionchange', () => { void sendState() })
figma.on('currentpagechange', () => { void sendState() })
installSmartConnectorWatcher(() => { void sendState() })

figma.ui.onmessage = async (message: {
  type: string
  id?: string
  config?: Record<string, unknown>
  drawEnabled?: boolean
  arrangeEnabled?: boolean
  topology?: string
  frameGapX?: number
  frameGapY?: number
  sectionPadding?: number
}) => {
  try {
    if (message.type === 'create') {
      await createSmartConnector({ config: message.config ?? {} })
      await sendState('Connector created.')
    } else if (message.type === 'bulk-create') {
      const result = await bulkCreateSmartConnectors({
        config: message.config ?? {},
        drawEnabled: message.drawEnabled,
        arrangeEnabled: message.arrangeEnabled,
        topology: message.topology,
        frameGapX: message.frameGapX,
        frameGapY: message.frameGapY,
        sectionPadding: message.sectionPadding
      })
      await sendState(`Created ${result.created}; arranged ${result.arranged}.`)
    } else if (message.type === 'save') {
      await updateSmartConnector({ connectorId: message.id, config: message.config ?? {} })
      await sendState('Connector updated.')
    } else if (message.type === 'swap') {
      await swapSmartConnector({ connectorId: message.id })
      await sendState('Direction swapped.')
    } else if (message.type === 'update-all') {
      const result = await updateAllSmartConnectors(true)
      await sendState(`Updated ${result.updated}; broken ${result.broken}.`)
    } else if (message.type === 'bake') {
      const result = await bakeSmartConnectors(message.id ? [message.id] : undefined)
      await sendState(`Baked ${result.baked}; skipped ${result.skipped}.`)
    } else if (message.type === 'unbake') {
      const result = await unbakeSmartConnectors(message.id ? [message.id] : undefined)
      await sendState(`Unbaked ${result.unbaked}.`)
    } else if (message.type === 'select') {
      await selectSmartConnector({ connectorId: message.id })
    } else if (message.type === 'delete') {
      await deleteSmartConnector({ connectorId: message.id })
      await sendState('Connector deleted.')
    }
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    figma.notify(text, { error: true })
    await sendState(text)
  }
}

void updateAllSmartConnectors(false).then(() => sendState())
