export type SummaryTone = 'income' | 'expense' | 'muted'

export interface SummaryItem {
  label: string
  value: string
  tone?: SummaryTone
}

interface SummaryBoxProps {
  items: SummaryItem[]
}

export function SummaryBox({ items }: SummaryBoxProps) {
  return (
    <section className="summary-grid" aria-label="Summary">
      {items.map((item) => (
        <div key={item.label} className="summary-item">
          <span className="summary-label">{item.label}</span>
          <span
            className={
              item.tone ? `summary-value tone-${item.tone}` : 'summary-value'
            }
          >
            {item.value}
          </span>
        </div>
      ))}
    </section>
  )
}
