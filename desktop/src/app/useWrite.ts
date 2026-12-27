import { useMutation, useQueryClient } from '@tanstack/react-query'

/** A change to the database. Everything read from it is read again afterwards, but not what came from the internet. */
export function useWrite<Input, Result>(write: (input: Input) => Promise<Result>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: () => client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'backup' && queryKey[0] !== 'forecast' }),
  })
}
