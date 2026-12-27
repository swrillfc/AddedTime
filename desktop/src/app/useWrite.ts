import { useMutation, useQueryClient } from '@tanstack/react-query'

const ELSEWHERE: unknown[] = ['backup', 'forecast', 'satellite']

/** A change to the database. Everything read from it is read again afterwards, but not what came from the internet. */
export function useWrite<Input, Result>(write: (input: Input) => Promise<Result>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: () => client.invalidateQueries({ predicate: ({ queryKey }) => !ELSEWHERE.includes(queryKey[0]) }),
  })
}
