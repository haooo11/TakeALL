import { useEffect, useState, useCallback } from 'react'
import { api, fmtMoney } from '../api'
import { TopBar, Notice, safe } from './Shell'

const ROLE_LABEL = { customer: 'Customer', rider: 'Rider', centre: 'Centre Operator', admin: 'Admin' }

export default function AdminView({ user, onLogout }) {
  const [tab, setTab] = useState('users')
  const [users, setUsers] = useState([])
  const [cats, setCats] = useState([])
  const [logs, setLogs] = useState([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const loadUsers = useCallback(async () => {
    try { setUsers((await api.adminUsers()).users || []) } catch (ex) { setErr(ex.message) }
  }, [])
  const loadCats = useCallback(async () => {
    try { setCats((await api.adminCategories()).categories || []) } catch (ex) { setErr(ex.message) }
  }, [])
  const loadLogs = useCallback(async () => {
    try { setLogs((await api.adminAudit()).logs || []) } catch (ex) { setErr(ex.message) }
  }, [])

  useEffect(() => {
    loadUsers(); loadCats(); loadLogs()
  }, [loadUsers, loadCats, loadLogs])

  async function toggleUser(u) {
    const next = u.status === 'active' ? 'disabled' : 'active'
    await safe(() => api.adminUpdateUser(u.id, next), {
      setBusy, onOk: loadUsers,
      onErr: (ex) => setErr(ex.message),
    })
  }
  async function addCategory(data) {
    await safe(() => api.adminCreateCategory(data.name, data.unit_price, data.hazardous), {
      setBusy, onOk: loadCats, onErr: (ex) => setErr(ex.code === 'duplicate' ? 'Category already exists.' : ex.message),
    })
  }
  async function updatePrice(id, unit_price) {
    await safe(() => api.adminUpdateCategory(id, unit_price), {
      setBusy, onOk: loadCats, onErr: (ex) => setErr(ex.message),
    })
  }

  return (
    <div className="app">
      <TopBar user={user} title="Admin Console" onLogout={onLogout} />
      <nav className="tabs">
        <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>👥 Users</button>
        <button className={tab === 'cats' ? 'active' : ''} onClick={() => setTab('cats')}>🏷 Categories & Pricing</button>
        <button className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>📋 Audit Logs</button>
      </nav>
      <Notice err={err} />
      <main className="content">
        {tab === 'users' && <UsersTab users={users} busy={busy} onToggle={toggleUser} />}
        {tab === 'cats' && <CatsTab cats={cats} busy={busy} onAdd={addCategory} onUpdatePrice={updatePrice} />}
        {tab === 'audit' && <AuditTab logs={logs} />}
      </main>
    </div>
  )
}

function UsersTab({ users, busy, onToggle }) {
  return (
    <div className="panel">
      <h2 className="panel-title">User list</h2>
      <table>
        <thead><tr><th>ID</th><th>Account</th><th>Name</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.id}</td>
              <td>{u.phone}</td>
              <td>{u.name || '-'}</td>
              <td>{ROLE_LABEL[u.role] || u.role}</td>
              <td><span className={`badge ${u.status === 'active' ? 'badge-settled' : 'badge-cancelled'}`}>{u.status === 'active' ? 'Active' : 'Disabled'}</span></td>
              <td className="actions">
                {u.role === 'admin' ? (
                  <span className="muted">—</span>
                ) : (
                  <button className={u.status === 'active' ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={() => onToggle(u)}>
                    {u.status === 'active' ? 'Disable' : 'Enable'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CatsTab({ cats, busy, onAdd, onUpdatePrice }) {
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [haz, setHaz] = useState(false)

  function submit(e) {
    e.preventDefault()
    if (!name.trim() || !price || Number(price) <= 0) return
    onAdd({ name: name.trim(), unit_price: Math.round(Number(price) * 100), hazardous: haz })
    setName(''); setPrice(''); setHaz(false)
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Categories & pricing</h2>
      <form className="form row-inline" onSubmit={submit}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category name" />
        <input type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Unit price (CNY)" />
        <label className="chk"><input type="checkbox" checked={haz} onChange={(e) => setHaz(e.target.checked)} />Hazardous</label>
        <button type="submit" className="btn-primary" disabled={busy}>Add category</button>
      </form>

      <table>
        <thead><tr><th>ID</th><th>Name</th><th>Unit price (cents)</th><th>Hazardous</th><th>Actions</th></tr></thead>
        <tbody>
          {cats.map((c) => (
            <tr key={c.id}>
              <td>{c.id}</td>
              <td>{c.name}</td>
              <td>{c.unit_price} ({fmtMoney(c.unit_price)})</td>
              <td>{c.hazardous ? 'Yes' : 'No'}</td>
              <td className="actions">
                <PriceEditor id={c.id} current={c.unit_price} busy={busy} onSave={onUpdatePrice} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PriceEditor({ id, current, busy, onSave }) {
  const [v, setV] = useState('')
  function save() {
    if (!v || Number(v) <= 0) return
    onSave(id, Math.round(Number(v) * 100))
    setV('')
  }
  return (
    <span className="price-editor">
      <input type="number" step="0.01" min="0" value={v} onChange={(e) => setV(e.target.value)} placeholder="New price (CNY)" />
      <button className="btn-ghost" disabled={busy} onClick={save}>Update price</button>
    </span>
  )
}

function AuditTab({ logs }) {
  return (
    <div className="panel">
      <h2 className="panel-title">Audit log (read-only)</h2>
      <table>
        <thead><tr><th>ID</th><th>Actor</th><th>Action</th><th>Entity</th><th>Entity ID</th><th>Change</th><th>Time</th></tr></thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td>{l.id}</td>
              <td>{l.actor_name || l.actor_id || '-'}</td>
              <td>{l.action}</td>
              <td>{l.entity}</td>
              <td>{l.entity_id}</td>
              <td className="left small">{l.before} → {l.after}</td>
              <td>{l.at}</td>
            </tr>
          ))}
          {logs.length === 0 && <tr><td colSpan={7} className="empty">No logs yet</td></tr>}
        </tbody>
      </table>
    </div>
  )
}