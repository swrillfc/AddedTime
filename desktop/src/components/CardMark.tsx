import { CARDS, type Card } from '@/domain/matches/events'

export function CardMark({ card }: { card: Card }) {
  return (
    <span
      role="img"
      aria-label={CARDS[card]}
      className={`inline-block h-3.5 w-2.5 rounded-[2px] ${card === 'red' ? 'bg-brand' : 'bg-yellow-card'}`}
    />
  )
}
