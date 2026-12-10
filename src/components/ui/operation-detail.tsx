import { FlaskConical, Info, ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { resources, type Risk, type Severity, type Stock } from '../../../supabase/functions/_shared/relief/model.ts'
import { stockColors, stockIcons } from '../../lib/presentation'
import { number, resourceNames, riskNames } from '../../lib/utils'
import { DialogDescription, DialogTitle } from './dialog'

export function DetailHeader({ title, description, badge }: { title: string; description: string; badge?: ReactNode }) {
  return <header className="dialog-header">
    <div className="dialog-label"><FlaskConical size={13} />Exercise workspace</div>
    <DialogTitle>{title}</DialogTitle>
    <DialogDescription>{description}</DialogDescription>
    {badge}
  </header>
}

export function RiskBadge({ risk }: { risk: Risk }) {
  return <span className={`risk-badge risk-${risk}`}>{riskNames[risk]}</span>
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={`severity-badge severity-${severity}`}><i />{severity}</span>
}

export function Message({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return <p className={`detail-message ${alert ? 'warn-message' : ''}`}>
    {alert ? <ShieldAlert size={16} /> : <Info size={16} />}<span>{children}</span>
  </p>
}

export function StockList({ stock }: { stock: Stock }) {
  return <div className="stock-list">{resources.map((resource) => {
    const Icon = stockIcons[resource]
    return <div className={`stock-line tone-${stockColors[resource]}`} key={resource}>
      <span><Icon size={16} />{resourceNames[resource]}</span>
      <strong className="mono">{number.format(stock[resource])}</strong>
    </div>
  })}</div>
}
