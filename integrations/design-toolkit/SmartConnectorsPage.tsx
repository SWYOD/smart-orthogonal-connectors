import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Link2, RefreshCw, Save, Trash2 } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { run } from '../lib/canvasBridge'
import { useCanvasBridge } from '../lib/useCanvasBridge'
import { usePersistedState } from '../lib/usePersistedState'
import './ToolPage.css'
import './SmartConnectorsPage.css'

type Tab = 'flow' | 'style' | 'layout'
type Side = 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM'
type Arrowhead = 'NONE' | 'ARROW_LINES' | 'ARROW_EQUILATERAL'
interface Config {
  sideA: Side; sideB: Side; offsetA: number; offsetB: number; margin: number; cornerRadius: number
  strokeWeight: number; strokeStyle: 'SOLID' | 'DASHED'; dash: number; gap: number
  arrowA: Arrowhead; arrowB: Arrowhead; color: string
}
interface Connector { id: string; aName: string; bName: string; broken: boolean; config: Config }
interface ConnectorState { canCreate: boolean; targetNames: string[]; selectedConnector: Connector | null; connectors: Connector[] }

const DEFAULT: Config = {
  sideA: 'RIGHT', sideB: 'LEFT', offsetA: 0.35, offsetB: 0.35, margin: 16,
  cornerRadius: 8, strokeWeight: 2, strokeStyle: 'SOLID', dash: 8, gap: 6,
  arrowA: 'NONE', arrowB: 'ARROW_LINES', color: '#1F2937'
}

export function SmartConnectorsPage(): React.JSX.Element {
  const bridge = useCanvasBridge()
  const [tab, setTab] = useState<Tab>('flow')
  const [config, setConfig] = usePersistedState<Config>('smart-connectors.config', DEFAULT)
  const [state, setState] = useState<ConnectorState>({ canCreate: false, targetNames: [], selectedConnector: null, connectors: [] })
  const [message, setMessage] = useState('')
  const loadedConnectorId = useRef<string | null>(null)
  const patch = (value: Partial<Config>): void => setConfig((current) => ({ ...current, ...value }))

  const refresh = useCallback(async (): Promise<void> => {
    if (bridge !== 'connected') return
    const response = await run('smart_connector_state')
    if (!response.ok || !response.result) {
      if (response.error) setMessage(response.error)
      return
    }
    const next = response.result as ConnectorState
    setState(next)
    const nextId = next.selectedConnector?.id ?? null
    if (next.selectedConnector && nextId !== loadedConnectorId.current) {
      setConfig(next.selectedConnector.config)
    }
    loadedConnectorId.current = nextId
  }, [bridge, setConfig])

  useEffect(() => {
    void refresh()
    if (bridge !== 'connected') return
    const timer = window.setInterval(() => void refresh(), 1200)
    return () => window.clearInterval(timer)
  }, [bridge, refresh])

  const action = async (command: string, params: Record<string, unknown> = {}): Promise<void> => {
    setMessage('')
    const response = await run(command, params)
    setMessage(response.ok ? 'Готово' : response.error ?? 'Неизвестная ошибка')
    await refresh()
  }

  const selected = state.selectedConnector
  const names = selected ? [selected.aName, selected.bName] : state.targetNames
  return (
    <div className="tool-page smart-connectors-page">
      <header className="tool-page__header">
        <Breadcrumbs items={[{ label: 'Инструменты', to: '/' }, { label: 'Smart Connectors' }]} />
      </header>

      <div className="smart-connectors-shell">
        <div className="smart-connectors-topbar">
          <span className="smart-connectors-mark"><ArrowRight size={12} /></span>
          <span className="smart-connectors-title">Smart Connectors</span>
          <span className={`smart-connectors-live${bridge === 'connected' ? ' is-online' : ''}`}>{bridge === 'connected' ? 'Live' : 'Offline'}</span>
        </div>

        <div className="smart-connectors-tabs">
          {(['flow', 'style', 'layout'] as Tab[]).map((item) => (
            <button key={item} className={`smart-connectors-tab${tab === item ? ' is-active' : ''}`} onClick={() => setTab(item)}>{item[0].toUpperCase() + item.slice(1)}</button>
          ))}
          <span className="smart-connectors-tabs-spacer" />
          <button className="smart-connectors-icon-button" disabled={bridge !== 'connected'} title="Пересчитать все" onClick={() => void action('smart_connector_update_all')}><RefreshCw size={14} /></button>
        </div>

        <div className="smart-connectors-content">
          {bridge !== 'connected' && <div className="smart-connectors-banner">Откройте Bridge Tools в Figma — Toolkit подключится автоматически.</div>}

          {tab === 'flow' && <>
            <InspectorSection title="Создание" meta={`${state.targetNames.length} / 2`}>
              <div className={`smart-connectors-selection${state.canCreate ? ' is-ready' : ''}`}>
                <span className="smart-connectors-status-dot" />
                <span className="smart-connectors-selection-text">{state.canCreate ? state.targetNames.join(' → ') : 'Выберите ровно два слоя'}</span>
                <button className="smart-connectors-primary" disabled={bridge !== 'connected' || !state.canCreate} onClick={() => void action('smart_connector_create', { config })}><Link2 size={13} />Связать</button>
              </div>
              {message && <div className="smart-connectors-notice">{message}</div>}
            </InspectorSection>

            <InspectorSection title="Connection" meta="A → B">
              <div className="smart-connectors-connection-name">{selected ? `${selected.aName} → ${selected.bName}` : 'Выберите существующий коннектор'}</div>
              <EndpointEditor label="A" name={names[0] ?? 'Начало'} side={config.sideA} offset={config.offsetA} arrow={config.arrowA} onSide={(sideA) => patch({ sideA })} onOffset={(offsetA) => patch({ offsetA })} onArrow={(arrowA) => patch({ arrowA })} />
              <EndpointEditor label="B" name={names[1] ?? 'Конец'} side={config.sideB} offset={config.offsetB} arrow={config.arrowB} onSide={(sideB) => patch({ sideB })} onOffset={(offsetB) => patch({ offsetB })} onArrow={(arrowB) => patch({ arrowB })} />
            </InspectorSection>

            <InspectorSection title="Связи на странице" meta={String(state.connectors.length)}>
              <div className="smart-connectors-list">
                {state.connectors.length === 0 && <span className="smart-connectors-empty">Пока нет связей</span>}
                {state.connectors.map((item) => (
                  <button key={item.id} className={`smart-connectors-item${item.id === selected?.id ? ' is-active' : ''}${item.broken ? ' is-broken' : ''}`} onClick={() => void action('smart_connector_select', { connectorId: item.id })}>
                    <span className="smart-connectors-line" /><span>{item.aName} → {item.bName}</span>
                  </button>
                ))}
              </div>
            </InspectorSection>
          </>}

          {tab === 'style' && <InspectorSection title="Stroke">
            <ControlRow label="Стиль"><Segmented value={config.strokeStyle} options={[['SOLID', '— Solid'], ['DASHED', '- - Dashed']]} onChange={(strokeStyle) => patch({ strokeStyle: strokeStyle as Config['strokeStyle'] })} /></ControlRow>
            <ControlRow label="Толщина"><NumberInput value={config.strokeWeight} min={0.25} step={0.25} onChange={(strokeWeight) => patch({ strokeWeight })} /></ControlRow>
            <ControlRow label="Радиус"><NumberInput value={config.cornerRadius} min={0} onChange={(cornerRadius) => patch({ cornerRadius })} /></ControlRow>
            <ControlRow label="Dash / gap"><div className="smart-connectors-pair"><NumberInput value={config.dash} min={1} onChange={(dash) => patch({ dash })} /><NumberInput value={config.gap} min={1} onChange={(gap) => patch({ gap })} /></div></ControlRow>
            <ControlRow label="Цвет"><div className="smart-connectors-color"><input type="color" value={config.color} onChange={(event) => patch({ color: event.target.value.toUpperCase() })} /><input type="text" value={config.color} maxLength={7} onChange={(event) => patch({ color: event.target.value.toUpperCase() })} /></div></ControlRow>
          </InspectorSection>}

          {tab === 'layout' && <InspectorSection title="Connector routing">
            <ControlRow label="Отступ"><NumberInput value={config.margin} min={0} onChange={(margin) => patch({ margin })} /></ControlRow>
            <div className="smart-connectors-notice">Отступ задаёт длину выхода линии из объекта до первого поворота. Коннектор остаётся на уровне страницы и не влияет на auto layout.</div>
          </InspectorSection>}
        </div>

        <div className="smart-connectors-footer">
          <button className="smart-connectors-save" disabled={!selected} onClick={() => selected && void action('smart_connector_update', { connectorId: selected.id, config })}><Save size={13} />Применить</button>
          <button disabled={bridge !== 'connected'} onClick={() => void action('smart_connector_update_all')}><RefreshCw size={13} />Обновить все</button>
          <button className="is-danger" disabled={!selected} title="Удалить" onClick={() => selected && void action('smart_connector_delete', { connectorId: selected.id })}><Trash2 size={14} /></button>
        </div>
      </div>
    </div>
  )
}

function InspectorSection({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }): React.JSX.Element {
  return <section className="smart-connectors-section"><div className="smart-connectors-section-head"><span>{title}</span>{meta && <span className="smart-connectors-meta">{meta}</span>}</div>{children}</section>
}

function ControlRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return <label className="smart-connectors-control-row"><span>{label}</span>{children}</label>
}

function NumberInput({ value, onChange, min, step = 1 }: { value: number; onChange: (value: number) => void; min?: number; step?: number }): React.JSX.Element {
  return <input className="smart-connectors-input" type="number" min={min} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
}

function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (value: string) => void }): React.JSX.Element {
  return <div className="smart-connectors-segmented">{options.map(([option, label]) => <button type="button" key={option} className={value === option ? 'is-active' : ''} onClick={() => onChange(option)}>{label}</button>)}</div>
}

function EndpointEditor({ label, name, side, offset, arrow, onSide, onOffset, onArrow }: { label: string; name: string; side: Side; offset: number; arrow: Arrowhead; onSide: (side: Side) => void; onOffset: (offset: number) => void; onArrow: (arrow: Arrowhead) => void }): React.JSX.Element {
  const sides: Side[] = ['LEFT', 'RIGHT', 'TOP', 'BOTTOM']
  return <div className="smart-connectors-endpoint">
    <div className="smart-connectors-endpoint-head"><span className="smart-connectors-endpoint-badge">{label}</span><span>{name}</span></div>
    <div className="smart-connectors-endpoint-controls">
      <select value={arrow} onChange={(event) => onArrow(event.target.value as Arrowhead)}><option value="NONE">Без</option><option value="ARROW_LINES">→</option><option value="ARROW_EQUILATERAL">▶</option></select>
      <div className="smart-connectors-side-picker">{sides.map((item) => <button type="button" key={item} data-side={item} className={side === item ? 'is-active' : ''} title={item} onClick={() => onSide(item)}><ArrowRight size={13} /></button>)}</div>
      <input type="number" min={0} max={100} value={Math.round(offset * 100)} title="Позиция вдоль стороны, %" onChange={(event) => onOffset(Number(event.target.value) / 100)} />
    </div>
  </div>
}
