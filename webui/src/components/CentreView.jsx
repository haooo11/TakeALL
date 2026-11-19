import { useEffect, useState, useCallback } from 'react'
import { api, fmtMoney } from '../api'
import { TopBar, Notice, StatusBadge, safe } from './Shell'

export default function CentreView({ user, onLogout }) {
  const [tab, setTab] = useState('incoming')
  const [incoming, setIncoming] = useState([])
  const [queue, setQueue] = useState([])
  const [returns, setReturns] = useState([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [settleId, setSettleId] = useState(null)

  const load = useCallback(async () => {
    try {
      const [inc, sq, ret] = await Promise.all([api.incoming(), api.settlementQueue(), api.centreReturns()])
      setIncoming(inc.requests || [])
      setQueue(sq.requests || [])
      setReturns(ret.requests || [])
    } catch (ex) { setErr(ex.message) }
  }, [])

  useEffect(() => { load() }, [load])

  async function receive(id) {
    if (!window.confirm('Confirm receipt? (status becomes At Centre)')) return
    await safe(() => api.receive(id), {
      setBusy, onOk: load,
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? 'This shipment has not been delivered yet.' : ex.message),
    })
  }
  async function settle(id, amountYuan) {
    await safe(() => api.settle(id, Math.round(Number(amountYuan) * 100)), {
      setBusy,
      onOk: () => { setSettleId(null); load() },
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? 'This request cannot be priced right now.' : ex.message),
    })
  }
  async function completeReturn(id) {
    if (!window.confirm('Mark this return as shipped back to the customer (free)?')) return
    await safe(() => api.centreCompleteReturn(id), {
      setBusy, onOk: load,
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? 'This return cannot be completed right now.' : ex.message),
    })
  }

  return (
    <div className="app">
      <TopBar user={user} title="Recycling Centre" onLogout={onLogout} />
      <nav className="tabs">
        <button className={tab === 'incoming' ? 'active' : ''} onClick={() => setTab('incoming')}>📦 Incoming ({incoming.length})</button>
        <button className={tab === 'settle' ? 'active' : ''} onClick={() => setTab('settle')}>💰 Settlement Queue ({queue.length})</button>
        <button className={tab === 'returns' ? 'active' : ''} onClick={() => setTab('returns')}>↩️ Returns ({returns.length})</button>
      </nav>
      <Notice err={err} />
      <main className="content">
        {tab === 'incoming' && (
          <div className="panel">
            <h2 className="panel-title">Incoming shipments</h2>
            <table>
              <thead>
                <tr><th>ID</th><th>Address</th><th>Est. Amount</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {incoming.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td className="left">{r.address}</td>
                    <td>{fmtMoney(r.estAmount)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="actions">
                      <button className="btn-primary" disabled={busy} onClick={() => receive(r.id)}>Confirm receipt</button>
                    </td>
                  </tr>
                ))}
                {incoming.length === 0 && <tr><td colSpan={5} className="empty">No incoming shipments</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'settle' && (
          <div className="panel">
            <h2 className="panel-title">Settlement queue</h2>
            <table>
              <thead>
                <tr><th>ID</th><th>Address</th><th>Est. Amount</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {queue.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td className="left">{r.address}</td>
                    <td>{fmtMoney(r.estAmount)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="actions">
                      <button className="btn-primary" disabled={busy} onClick={() => setSettleId(r.id)}>Set price</button>
                    </td>
                  </tr>
                ))}
                {queue.length === 0 && <tr><td colSpan={5} className="empty">Nothing pending settlement</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'returns' && (
          <div className="panel">
            <h2 className="panel-title">Return requests</h2>
            <table>
              <thead>
                <tr><th>ID</th><th>Address</th><th>Est. Amount</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td className="left">{r.address}</td>
                    <td>{fmtMoney(r.estAmount)}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="actions">
                      <button className="btn-primary" disabled={busy} onClick={() => completeReturn(r.id)}>Ship back (free)</button>
                    </td>
                  </tr>
                ))}
                {returns.length === 0 && <tr><td colSpan={5} className="empty">No return requests</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {settleId && <SettleForm id={settleId} onSubmit={settle} onClose={() => setSettleId(null)} busy={busy} />}
      </main>
    </div>
  )
}

function SettleForm({ id, onSubmit, onClose, busy }) {
  const [amount, setAmount] = useState('')
  const [err, setErr] = useState('')

  function submit(e) {
    e.preventDefault()
    setErr('')
    if (!amount || Number(amount) <= 0) { setErr('Please enter a valid amount (CNY).'); return }
    onSubmit(id, amount)
  }

  return (
    <div className="modal-mask">
      <div className="modal">
        <h3>Set price · Request #{id}</h3>
        <form className="form" onSubmit={submit}>
          <label>Final settlement amount (CNY)</label>
          <input type="number" step="0.01" min="0" autoFocus value={amount}
                 onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 128.00" />
          {err && <div className="error">{err}</div>}
          <div className="row">
            <button type="submit" className="btn-primary" disabled={busy}>Confirm price</button>
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}