import { Boxes, Droplet, HeartPulse, PackageSearch, Radar, Route, Truck, type LucideIcon } from 'lucide-react'
import type { AgentId } from '../../supabase/functions/_shared/relief/model.ts'

export type View = 'overview' | 'supply' | 'fleet' | 'missions' | 'zones' | 'agents'

export const viewNames: Record<View, string> = {
  overview: 'Emergency Command Center', supply: 'Supply Network', fleet: 'Fleet', missions: 'Delivery Missions', zones: 'Affected zones', agents: 'Agent Intelligence',
}

export const viewDescriptions: Record<Exclude<View, 'overview'>, string> = {
  supply: 'Monitor depot stock and update inventory as reports arrive.',
  fleet: 'Review vehicle assignments, capacity and readiness.',
  missions: 'Review relief orders and record approved dispatches and deliveries.',
  zones: 'Review incident impact, severity and supply demand by location.',
  agents: 'Review the inputs, decisions and recorded outcomes of each planning run.',
}

export const agentDisplay: Record<AgentId, { name: string; icon: LucideIcon; color: string; purpose: string }> = {
  situation: { name: 'Situation Intelligence', icon: Radar, color: 'cyan', purpose: 'Disaster impact and demand' },
  supply: { name: 'Supply Intelligence', icon: PackageSearch, color: 'violet', purpose: 'Inventory and allocations' },
  route: { name: 'Route Intelligence', icon: Route, color: 'amber', purpose: 'Access and route risk' },
  mission: { name: 'Mission Coordinator', icon: Truck, color: 'green', purpose: 'Orders and vehicle assignments' },
}

export const stockIcons = { water: Droplet, meals: Boxes, medical: HeartPulse } as const
export const stockColors = { water: 'cyan', meals: 'violet', medical: 'rose' } as const
