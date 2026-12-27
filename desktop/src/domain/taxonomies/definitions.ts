/** Each key is also the table name. */
export type TaxonomyKey =
  | 'leagues'
  | 'assigners'
  | 'age_groups'
  | 'roles'
  | 'tags'
  | 'misconduct_codes'
  | 'payout_platforms'
  | 'expense_categories'
  | 'seasons'

export type Field = {
  name: string
  label: string
  required?: boolean
  /** No two rows may share this value, ignoring case and outer spaces. */
  unique?: boolean
  /** With `unique`: only a clash when these fields match too. */
  uniqueWith?: string[]
  /** What a new row starts with. */
  initial?: string
  /** What a blank is stored as, when the column cannot be null. */
  emptyAs?: ''
} & (
  | { type: 'text' | 'emails' | 'date' | 'flag' }
  | { type: 'integer'; min: number; max: number }
  | { type: 'choice'; options: { value: string; label: string }[] }
  | { type: 'ref'; to: TaxonomyKey }
)

export type TaxonomyDef = {
  key: TaxonomyKey
  label: string
  singular: string
  /** The field that names a row in buttons and messages. */
  titleField: string
  fields: Field[]
  orderBy: string
  canArchive: boolean
  /** Every foreign key to this table, cascading ones included, so nothing is lost silently. */
  usedBy: { table: string; column: string }[]
}

const name: Field = { name: 'name', label: 'Name', type: 'text', required: true, unique: true }
const position: Field = { name: 'sort_order', label: 'List position', type: 'integer', min: 0, max: 999 }
const byName = 'name COLLATE NOCASE'

export const TAXONOMIES: Record<TaxonomyKey, TaxonomyDef> = {
  leagues: {
    key: 'leagues',
    label: 'Leagues',
    singular: 'league',
    titleField: 'name',
    fields: [
      name,
      {
        name: 'kind',
        label: 'Type',
        type: 'choice',
        required: true,
        initial: 'league',
        options: [
          { value: 'league', label: 'League' },
          { value: 'tournament', label: 'Tournament' },
          { value: 'cup', label: 'Cup' },
          { value: 'friendly', label: 'Friendly' },
          { value: 'school', label: 'School' },
        ],
      },
      { name: 'report_email', label: 'Send reports to (email)', type: 'emails' },
      { name: 'default_assigner_id', label: 'Usual assigner', type: 'ref', to: 'assigners' },
      { name: 'default_platform_id', label: 'Usual payout platform', type: 'ref', to: 'payout_platforms' },
      { name: 'pay_lag_days', label: 'Days until paid', type: 'integer', min: 0, max: 365 },
    ],
    orderBy: byName,
    canArchive: true,
    usedBy: [
      { table: 'matches', column: 'league_id' },
      { table: 'fee_schedules', column: 'league_id' },
      { table: 'league_registrations', column: 'league_id' },
      { table: 'report_templates', column: 'league_id' },
    ],
  },
  assigners: {
    key: 'assigners',
    label: 'Assigners',
    singular: 'assigner',
    titleField: 'name',
    fields: [
      name,
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'issues_1099', label: 'Sends a 1099', type: 'flag' },
      { name: 'notes', label: 'Notes', type: 'text' },
    ],
    orderBy: byName,
    canArchive: true,
    usedBy: [
      { table: 'leagues', column: 'default_assigner_id' },
      { table: 'matches', column: 'assigner_id' },
      { table: 'fees', column: 'assigner_id' },
    ],
  },
  age_groups: {
    key: 'age_groups',
    label: 'Age Groups',
    singular: 'age group',
    titleField: 'name',
    fields: [
      name,
      {
        name: 'half_minutes',
        label: 'Half length (minutes)',
        type: 'integer',
        required: true,
        min: 5,
        max: 60,
        initial: '45',
      },
      position,
    ],
    orderBy: 'sort_order, id',
    canArchive: true,
    usedBy: [
      { table: 'matches', column: 'age_group_id' },
      { table: 'fee_schedules', column: 'age_group_id' },
      { table: 'report_templates', column: 'age_group_id' },
    ],
  },
  roles: {
    key: 'roles',
    label: 'Roles',
    singular: 'role',
    titleField: 'name',
    fields: [
      { name: 'code', label: 'Code', type: 'text', required: true, unique: true },
      { name: 'name', label: 'Name', type: 'text', required: true },
      {
        name: 'family',
        label: 'Compare with',
        type: 'choice',
        required: true,
        initial: 'other',
        options: [
          { value: 'center', label: 'Centre referees' },
          { value: 'assistant', label: 'Assistant referees' },
          { value: 'fourth', label: '4th officials' },
          { value: 'other', label: 'Other' },
        ],
      },
      position,
    ],
    orderBy: 'sort_order, id',
    canArchive: true,
    usedBy: [
      { table: 'matches', column: 'my_role_id' },
      { table: 'match_crew', column: 'role_id' },
      { table: 'fee_schedules', column: 'role_id' },
    ],
  },
  tags: {
    key: 'tags',
    label: 'Match Tags',
    singular: 'tag',
    titleField: 'name',
    fields: [
      name,
      {
        name: 'color',
        label: 'Colour',
        type: 'choice',
        options: [
          { value: 'gray', label: 'Grey' },
          { value: 'green', label: 'Green' },
          { value: 'blue', label: 'Blue' },
          { value: 'purple', label: 'Purple' },
          { value: 'orange', label: 'Orange' },
        ],
      },
    ],
    orderBy: byName,
    canArchive: true,
    usedBy: [{ table: 'match_tags', column: 'tag_id' }],
  },
  misconduct_codes: {
    key: 'misconduct_codes',
    label: 'Card Codes',
    singular: 'card code',
    titleField: 'code',
    fields: [
      { name: 'code', label: 'Code', type: 'text', required: true, unique: true, uniqueWith: ['card', 'edition'] },
      {
        name: 'card',
        label: 'Card',
        type: 'choice',
        required: true,
        initial: 'yellow',
        options: [
          { value: 'yellow', label: 'Yellow' },
          { value: 'red', label: 'Red' },
        ],
      },
      { name: 'label', label: 'Meaning', type: 'text', required: true },
      { name: 'edition', label: 'Code sheet edition', type: 'text', emptyAs: '' },
      { name: 'is_second_caution', label: 'Second caution', type: 'flag' },
    ],
    orderBy: "card = 'red', code COLLATE NOCASE, edition",
    canArchive: true,
    usedBy: [{ table: 'match_events', column: 'misconduct_code_id' }],
  },
  payout_platforms: {
    key: 'payout_platforms',
    label: 'Payout Platforms',
    singular: 'payout platform',
    titleField: 'name',
    fields: [name, { name: 'issues_1099', label: 'Sends a 1099', type: 'flag' }],
    orderBy: byName,
    canArchive: true,
    usedBy: [
      { table: 'leagues', column: 'default_platform_id' },
      { table: 'fees', column: 'platform_id' },
    ],
  },
  expense_categories: {
    key: 'expense_categories',
    label: 'Expense Categories',
    singular: 'expense category',
    titleField: 'name',
    fields: [
      name,
      { name: 'schedule_c_line', label: 'Schedule C line', type: 'text' },
      {
        name: 'deductible_pct',
        label: 'Deductible (%)',
        type: 'integer',
        required: true,
        min: 0,
        max: 100,
        initial: '100',
      },
    ],
    orderBy: byName,
    canArchive: true,
    usedBy: [{ table: 'expenses', column: 'category_id' }],
  },
  seasons: {
    key: 'seasons',
    label: 'Seasons',
    singular: 'season',
    titleField: 'name',
    fields: [
      name,
      { name: 'starts_on', label: 'Starts', type: 'date', required: true },
      { name: 'ends_on', label: 'Ends', type: 'date', required: true },
    ],
    orderBy: 'starts_on DESC, id',
    canArchive: false,
    usedBy: [],
  },
}
