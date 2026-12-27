// Lists the database does not check (see migration 0001), so these are the authority.

export const STATUSES = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
  postponed: 'Postponed',
  abandoned: 'Abandoned',
  suspended: 'Suspended',
  forfeit: 'Forfeit',
} as const
export type MatchStatus = keyof typeof STATUSES

export const SURFACES = { grass: 'Grass', turf: 'Turf', indoor: 'Indoor', other: 'Other' } as const
export type Surface = keyof typeof SURFACES
