import { resources } from '../../supabase/functions/_shared/relief/model.ts'
import type { Mission, OperationState, Position, Stock, Supplier, Vehicle } from '../../supabase/functions/_shared/relief/model.ts'
import { availableStock, subtractStock, unmetStock } from '../../supabase/functions/_shared/relief/planning.ts'

function nonnegative(stock: Stock): Stock {
  return { water: Math.max(0, stock.water), meals: Math.max(0, stock.meals), medical: Math.max(0, stock.medical) }
}

export function getDepotInventory(state: OperationState, depot: Supplier) {
  const available = availableStock(state, depot)
  return { onHand: depot.inventory, reserved: subtractStock(depot.inventory, available), available: nonnegative(available) }
}

export function getNetworkInventory(state: OperationState) {
  const totals = {
    onHand: { water: 0, meals: 0, medical: 0 }, reserved: { water: 0, meals: 0, medical: 0 },
    available: { water: 0, meals: 0, medical: 0 }, unmet: { water: 0, meals: 0, medical: 0 },
  }
  for (const depot of state.suppliers) {
    const inventory = getDepotInventory(state, depot)
    for (const resource of resources) {
      totals.onHand[resource] += inventory.onHand[resource]
      totals.reserved[resource] += inventory.reserved[resource]
      totals.available[resource] += inventory.available[resource]
    }
  }
  for (const zone of state.zones) {
    const unmet = unmetStock(state, zone)
    for (const resource of resources) totals.unmet[resource] += unmet[resource]
  }
  return { ...totals, shortage: nonnegative(subtractStock(totals.unmet, totals.available)) }
}

const assignmentPriority: Record<string, number> = { dispatched: 3, en_route: 3, approved: 2, pending_approval: 1, planned: 1 }

export type VehicleReadiness = 'Available' | 'Proposed' | 'Reserved' | 'In use' | 'Maintenance'

export function getVehicleAssignment(state: OperationState, vehicleId: string): Mission | undefined {
  return state.missions
    .filter((mission) => mission.vehicleId === vehicleId && assignmentPriority[mission.status] > 0)
    .sort((a, b) => assignmentPriority[b.status] - assignmentPriority[a.status] || Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0]
}

export function getVehicleReadiness(vehicle: Vehicle, assignment?: Mission): VehicleReadiness {
  if (vehicle.availability === 'maintenance') return 'Maintenance'
  const priority = assignment && assignmentPriority[assignment.status]
  if (priority === 3) return 'In use'
  if (priority === 2) return 'Reserved'
  return priority === 1 ? 'Proposed' : 'Available'
}

export function getVehiclePlacement(state: OperationState, vehicle: Vehicle): { position?: Position; label: string; detail: string } {
  const movements = state.missions.filter((mission) => mission.vehicleId === vehicle.id).flatMap((mission) => {
    const event = state.events.find((item) => item.entityId === mission.id && (item.kind === 'dispatch' || item.kind === 'delivery'))
    const delivered = event?.kind === 'delivery' || mission.status === 'delivered'
    const dispatched = event?.kind === 'dispatch' || assignmentPriority[mission.status] === 3
    if (!delivered && !dispatched) return []
    const place = delivered ? state.zones.find((zone) => zone.id === mission.zoneId) : state.suppliers.find((depot) => depot.id === mission.supplierId)
    if (!place) return []
    const at = event && (!delivered || event.kind === 'delivery') ? event.at : mission.updatedAt
    return [{ at, position: place.position, label: place.name, detail: `${delivered ? 'Last recorded exercise delivery' : 'Exercise dispatch origin'} · ${mission.id}` }]
  }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  if (movements.length) {
    const { position, label, detail } = movements[0]
    return { position, label, detail }
  }

  const depot = state.suppliers.find((item) => item.id === vehicle.depotId)
  return depot ? { position: depot.position, label: depot.name, detail: 'Assigned exercise depot' }
    : { label: 'Location unrecorded', detail: 'No exercise depot or movement is recorded.' }
}
