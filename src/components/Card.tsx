import type { KeyboardEvent, ReactNode } from 'react'

interface CardProps {
  title: string
  children: ReactNode
  onClick?: () => void
}

export function Card({ title, children, onClick }: CardProps) {
  function handleKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (!onClick) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onClick()
    }
  }

  return (
    <article
      className={onClick ? 'card card-clickable' : 'card'}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? handleKeyDown : undefined}
    >
      <h3 className="card-title">{title}</h3>
      {children}
    </article>
  )
}
