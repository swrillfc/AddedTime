import { invoke } from '@tauri-apps/api/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useFilter } from '@/app/filterStore'
import { Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { type Answer, answer, askFields, INSTRUCTIONS, readQuery } from '@/domain/ask'
import { isFiltering } from '@/domain/filters'
import type { InsightCard, InsightMatch } from '@/domain/insights'
import { today } from '@/domain/registrations'
import { useTaxonomy } from '@/features/settings/useTaxonomy'

type State = 'ready' | 'off' | 'preparing' | 'old_system' | 'none'
const NOT_READY: Partial<Record<State, string>> = {
  off: 'To ask questions here, turn on Apple Intelligence in System Settings.',
  preparing: 'macOS is still getting Apple Intelligence ready. Questions will work here once it has.',
  old_system: 'Asking questions here needs macOS 26 or later.',
}
const call = <T,>(cmd: string, args?: Record<string, unknown>) =>
  invoke<T>(cmd, args).catch((e: unknown) => {
    throw new Error(String(e))
  })

/** Questions in plain words. Apple's model on this Mac reads the question; the app does the counting. */
export function Ask({ matches, cards }: { matches: InsightMatch[]; cards: InsightCard[] }) {
  const { data: state } = useQuery({
    queryKey: ['model'],
    queryFn: () => call<State>('model_state'),
    networkMode: 'always',
    refetchInterval: ({ state }) => (state.data === 'preparing' ? 60_000 : false),
  })
  const seasons = useTaxonomy('seasons').rows.data ?? []
  const filtering = useFilter((s) => isFiltering(s.filter))
  const [question, setQuestion] = useState('')
  const ask = useMutation({
    networkMode: 'always',
    mutationFn: async (question: string) => {
      const periods = seasons.map((s) => ({ name: String(s.name), from: String(s.starts_on), to: String(s.ends_on) }))
      const fields = askFields(matches, cards, periods, today())
      const raw = await call<Record<string, string>>('ask_model', { instructions: INSTRUCTIONS, question, fields })
      const query = readQuery(raw, fields)
      return query && answer(query, matches, cards)
    },
  })
  if (!state || state === 'none') return null
  if (state !== 'ready') return <p className="mb-10 max-w-prose text-muted-foreground">{NOT_READY[state]}</p>
  return (
    <section aria-label="Ask about your matches" className="mb-12">
      <form
        className="flex max-w-3xl gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (question.trim() && !ask.isPending) ask.mutate(question.trim())
        }}
      >
        <Input
          aria-label="Ask about your matches"
          placeholder="Which age group gets the most yellow cards?"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <Button type="submit" disabled={!question.trim() || ask.isPending}>
          {ask.isPending ? 'Asking' : 'Ask'}
        </Button>
      </form>
      <div role="status" className="mt-4">
        {ask.isSuccess && (ask.data ? <Result {...ask.data} filtering={filtering} /> : <CannotCount />)}
      </div>
      {ask.error && <ErrorNote what="The question could not be read." error={ask.error} />}
    </section>
  )
}

const CannotCount = () => (
  <p className="max-w-prose">
    That is not something the app can count. Ask about matches, cards, goals, pay or how long payment takes, by league,
    age group, role, assigner, venue, surface, weather, team or date.
  </p>
)

function Result({ headline, counted, rows, filtering }: Answer & { filtering: boolean }) {
  const right = ['Matches', ...(rows?.[0]?.total ? ['Total'] : []), ...(rows?.[0]?.average ? ['Average'] : [])]
  return (
    <>
      <p className="text-lg font-semibold">{headline}</p>
      <p className="text-sm text-muted-foreground">
        Counted: {counted.length ? counted.join(', ') : 'every match'}
        {filtering && ', within the filters above'}. If that is not what you meant, try other words.
      </p>
      {rows && (
        <div className="mt-3 max-w-3xl">
          <Table heads={['', ...right]} right={right} actions={false}>
            {rows.map((r) => (
              <tr key={r.name} className="border-b">
                <Cell>{r.name}</Cell>
                <Cell right>{r.matches}</Cell>
                {r.total && <Cell right>{r.total}</Cell>}
                {r.average && <Cell right>{r.average}</Cell>}
              </tr>
            ))}
          </Table>
        </div>
      )}
    </>
  )
}
