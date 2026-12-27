import { useDb } from '@/app/DbGate'
import { FormDialog, Pair } from '@/components/form/FormDialog'
import { options } from '@/components/form/options'
import { RefOptions } from '@/components/form/RefOptions'
import {
  markPaid,
  registrationExpenses,
  saveExpense,
  saveFee,
  saveMileageRate,
  savePayRate,
  saveTaxYear,
  saveTrip,
} from '@/db/finances'
import { checked } from '@/domain/checked'
import {
  type Expense,
  type ExpenseDraft,
  FEE_KINDS,
  FEE_STATUSES,
  type FeeDraft,
  type PayRate,
  type TaxYear,
  toExpenseDraft,
  toPayRateDraft,
  type TripDraft,
} from '@/domain/finances'
import { today } from '@/domain/registrations'
import { isRealDate } from '@/domain/taxonomies/validate'
import { formatDate } from '@/domain/time'
import { useTaxonomy } from '@/features/settings/useTaxonomy'
import { count, formatCents } from '@/lib/format'
import { Files } from './Files'
import { useMoney } from './useFinances'

type Closes = { onClose: () => void }

export function FeeDialog({
  start,
  id,
  of,
  onClose,
}: Closes & { start: FeeDraft; id?: number; /** The match. */ of?: string }) {
  const db = useDb()
  return (
    <FormDialog title={`${id ? 'Edit' : 'Add'} fee`} start={start} save={(d) => saveFee(db, d, id)} onClose={onClose}>
      {({ input, select, toggle, draft }) => (
        <>
          {of && <p className="text-muted-foreground">{of}</p>}
          <Pair>
            {input('Amount ($)', 'amount', { required: true })}
            {select('For', 'kind', options(FEE_KINDS))}
            {select('Status', 'status', options(FEE_STATUSES))}
            {input('Expected on', 'expectedOn', { type: 'date' })}
            {input('Paid on', 'paidOn', { type: 'date' })}
            {input('Received ($)', 'paid', { placeholder: draft.status === 'paid' ? 'All of it' : '' })}
            {select(
              'Assigner',
              'assignerId',
              <>
                <option value="" />
                <RefOptions to="assigners" current={draft.assignerId} />
              </>,
            )}
            {select(
              'Paid through',
              'platformId',
              <>
                <option value="" />
                <RefOptions to="payout_platforms" current={draft.platformId} />
              </>,
            )}
          </Pair>
          {input('Deposit or reference', 'payoutRef')}
          {input('Description', 'description')}
          {toggle('Counts as taxable income', 'taxable')}
          {toggle('Will be on a 1099', 'on1099')}
          {input('Notes', 'notes')}
        </>
      )}
    </FormDialog>
  )
}

export function PaidDialog({
  ids,
  total,
  onSaved,
  onClose,
}: Closes & { ids: number[]; total: number; onSaved: () => void }) {
  const db = useDb()
  const save = async (d: { paidOn: string; reference: string }) => {
    const result = checked(d, isRealDate(d.paidOn) ? {} : { paidOn: 'Enter a valid date' })
    if (result.ok) await markPaid(db, ids, d.paidOn, d.reference)
    return result
  }
  return (
    <FormDialog
      title={`${count(ids.length, 'fee')} paid`}
      start={{ paidOn: today(), reference: '' }}
      save={save}
      submit="Mark paid"
      onSaved={onSaved}
      onClose={onClose}
    >
      {({ input }) => (
        <>
          <p className="text-muted-foreground">
            {formatCents(total)} received. It counts as income in the year it was paid.
          </p>
          {input('Paid on', 'paidOn', { type: 'date', required: true })}
          {input('Deposit or reference', 'reference')}
        </>
      )}
    </FormDialog>
  )
}

export function PayRateDialog({ rate, onClose }: Closes & { rate?: PayRate }) {
  const db = useDb()
  return (
    <FormDialog
      title={`${rate ? 'Edit' : 'Add'} pay rate`}
      start={toPayRateDraft(rate)}
      save={(d) => savePayRate(db, d, rate?.id)}
      onClose={onClose}
    >
      {({ input, select, draft }) => (
        <>
          {select(
            'League',
            'leagueId',
            <>
              <option value="">Any</option>
              <RefOptions to="leagues" current={draft.leagueId} />
            </>,
          )}
          <Pair>
            {select(
              'Age group',
              'ageGroupId',
              <>
                <option value="">Any</option>
                <RefOptions to="age_groups" current={draft.ageGroupId} />
              </>,
            )}
            {select(
              'Role',
              'roleId',
              <>
                <option value="">Any</option>
                <RefOptions to="roles" current={draft.roleId} />
              </>,
            )}
            {input('From', 'from', { type: 'date' })}
            {input('Until', 'to', { type: 'date' })}
          </Pair>
          {input('Amount ($)', 'amount', { required: true })}
        </>
      )}
    </FormDialog>
  )
}

export function TripDialog({ start, id, onClose }: Closes & { start: TripDraft; id?: number }) {
  const db = useDb()
  return (
    <FormDialog
      title={`${id ? 'Edit' : 'Add'} drive`}
      start={start}
      save={(d) => saveTrip(db, d, id)}
      onClose={onClose}
    >
      {({ input, toggle, draft }) => (
        <>
          {draft.matchIds.length > 1 && (
            <p className="text-muted-foreground">This drive covers {draft.matchIds.length} matches that day.</p>
          )}
          <Pair>
            {input('Date', 'date', { type: 'date', required: true })}
            {input('Miles, return included', 'miles', { required: true })}
            {input('From', 'origin', { required: true })}
            {input('To', 'destination', { required: true })}
          </Pair>
          {input('Purpose', 'purpose', { required: true })}
          {toggle('Deduct this drive', 'deductible')}
          {input('Notes', 'notes')}
        </>
      )}
    </FormDialog>
  )
}

export function RateDialog({ from, onClose }: Closes & { from: string }) {
  const db = useDb()
  return (
    <FormDialog
      title="Mileage rate"
      start={{ from, cents: '', source: '' }}
      save={(d) => saveMileageRate(db, d)}
      onClose={onClose}
    >
      {({ input }) => (
        <>
          <p className="text-muted-foreground">
            The IRS business rate. A rate that starts on the same day as one in the list replaces it.
          </p>
          <Pair>
            {input('Starts on', 'from', { type: 'date', required: true })}
            {input('Cents per mile', 'cents', { required: true })}
          </Pair>
          {input('Where it was announced', 'source')}
        </>
      )}
    </FormDialog>
  )
}

export function ExpenseDialog({ start, expense, onClose }: Closes & { start?: ExpenseDraft; expense?: Expense }) {
  const db = useDb()
  const draft = expense ? toExpenseDraft(expense) : start!
  return (
    <FormDialog
      title={`${expense ? 'Edit' : 'Add'} expense`}
      start={draft}
      save={(d) => saveExpense(db, d, expense?.id)}
      onClose={onClose}
    >
      {({ input, select, draft }) => (
        <>
          {!expense && draft.registrationId && <AlreadyRecorded registration={draft.registrationId} />}
          <Pair>
            {input('Date', 'date', { type: 'date', required: true })}
            {input('Amount ($)', 'amount', { required: true })}
          </Pair>
          {select(
            'Category',
            'categoryId',
            <>
              <option value="" />
              <RefOptions to="expense_categories" current={draft.categoryId} />
            </>,
            true,
          )}
          <Pair>
            {input('Paid to', 'vendor')}
            {input('Used for refereeing (%)', 'businessPct')}
          </Pair>
          {input('Description', 'description')}
          {input('Notes', 'notes')}
          {expense ? (
            <Files owner={{ expense: expense.id }} title="Receipts" />
          ) : (
            <p className="text-sm text-muted-foreground">Save it first, then edit it to add the receipt.</p>
          )}
        </>
      )}
    </FormDialog>
  )
}

function AlreadyRecorded({ registration }: { registration: number }) {
  const { data: [last] = [] } = useMoney(['registration', registration], (db) => registrationExpenses(db, registration))
  if (!last) return null
  return (
    <p className="text-caution">
      Already recorded: {formatCents(last.amount_cents)} on {formatDate(last.spent_on)}.
    </p>
  )
}

/** The fee of a registration, ready to save as an expense. */
export function RegistrationFeeDialog({
  registration,
  start,
  onClose,
}: Closes & { registration: { id: number; name: string }; start: ExpenseDraft }) {
  const { data: categories } = useTaxonomy('expense_categories').rows
  if (!categories) return null
  const usual = categories.find((c) => /certification/i.test(String(c.name)))
  return (
    <ExpenseDialog
      start={{
        ...start,
        categoryId: String(usual?.id ?? ''),
        registrationId: registration.id,
        vendor: registration.name,
        description: 'Registration fee',
      }}
      onClose={onClose}
    />
  )
}

export function TaxYearDialog({ year, settings, onClose }: Closes & { year: number; settings: TaxYear | null }) {
  const db = useDb()
  const dollars = (cents?: number) => (cents ? (cents / 100).toFixed(2) : '')
  const start = {
    wageBase: dollars(settings?.ss_wage_base_cents),
    wages: dollars(settings?.w2_ss_wages_cents),
    reservePct: settings?.income_tax_reserve_bp ? String(settings.income_tax_reserve_bp / 100) : '',
  }
  return (
    <FormDialog
      title={`Tax settings for ${year}`}
      start={start}
      save={(d) => saveTaxYear(db, year, d)}
      onClose={onClose}
    >
      {({ input }) => (
        <>
          {input('Income tax to set aside (%)', 'reservePct')}
          {input('Social Security wages from your job ($)', 'wages')}
          <p className="-mt-2 text-sm text-muted-foreground">
            For the whole year, from box 3 of your W-2. They count towards the wage base first.
          </p>
          {input('Social Security wage base ($)', 'wageBase', { required: true })}
        </>
      )}
    </FormDialog>
  )
}
