/** Says what failed, with the underlying reason. */
export function ErrorNote({ what, error }: { what: string; error: Error }) {
  return (
    <p role="alert" className="rounded-md border border-caution px-3 py-2 text-sm break-words select-text">
      {what} {error.message}
    </p>
  )
}
