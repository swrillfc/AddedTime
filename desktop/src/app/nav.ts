import { CalendarDays, DollarSign, Gauge, IdCard, Import, Lightbulb, type LucideIcon, Map, Settings } from 'lucide-react'

export type NavItem = { path: string; label: string; icon: LucideIcon }

export const NAV: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: Gauge },
  { path: '/matches', label: 'Matches & Reports', icon: CalendarDays },
  { path: '/registrations', label: 'Registrations', icon: IdCard },
  { path: '/finances', label: 'Finances & Taxes', icon: DollarSign },
  { path: '/insights', label: 'Insights', icon: Lightbulb },
  { path: '/pitch', label: 'Pitch Analytics & Heatmaps', icon: Map },
  { path: '/integrations', label: 'Integrations / Import', icon: Import },
  { path: '/settings', label: 'Settings', icon: Settings },
]
