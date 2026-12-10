import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { resources, type MissionStatus, type Resource, type Risk, type Stock } from '../../supabase/functions/_shared/relief/model.ts'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export const resourceNames: Record<Resource, string> = { water: 'Water', meals: 'Meal packs', medical: 'Medical kits' }
export const missionStatuses: Record<MissionStatus, string> = {
  planned: 'Planned', pending_approval: 'Awaiting approval', approved: 'Approved', dispatched: 'Dispatched',
  en_route: 'In transit', delivered: 'Delivered', failed: 'Failed', cancelled: 'Cancelled',
  replan_required: 'Needs review', superseded: 'Superseded',
}
export const riskNames: Record<Risk, string> = { low: 'Low risk', elevated: 'Elevated risk', high: 'High risk', unknown: 'Unverified', blocked: 'Blocked' }
export const riskScores: Record<Risk, number | null> = { low: 1, elevated: 2, high: 3, unknown: null, blocked: 4 }
export const number = new Intl.NumberFormat('en-IN')
export const clockTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
export const shortDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

export function since(date: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60_000))
  return minutes < 1 ? 'Just now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} hr ago` : `${Math.floor(minutes / 1440)} d ago`
}

export function total(stock: Stock): number {
  return resources.reduce((sum, key) => sum + stock[key], 0)
}

export function cargoLabel(stock: Stock): string {
  return resources.filter((item) => stock[item] > 0).map((item) => resourceNames[item]).join(' + ')
}
