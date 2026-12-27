/** A short list to tick, such as the leagues a registration is needed for. */
export function Checks({
  legend,
  choices,
  chosen,
  empty,
  onChange,
}: {
  legend: string
  choices: { id: number; name: string }[]
  chosen: number[]
  /** What to say when there is nothing to tick. */
  empty: string
  onChange: (chosen: number[]) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1.5">{legend}</legend>
      {!choices.length && <p className="text-sm text-muted-foreground">{empty}</p>}
      <div className="flex max-h-40 flex-col overflow-y-auto">
        {choices.map(({ id, name }) => (
          <label key={id} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-muted">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary"
              checked={chosen.includes(id)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, id] : chosen.filter((c) => c !== id))}
            />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
