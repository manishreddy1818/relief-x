import { useEffect, useId, useRef, useState } from 'react'
import L from 'leaflet'
import type { FeatureCollection, Geometry } from 'geojson'
import { Crosshair, Layers3, Minus, Plus } from 'lucide-react'
import type { OperationState, Position, Risk, Scenario, Vehicle } from '../../supabase/functions/_shared/relief/model.ts'
import { hasValidRoutePoints } from '../../supabase/functions/_shared/relief/planning.ts'
import { getVehiclePlacement } from '../lib/operations-directory'
import overview from './map-overview.json'
import 'leaflet/dist/leaflet.css'
import './operations-map.css'

interface OperationsMapProps {
  scenario: Scenario
  state: OperationState
  expanded?: boolean
  onZoneSelect: (id: string) => void
  onRouteSelect: (id: string) => void
  onSupplierSelect: (id: string) => void
  onVehicleSelect?: (vehicleId: string) => void
  onDestinationSelect?: (zoneId: string, missionId?: string) => void
}

const levelColors = { critical: '#f38190', high: '#e6ad58', moderate: '#a3afc2' }
const routeRiskDisplay: Record<Risk, { label: string; description: string; color: string; weight: number; dashArray?: string }> = {
  low: { label: 'Lower assessed risk', description: 'lower assessed risk with current supporting evidence', color: '#a6b4c7', weight: 2.6 },
  elevated: { label: 'Elevated', description: 'elevated assessed risk', color: '#e6ab54', weight: 2.7, dashArray: '9 5' },
  high: { label: 'High', description: 'high assessed risk', color: '#f59da7', weight: 3, dashArray: '10 4 2 4' },
  blocked: { label: 'Blocked', description: 'blocked route', color: '#ff6676', weight: 3.1, dashArray: '4 6' },
  unknown: { label: 'Unverified', description: 'unverified route evidence', color: '#8291a5', weight: 2.4, dashArray: '1 5' },
}
const routeRiskOrder: Risk[] = ['low', 'elevated', 'high', 'blocked', 'unknown']
const locationLegend = [
  { style: 'zone--moderate', label: 'Affected zone' },
  { style: 'depot', label: 'Supply depot' },
  { style: 'fleet', label: 'Exercise fleet location' },
  { style: 'destination', label: 'Delivery destination' },
  { style: 'closure', label: 'Approximate closure' },
]
const overviewStyles: Record<string, L.PathOptions> = {
  land: { stroke: false, fillColor: '#151e2a', fillOpacity: 1 },
  urban: { color: '#293543', weight: 1, fillColor: '#202b39', fillOpacity: 1 },
  lake: { stroke: false, fillColor: '#0b1521', fillOpacity: 1 },
  river: { color: '#354556', weight: 1.5, opacity: 1 },
}
const darkCanvas = 'https://services.arcgisonline.com/arcgis/rest/services/Canvas'
const overlayLayers = [
  { id: 'zones', label: 'Affected zones' },
  { id: 'depots', label: 'Supply depots' },
  { id: 'fleet', label: 'Fleet locations' },
  { id: 'destinations', label: 'Delivery destinations' },
  { id: 'closures', label: 'Road closure reports' },
  { id: 'routes', label: 'Delivery routes' },
] as const
type LayerId = typeof overlayLayers[number]['id']
type MapGroups = Record<LayerId, L.LayerGroup>
type BaseMode = 'loading' | 'tiles' | 'overview'

interface MapMarker {
  point: Position
  label: string
  ariaLabel: string
  style: string
  side?: 'left' | 'right'
  offset?: L.PointTuple
  tooltip?: string
  count?: number
  select: () => void
}

function frameMap(map: L.Map, scenario: Scenario, state: OperationState) {
  const points = [
    ...state.zones.map((zone) => zone.position),
    ...state.suppliers.map((supplier) => supplier.position),
    ...state.routes.flatMap((route) => hasValidRoutePoints(route.points) ? route.points : []),
  ]
  if (points.length < 2) {
    map.setView(scenario.center, 12)
    return
  }
  const small = map.getSize().x < 540
  map.fitBounds(L.latLngBounds(points).pad(small ? 0.09 : 0.13), {
    maxZoom: 13.5,
    paddingTopLeft: small ? [26, 34] : [24, 25],
    paddingBottomRight: small ? [42, 34] : [56, 28],
    animate: false,
  })
}

function accessibleSelect(element: Element | undefined, label: string, select: () => void) {
  if (!element) return
  element.setAttribute('role', 'button')
  element.setAttribute('tabindex', '0')
  element.setAttribute('aria-label', label)
  element.addEventListener('keydown', (event) => {
    const { key } = event as KeyboardEvent
    if (key !== ' ' && key !== 'Enter') return
    event.preventDefault()
    event.stopPropagation()
    select()
  })
}

function mapMarker(map: L.Map, group: L.LayerGroup, {
  point, label, ariaLabel, style, side = 'right', offset = [0, 0], tooltip, count, select,
}: MapMarker) {
  const markup = document.createElement('span')
  markup.className = `operations-map__marker-content operations-map__${style} operations-map__marker-content--${side}`
  const glyph = document.createElement('span')
  glyph.className = 'operations-map__marker-glyph'
  if (count) glyph.textContent = String(count)
  const text = document.createElement('span')
  text.className = 'operations-map__marker-label'
  text.textContent = label
  markup.append(glyph, text)
  if (tooltip) {
    markup.classList.add('operations-map__marker-content--tooltip')
    const detail = document.createElement('small')
    detail.textContent = tooltip
    text.append(detail)
  }
  function positionLabel() {
    const { x, y } = map.latLngToContainerPoint(point).add(L.point(offset))
    const space = side === 'left' ? x : map.getSize().x - x
    const nearControls = side === 'right' && y < 176 && space < text.offsetWidth + 53
    markup.classList.toggle('operations-map__marker-content--above', nearControls)
    markup.classList.toggle('operations-map__marker-content--below', !nearControls && space < text.offsetWidth + 16)
  }
  const marker = L.marker(point, {
    icon: L.divIcon({ className: 'operations-map__marker', html: markup, iconSize: [22, 22], iconAnchor: [11 - offset[0], 11 - offset[1]] }),
    zIndexOffset: tooltip ? 650 : 600,
    title: ariaLabel,
  }).on('click', select)
  marker.on('add', () => {
    accessibleSelect(marker.getElement(), ariaLabel, select)
    positionLabel()
    map.on('moveend resize', positionLabel)
  }).on('remove', () => map.off('moveend resize', positionLabel)).addTo(group)
}

interface RouteLayers {
  name: string
  risk: Risk
  outline: L.Polyline
  hit: L.Polyline
  stroke: L.Polyline
}

function drawRoutes(group: L.LayerGroup, state: OperationState, select: (id: string) => void) {
  const routes = new Map<string, RouteLayers>()
  const risks = new Map(state.assessments.map(({ routeId, risk }) => [routeId, risk]))
  for (const route of state.routes) {
    if (!hasValidRoutePoints(route.points)) continue
    const risk = risks.get(route.id) ?? 'unknown'
    const { color, weight, dashArray } = routeRiskDisplay[risk]
    const outline = L.polyline(route.points, {
      pane: 'operations-routes', color: '#090e19', weight: weight + 2, dashArray, opacity: 0.92, interactive: false,
    }).addTo(group)
    const hit = L.polyline(route.points, {
      pane: 'operations-routes', className: 'operations-map__route-hit', color: '#35b9f5', weight: 16, opacity: 0,
    }).on('click', () => select(route.id))
    const stroke = L.polyline(route.points, {
      color, weight, dashArray, opacity: 1, pane: 'operations-routes', className: `operations-map__route--${risk}`, interactive: false,
    })
    const layers = { name: route.name, risk, outline, hit, stroke }
    hit.on('add', () => accessibleSelect(hit.getElement(), `${layers.name}, ${routeRiskDisplay[layers.risk].description}`, () => select(route.id))).addTo(group)
    stroke.addTo(group)
    routes.set(route.id, layers)
  }
  return routes
}

function updateRouteRisks(routes: Map<string, RouteLayers>, assessments: OperationState['assessments']) {
  const risks = new Map(assessments.map(({ routeId, risk }) => [routeId, risk]))
  for (const [id, route] of routes) {
    const risk = risks.get(id) ?? 'unknown'
    if (route.risk === risk) continue
    const { description, color, weight, dashArray } = routeRiskDisplay[risk]
    const className = `operations-map__route--${risk}`
    // Updating the existing Leaflet paths preserves the current keyboard focus.
    route.outline.setStyle({ weight: weight + 2, dashArray })
    route.stroke.setStyle({ color, weight, dashArray, className })
    route.stroke.getElement()?.classList.replace(`operations-map__route--${route.risk}`, className)
    route.hit.getElement()?.setAttribute('aria-label', `${route.name}, ${description}`)
    route.risk = risk
  }
}

export function OperationalMapLegend() {
  return (
    <div className="operations-map-legend" role="group" aria-label="Map legend">
      <div className="operations-map-legend__group">
        <span className="operations-map-legend__label" aria-hidden="true">Route risk</span>
        <ul aria-label="Route risk">
          {routeRiskOrder.map((risk) => {
            const { label, description, color, weight, dashArray } = routeRiskDisplay[risk]
            return <li key={risk} data-route-risk={risk} title={description}>
              <svg aria-hidden="true" width="30" height="10" viewBox="0 0 30 10">
                <line x1="2" y1="5" x2="28" y2="5" stroke={color} strokeWidth={weight} strokeDasharray={dashArray} strokeLinecap="round" />
              </svg>
              {label}
            </li>
          })}
        </ul>
      </div>
      <div className="operations-map-legend__group">
        <span className="operations-map-legend__label" aria-hidden="true">Locations</span>
        <ul aria-label="Locations">
          {locationLegend.map(({ style, label }) => (
            <li key={style}>
              <span className={`operations-map__marker-content operations-map__${style}`} aria-hidden="true"><span className="operations-map__marker-glyph" /></span>
              {label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function routeMiddle(points: Position[]): Position {
  const lengths = points.slice(1).map((point, index) => L.latLng(points[index]).distanceTo(point))
  let remaining = lengths.reduce((total, length) => total + length, 0) / 2
  for (const [index, length] of lengths.entries()) {
    if (length > 0 && remaining <= length) {
      const [lat, lon] = points[index]
      const [nextLat, nextLon] = points[index + 1]
      return [lat + (nextLat - lat) * remaining / length, lon + (nextLon - lon) * remaining / length]
    }
    remaining -= length
  }
  return points[0]
}

function findClosureRoute(routes: OperationState['routes'], corridorId: string) {
  return routes.find((route) => route.corridors.includes(corridorId) && hasValidRoutePoints(route.points))
}

function drawClosures(map: L.Map, group: L.LayerGroup, state: OperationState, select: (id: string) => void) {
  for (const report of state.roadReports) {
    if (report.status !== 'closed') continue
    const route = findClosureRoute(state.routes, report.corridorId)
    if (!route) continue
    const tooltip = 'Report location approximated on affected route.'
    mapMarker(map, group, {
      point: routeMiddle(route.points), label: report.corridorId, style: 'closure', tooltip,
      ariaLabel: `${report.corridorId}, reported closure. ${tooltip}`, select: () => select(route.id),
    })
  }
}

function drawDestinations(map: L.Map, group: L.LayerGroup, state: OperationState, select: (zoneId: string, missionId?: string) => void) {
  for (const zone of state.zones) {
    const missions = state.missions.filter((mission) => mission.zoneId === zone.id && mission.status !== 'superseded')
    if (!missions.length) continue
    const tooltip = missions.length === 1 ? `Exercise destination · ${missions[0].id}` : `Exercise destination · ${missions.length} missions`
    mapMarker(map, group, {
      point: zone.position, label: zone.name, style: 'destination', offset: [0, 19], tooltip,
      ariaLabel: `${zone.name}, exercise delivery destination, ${missions.length} ${missions.length === 1 ? 'mission' : 'missions'}`,
      select: () => select(zone.id, missions.length === 1 ? missions[0].id : undefined),
    })
  }
}

type FleetLocation = { position: Position; label: string; members: { vehicle: Vehicle; detail: string }[] }

function showFleetLocation(map: L.Map, location: FleetLocation, select?: (id: string) => void) {
  if (location.members.length === 1 && select) {
    select(location.members[0].vehicle.id)
    return
  }
  const content = document.createElement('div')
  const heading = document.createElement('strong')
  heading.textContent = location.label
  const caption = document.createElement('p')
  caption.textContent = 'Recorded exercise locations'
  content.append(heading, caption)
  const popup = L.popup({
    className: 'operations-map__fleet-popup', offset: [0, -36], autoPanPadding: [14, 20], maxWidth: 264, maxHeight: 208,
  }).setLatLng(location.position).setContent(content)
  for (const { vehicle, detail } of location.members) {
    const item = document.createElement(select ? 'button' : 'div')
    item.className = 'operations-map__fleet-member'
    const name = document.createElement('span')
    name.textContent = `${vehicle.id} · ${vehicle.name}`
    const provenance = document.createElement('small')
    provenance.textContent = detail
    item.append(name, provenance)
    if (item instanceof HTMLButtonElement && select) {
      item.type = 'button'
      item.addEventListener('click', () => { popup.remove(); select(vehicle.id) })
    }
    content.append(item)
  }
  popup.openOn(map)
  content.querySelector('button')?.focus({ preventScroll: true })
}

function drawFleet(map: L.Map, group: L.LayerGroup, state: OperationState, select?: (id: string) => void) {
  const locations = new Map<string, FleetLocation>()
  for (const vehicle of state.vehicles) {
    const { position, label, detail } = getVehiclePlacement(state, vehicle)
    if (!position) continue
    const key = position.join('/')
    const location = locations.get(key) ?? { position, label, members: [] }
    location.members.push({ vehicle, detail })
    locations.set(key, location)
  }
  for (const location of locations.values()) {
    const count = location.members.length
    mapMarker(map, group, {
      point: location.position, label: location.label, style: 'fleet', offset: [0, -20], count,
      tooltip: count === 1 ? location.members[0].detail : `${count} vehicles · Recorded exercise locations`,
      ariaLabel: `${location.label}, ${count} ${count === 1 ? 'vehicle' : 'vehicles'}, recorded exercise fleet location`,
      select: () => showFleetLocation(map, location, select),
    })
  }
}

export function OperationsMap({ scenario, state, expanded, onZoneSelect, onRouteSelect, onSupplierSelect, onVehicleSelect, onDestinationSelect }: OperationsMapProps) {
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const overlays = useRef<MapGroups | null>(null)
  const previousOverlayState = useRef<OperationState | null>(null)
  const routeLayers = useRef<Map<string, RouteLayers> | null>(null)
  const layerButton = useRef<HTMLButtonElement>(null)
  const viewRef = useRef({ scenario, state })
  const callbacks = useRef({ onZoneSelect, onRouteSelect, onSupplierSelect, onVehicleSelect, onDestinationSelect })
  const [baseMode, setBaseMode] = useState<BaseMode>('loading')
  const [layersOpen, setLayersOpen] = useState(false)
  const [layers, setLayers] = useState<Record<LayerId, boolean>>({ zones: true, depots: true, fleet: false, destinations: false, closures: true, routes: true })
  const layersId = useId()
  const scenarioId = scenario.id
  const showsClosures = layers.closures && state.roadReports.some((report) =>
    report.status === 'closed' && findClosureRoute(state.routes, report.corridorId) !== undefined,
  )

  useEffect(() => {
    viewRef.current = { scenario, state }
    callbacks.current = { onZoneSelect, onRouteSelect, onSupplierSelect, onVehicleSelect, onDestinationSelect }
  }, [scenario, state, onZoneSelect, onRouteSelect, onSupplierSelect, onVehicleSelect, onDestinationSelect])

  useEffect(() => {
    const container = host.current
    if (!container) return
    const map = L.map(container, {
      zoomControl: false, attributionControl: false, scrollWheelZoom: false, fadeAnimation: false,
      zoomSnap: 0.25, zoomDelta: 0.75, minZoom: 9, maxZoom: 18,
    })
    mapRef.current = map
    map.createPane('operations-overview').style.zIndex = '190'
    map.createPane('operations-reference').style.zIndex = '220'
    map.createPane('operations-zones').style.zIndex = '401'
    map.createPane('operations-routes').style.zIndex = '412'

    L.geoJSON(overview as FeatureCollection<Geometry, { kind: string }>, {
      pane: 'operations-overview', interactive: false, style: (feature) => overviewStyles[feature?.properties.kind ?? 'land'],
    }).addTo(map)

    const tiles = L.tileLayer(`${darkCanvas}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
      maxNativeZoom: 16, maxZoom: 18, className: 'operations-map__basemap', noWrap: true,
    })
    let overviewTimeout: number | undefined
    function showGeography() {
      if (tiles.isLoading()) return
      window.clearTimeout(overviewTimeout)
      const levels = Array.from(tiles.getContainer()?.children ?? []) as HTMLElement[]
      const current = levels.sort((left, right) => Number(right.style.zIndex) - Number(left.style.zIndex))[0]
      const viewport = map.getContainer().getBoundingClientRect()
      const visible = Array.from(current?.querySelectorAll<HTMLImageElement>('.leaflet-tile') ?? []).filter((tile) => {
        const bounds = tile.getBoundingClientRect()
        return bounds.left < viewport.right && bounds.right > viewport.left && bounds.top < viewport.bottom && bounds.bottom > viewport.top
      })
      const complete = visible.length > 0 && visible.every((tile) => tile.classList.contains('leaflet-tile-loaded'))
      setBaseMode(complete ? 'tiles' : 'overview')
    }
    tiles.on('loading', () => {
      window.clearTimeout(overviewTimeout)
      setBaseMode('loading')
      overviewTimeout = window.setTimeout(() => setBaseMode('overview'), 4500)
    })
    tiles.on('load', showGeography)
    map.on('moveend', showGeography)
    tiles.addTo(map)
    L.tileLayer(`${darkCanvas}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
      maxNativeZoom: 16, maxZoom: 18, opacity: 0.7, noWrap: true, pane: 'operations-reference', className: 'operations-map__reference',
    }).addTo(map)

    overlays.current = {
      zones: L.layerGroup(), depots: L.layerGroup(), fleet: L.layerGroup(),
      destinations: L.layerGroup(), closures: L.layerGroup(), routes: L.layerGroup(),
    }
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false, debounceMoveend: true }))
    observer.observe(container)
    return () => {
      window.clearTimeout(overviewTimeout)
      observer.disconnect()
      tiles.off()
      map.off('moveend', showGeography)
      map.remove()
      mapRef.current = null
      overlays.current = null
      previousOverlayState.current = null
      routeLayers.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const view = viewRef.current
    map.invalidateSize({ pan: false, debounceMoveend: true })
    frameMap(map, view.scenario, view.state)
  }, [scenarioId, expanded])

  useEffect(() => {
    const map = mapRef.current
    const groups = overlays.current
    if (!map || !groups) return
    const previous = previousOverlayState.current
    if (previous?.zones !== state.zones) {
      groups.zones.clearLayers()
      for (const zone of state.zones) {
        const color = levelColors[zone.severity]
        L.circle(zone.position, {
          pane: 'operations-zones', radius: zone.radiusMeters, color, weight: 1.5, opacity: 0.76,
          fillColor: color, fillOpacity: 0.16, dashArray: '4 4', interactive: false,
        }).addTo(groups.zones)
        const west = zone.id === 'velachery' || zone.id === 'saidapet' || zone.id === 'z4'
        mapMarker(map, groups.zones, {
          point: zone.position, label: zone.name, ariaLabel: `${zone.name}, ${zone.severity} affected zone`,
          style: `zone--${zone.severity}`, side: west ? 'left' : 'right', select: () => callbacks.current.onZoneSelect(zone.id),
        })
      }
    }

    if (previous?.suppliers !== state.suppliers) {
      groups.depots.clearLayers()
      for (const supplier of state.suppliers) {
        const east = supplier.id === 'taramani' || supplier.id === 's3'
        mapMarker(map, groups.depots, {
          point: supplier.position, label: supplier.name, ariaLabel: `${supplier.name}, supply depot`, style: 'depot',
          side: east ? 'right' : 'left', select: () => callbacks.current.onSupplierSelect(supplier.id),
        })
      }
    }

    if (previous?.routes !== state.routes) {
      groups.routes.clearLayers()
      routeLayers.current = drawRoutes(groups.routes, state, (id) => callbacks.current.onRouteSelect(id))
    } else if (previous.assessments !== state.assessments && routeLayers.current) {
      updateRouteRisks(routeLayers.current, state.assessments)
    }

    if (previous?.roadReports !== state.roadReports || previous?.routes !== state.routes) {
      groups.closures.clearLayers()
      drawClosures(map, groups.closures, state, (id) => callbacks.current.onRouteSelect(id))
    }
    if (previous?.zones !== state.zones || previous?.missions !== state.missions) {
      groups.destinations.clearLayers()
      drawDestinations(map, groups.destinations, state, (zoneId, missionId) => {
        (callbacks.current.onDestinationSelect ?? callbacks.current.onZoneSelect)(zoneId, missionId)
      })
    }
    if (previous?.vehicles !== state.vehicles || previous?.zones !== state.zones || previous?.suppliers !== state.suppliers
      || previous?.missions !== state.missions || previous?.events !== state.events) {
      groups.fleet.clearLayers()
      const selectVehicle = callbacks.current.onVehicleSelect ? (id: string) => callbacks.current.onVehicleSelect?.(id) : undefined
      drawFleet(map, groups.fleet, state, selectVehicle)
    }
    previousOverlayState.current = state
  }, [state])

  useEffect(() => {
    const map = mapRef.current
    const groups = overlays.current
    if (!map || !groups) return
    for (const { id } of overlayLayers) {
      if (layers[id]) groups[id].addTo(map)
      else groups[id].removeFrom(map)
    }
    if (!layers.fleet) map.closePopup()
  }, [layers])

  return (
    <section className="operations-map" aria-label={`${scenario.mapLabel} operations map`}>
      <div className="operations-map__canvas" ref={host} data-basemap={baseMode} aria-label="Use arrow keys to pan and plus or minus to zoom" />
      <span className="operations-map__region">{scenario.mapLabel}</span>
      <div className="operations-map__controls" onKeyDown={(event) => {
        if (event.key === 'Escape' && layersOpen) {
          event.stopPropagation()
          setLayersOpen(false)
          layerButton.current?.focus()
        }
      }}>
        <button type="button" ref={layerButton} className={layersOpen ? 'is-open' : ''} aria-label="Map layers" title="Map layers" aria-controls={layersOpen ? layersId : undefined} aria-expanded={layersOpen} onClick={() => setLayersOpen((value) => !value)}><Layers3 size={16} /></button>
        <div className="operations-map__zoom" aria-label="Zoom controls">
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => mapRef.current?.zoomIn()}><Plus size={17} /></button>
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => mapRef.current?.zoomOut()}><Minus size={17} /></button>
        </div>
        <button type="button" aria-label="Reset map view" title="Reset map view" onClick={() => {
          const map = mapRef.current
          if (map) frameMap(map, scenario, state)
        }}><Crosshair size={16} /></button>
        {layersOpen && <fieldset className="operations-map__layer-menu" id={layersId}>
          <legend>Map layers</legend>
          {overlayLayers.map(({ id, label }) => <label key={id}><input type="checkbox" checked={layers[id]} onChange={(event) => setLayers({ ...layers, [id]: event.target.checked })} />{label}</label>)}
          <p>Fleet pins show assigned depots or last recorded exercise locations.</p>
        </fieldset>}
      </div>
      {showsClosures && <p className="operations-map__closure-note">Closure pins are approximate</p>}
      <p className="operations-map__attribution">
        {baseMode === 'tiles' ? <>
          <a href="https://goto.arcgisonline.com/maps/World_Dark_Gray_Base" target="_blank" rel="noreferrer">Esri, HERE, Garmin</a>{', '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>, GIS user community
        </> : <>
          <span>{baseMode === 'overview' ? 'Offline overview' : 'Geographic overview'}</span><span aria-hidden="true"> · </span>
          <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>
        </>}
      </p>
    </section>
  )
}
