import { api } from '../api'

export const STATUS_META = {
  PENDING: { label: 'Pending', cls: 'pending' },
  ASSIGNED: { label: 'Assigned', cls: 'assigned' },
  ACCEPTED: { label: 'Accepted', cls: 'accepted' },
  PICKED_UP: { label: 'Picked Up', cls: 'picked-up' },
  AT_CENTRE: { label: 'At Centre', cls: 'at-centre' },
  PRICED: { label: 'Awaiting Approval', cls: 'priced' },
  SETTLED: { label: 'Settled', cls: 'settled' },
  RETURN_REQUESTED: { label: 'Return Requested', cls: 'return-requested' },
  RETURNED: { label: 'Returned', cls: 'returned' },
  CANCELLED: { label: 'Cancelled', cls: 'cancelled' },
  EXPIRED: { label: 'Expired', cls: 'expired' },
}

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || { label: status, cls: 'pending' }
  return <span className={`badge badge-${meta.cls}`}>{meta.label}</span>
}

const ROLE_LABEL = { customer: 'Customer', rider: 'Rider', centre: 'Centre Operator', admin: 'Admin' }

export function TopBar({ user, title, onLogout }) {
  return (
    <header className="topbar">
      <h1>♻️ {title}</h1>
      <div className="topbar-right">
        <span className="user">👤 {user.name || user.phone} ({ROLE_LABEL[user.role] || user.role})</span>
        <button className="btn-danger" onClick={onLogout}>Logout</button>
      </div>
    </header>
  )
}

export function Notice({ err }) {
  if (!err) return null
  return <div className="error banner">{err}</div>
}

export async function safe(action, { onOk, onErr, setBusy }) {
  setBusy && setBusy(true)
  try {
    const data = await action()
    onOk && onOk(data)
  } catch (ex) {
    onErr && onErr(ex)
  } finally {
    setBusy && setBusy(false)
  }
}