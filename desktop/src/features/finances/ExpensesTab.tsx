import { useState } from 'react'
import { useDb } from '@/app/DbGate'
import { Delete } from '@/components/form/Delete'
import { Action, Actions, Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { deleteExpense, listExpenses } from '@/db/finances'
import { emptyExpense, type Expense } from '@/domain/finances'
import { formatDate } from '@/domain/time'
import { formatCents } from '@/lib/format'
import { ExpenseDialog } from './dialogs'
import { deleteFiles } from './Files'
import { Quiet, Section } from './FinancesPage'
import { useMoney, useYear } from './useFinances'

export function ExpensesTab() {
  const [year] = useYear()
  const { data, error } = useMoney(['expenses', year], (db) => listExpenses(db, year))
  const [adding, setAdding] = useState(false)
  if (error) return <ErrorNote what="Your expenses could not be read." error={error} />
  if (!data) return null
  return (
    <Section
      title={`Expenses in ${year}`}
      total={data.length > 0 && formatCents(data.reduce((sum, e) => sum + e.amount_cents, 0))}
      action={<Button onClick={() => setAdding(true)}>Add expense</Button>}
    >
      {!data.length && <Quiet>No expenses yet.</Quiet>}
      {data.length > 0 && <ExpenseTable expenses={data} />}
      {adding && <ExpenseDialog start={emptyExpense()} onClose={() => setAdding(false)} />}
    </Section>
  )
}

export function ExpenseTable({ expenses }: { expenses: Expense[] }) {
  const db = useDb()
  const [open, setOpen] = useState<{ kind: 'edit' | 'delete'; expense: Expense } | null>(null)
  const name = (e: Expense) => e.vendor ?? e.description ?? e.category
  return (
    <>
      <Table heads={['Date', 'Category', 'Paid to', 'Amount', 'Deduction']} right={['Amount', 'Deduction']}>
        {expenses.map((e) => (
          <tr key={e.id} className="border-b">
            <Cell className="tabular-nums">{formatDate(e.spent_on)}</Cell>
            <Cell>{e.category}</Cell>
            <Cell>
              {e.vendor}
              {e.description && <span className="block text-sm text-muted-foreground">{e.description}</span>}
            </Cell>
            <Cell right>{formatCents(e.amount_cents)}</Cell>
            <Cell right>{e.deduction_cents === e.amount_cents ? 'All' : formatCents(e.deduction_cents)}</Cell>
            <Actions>
              <Action name="Edit" of={name(e)} onClick={() => setOpen({ kind: 'edit', expense: e })} />
              <Action name="Delete" of={name(e)} onClick={() => setOpen({ kind: 'delete', expense: e })} />
            </Actions>
          </tr>
        ))}
      </Table>
      {open?.kind === 'edit' && <ExpenseDialog expense={open.expense} onClose={() => setOpen(null)} />}
      {open?.kind === 'delete' && (
        <Delete
          name={name(open.expense)}
          remove={async () => deleteFiles(await deleteExpense(db, open.expense.id))}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
