import { NavLink } from 'react-router'

const NAV_ITEMS = [
  { to: '/batches', label: 'Batches' },
  { to: '/ledger', label: 'Ledger' },
  { to: '/power', label: 'Power' },
  { to: '/reports', label: 'Reports' },
  { to: '/settings', label: 'Settings' },
]

export function Nav() {
  return (
    <nav className="app-nav" aria-label="Main navigation">
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            isActive ? 'app-nav-item active' : 'app-nav-item'
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}
