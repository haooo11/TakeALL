import { useEffect, useState, useCallback } from 'react'
import { api, fmtMoney } from '../api'
import { TopBar, Notice, StatusBadge, safe } from './Shell'

export default function CustomerView({ user, onLogout }) {
  const [tab, setTab] = useState('list')
  const [cats, setCats] = useState([])
  const [requests, setRequests] = useState([])
  const [detail, setDetail] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api.myRequests()
      setRequests(r.requests || [])
    } catch (ex) { setErr(ex.message) }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    api.categories().then((d) => setCats(d.categories || [])).catch(() => {})
  }, [])

  const viewDetail = async (id) => {
    try { setDetail(await api.getRequest(id)); setTab('detail') }
    catch (ex) { setErr(ex.message) }
  }

  const cancel = async (id) => {
    if (!window.confirm('Cancel this recycling request?')) return
    await safe(() => api.cancelRequest(id), {
      setBusy,
      onOk: () => { load(); if (detail) viewDetail(id) },
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? 'This request can no longer be cancelled.' : ex.message),
    })
  }

  const approvePrice = async (id) => {
    if (!window.confirm('Agree to this price and settle the order now?')) return
    await safe(() => api.approve(id), {
      setBusy,
      onOk: () => { load(); if (detail) viewDetail(id) },
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? 'This order cannot be approved right now.' : ex.message),
    })
  }

  const requestReturn = async (id) => {
    if (!window.confirm('Disagree with this price? We will ship your items back to you for free.')) return
    await safe(() => api.requestReturn(id), {
      setBusy,
      onOk: () => { load(); if (detail) viewDetail(id) },
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? 'This order cannot request a return right now.' : ex.message),
    })
  }

  return (
    <div className="app">
      <TopBar user={user} title="Customer Center" onLogout={onLogout} />
      <nav className="tabs">
        <button className={tab === 'list' ? 'active' : ''} onClick={() => { setTab('list'); setDetail(null) }}>🗂 My Requests</button>
        <button className={tab === 'new' ? 'active' : ''} onClick={() => { setTab('new'); setDetail(null) }}>➕ New Request</button>
        {detail && <button className="active" onClick={() => setTab('detail')}>📄 Details</button>}
      </nav>
      <Notice err={err} />
      <main className="content">
        {tab === 'list' && <RequestList requests={requests} onView={viewDetail} onCancel={cancel} busy={busy} />}
        {tab === 'new' && <NewRequestForm cats={cats} onDone={(id) => { load(); viewDetail(id) }} />}
        {tab === 'detail' && detail && <RequestDetail detail={detail} busy={busy} onCancel={() => cancel(detail.id)} onApprove={() => approvePrice(detail.id)} onRequestReturn={() => requestReturn(detail.id)} onBack={() => { setDetail(null); setTab('list') }} />}
      </main>
    </div>
  )
}

function RequestList({ requests, onView, onCancel, busy }) {
  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', padding: '20px', overflow: 'hidden' }}>
      <h2 className="panel-title">My Recycling Requests</h2>
      <div className="table-wrap" style={{ flex: 1, border: 'none', boxShadow: 'none' }}>
        <table>
          <thead>
            <tr><th>ID</th><th>Address</th><th>Est. Amount</th><th>Status</th><th>Created</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td className="left">{r.address}</td>
                <td>{fmtMoney(r.estAmount)}</td>
                <td><StatusBadge status={r.status} /></td>
                <td>{r.createdAt}</td>
                <td className="actions">
                  <button className="btn-ghost" onClick={() => onView(r.id)}>View</button>
                  {['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(r.status) && (
                    <button className="btn-danger" disabled={busy} onClick={() => onCancel(r.id)}>Cancel</button>
                  )}
                </td>
              </tr>
            ))}
            {requests.length === 0 && <tr><td colSpan={6} className="empty">No requests yet</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function NewRequestForm({ cats, onDone }) {
  const [items, setItems] = useState([])
  const [estWeight, setEstWeight] = useState('')
  const [address, setAddress] = useState('')
  const [slotStart, setSlotStart] = useState('')
  const [slotEnd, setSlotEnd] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const [showMap, setShowMap] = useState(false)

  const timeOptions = []
  for (let i = 9; i <= 16; i++) {
    timeOptions.push(`${String(i).padStart(2, '0')}:00`)
  }

  function toggleCat(cat) {
    setItems((prev) => {
      const exists = prev.find((i) => i.categoryId === cat.id)
      if (exists) return prev.filter((i) => i.categoryId !== cat.id)
      return [...prev, { categoryId: cat.id, quantity: 1 }]
    })
  }
  function setQty(catId, qty) {
    setItems((prev) => prev.map((i) => i.categoryId === catId ? { ...i, quantity: Number(qty) || 1 } : i))
  }

  async function submit(e) {
    e.preventDefault()
    setErr('')
    if (items.length === 0) { setErr('Please select at least one category.'); return }
    if (!address.trim()) { setErr('Please fill in or pick a pickup address.'); return }
    await safe(
      () => api.createRequest({
        items, address: address.trim(), estWeight: Number(estWeight) || undefined,
        slotStart: slotStart || undefined, slotEnd: slotEnd || undefined,
      }),
      {
        setBusy,
        onOk: (d) => onDone(d.requestId),
        onErr: (ex) => setErr(ex.fields ? 'Please check the fields you entered.' : ex.message),
      })
  }

  const handleMapSelect = () => {
    setAddress('78 Nathan Road, Mong Kok, Kowloon (mock map selection)')
    setShowMap(false)
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', width: '100%', height: '100%', overflowY: 'auto', padding: '24px', boxSizing: 'border-box' }}>
      <div className="panel" style={{ padding: '0', maxWidth: '800px', width: '100%', margin: '0 auto', flex: 'none' }}>

        <div className="form-header">
          <h2>New Recycling Request</h2>
          <p>Select the categories you want to recycle and fill in the details</p>
        </div>

        <form className="form" onSubmit={submit} style={{ padding: '20px 24px' }}>

          <div className="form-section-title">Categories (multi-select)</div>
          <div className="cat-grid">
            {cats.map((c) => {
              const sel = items.find((i) => i.categoryId === c.id)
              const getEmoji = (name) => {
                const n = (name || '').toLowerCase()
                if (n.includes('phone') || n.includes('digital')) return '📱'
                if (n.includes('major')) return '📺'
                if (n.includes('small')) return '🔌'
                if (n.includes('metal')) return '🔩'
                if (n.includes('paper')) return '📄'
                if (n.includes('vehicle')) return '🛵'
                return '📦'
              }
              return (
                <div key={c.id} className={`cat-card ${sel ? 'selected' : ''}`} onClick={() => toggleCat(c)}>
                  <div className="cat-icon">{getEmoji(c.name)}</div>
                  <div className="cat-info">
                    <div className="cat-name">{c.name}</div>
                    <div className="cat-price">{fmtMoney(c.unit_price)}/item</div>
                  </div>
                  {sel && (
                    <div className="cat-qty-wrap" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="qty-btn" onClick={() => setQty(c.id, sel.quantity - 1)} disabled={sel.quantity <= 1}>-</button>
                      <input type="number" min="1" value={sel.quantity} onChange={(e) => setQty(c.id, e.target.value)} />
                      <button type="button" className="qty-btn" onClick={() => setQty(c.id, sel.quantity + 1)}>+</button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="form-section-title" style={{ marginTop: '32px' }}>Details</div>
          <div className="form-list">

            <div className="form-list-item">
              <label>Est. weight</label>
              <div className="input-wrap">
                <input type="number" step="0.1" min="0" value={estWeight} onChange={(e) => setEstWeight(e.target.value)} placeholder="Enter" />
                <span className="unit">kg</span>
              </div>
            </div>

            <div className="form-list-item" style={{ cursor: 'pointer' }} onClick={() => setShowMap(true)}>
              <label>Pickup address</label>
              <div className="input-wrap" style={{ justifyContent: 'space-between' }}>
                <span style={{ color: address ? 'var(--text-main)' : '#cbd5e1', fontSize: '15px' }}>
                  {address || '📍 Tap to pick an address on the map'}
                </span>
                <span style={{ color: 'var(--primary)', fontWeight: '600', fontSize: '14px' }}>Select</span>
              </div>
            </div>

            <div className="form-list-item">
              <label>Time slot</label>
              <div className="input-wrap" style={{ gap: '8px' }}>
                <select className="time-select" value={slotStart} onChange={(e) => setSlotStart(e.target.value)}>
                  <option value="" disabled>Start time</option>
                  {timeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <span style={{ color: '#ccc' }}>-</span>
                <select className="time-select" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)}>
                  <option value="" disabled>End time</option>
                  {timeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>

          </div>

          {err && <div className="error" style={{ marginTop: '16px' }}>{err}</div>}

          <div className="form-actions">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Submitting…' : 'Submit'}
            </button>
          </div>
        </form>
      </div>

      {showMap && (
        <div className="modal-mask">
          <div className="modal" style={{ width: '600px', padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: '1px solid #eee', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Select pickup address</h3>
              <button onClick={() => setShowMap(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer' }}>×</button>
            </div>
            <div className="map-mock" onClick={handleMapSelect}>
              <div className="map-pin">📍</div>
              <p>Tap here to simulate picking a location on the map</p>
            </div>
            <div style={{ padding: '16px', textAlign: 'right', background: '#f8fafc' }}>
              <button className="btn-ghost" onClick={() => setShowMap(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function RequestDetail({ detail, busy, onCancel, onApprove, onRequestReturn, onBack }) {
  const [showCert, setShowCert] = useState(false)
  return (
    <div className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Request #{detail.id}</h2>
        <StatusBadge status={detail.status} />
      </div>

      <div className="kv">
        <div><span>Pickup address</span><b>{detail.address}</b></div>
        <div><span>Est. weight</span><b>{detail.estWeightKg ?? '—'} kg</b></div>
        <div><span>Est. amount</span><b>{fmtMoney(detail.estAmount)}</b></div>
        <div><span>Time slot</span><b>{[detail.slotStart, detail.slotEnd].filter(Boolean).join(' ~ ') || '—'}</b></div>
      </div>

      {(detail.items || []).length > 0 && (
        <div className="kv">
          <div><span>Items</span><b>
            {detail.items.map((i) => `${i.category_name || '#' + i.category_id} ×${i.quantity}`).join(', ')}
          </b></div>
        </div>
      )}

      {detail.status === 'PRICED' && detail.settlement && (
        <div className="settle-card">
          <div className="settle-amount">{fmtMoney(detail.settlement.final_amount)}</div>
          <div className="muted">Price offered by the centre — please confirm</div>
          <div className="row" style={{ marginTop: '16px' }}>
            <button className="btn-primary" disabled={busy} onClick={onApprove}>Agree to this price</button>
            <button className="btn-danger" disabled={busy} onClick={onRequestReturn}>Disagree · free return</button>
          </div>
        </div>
      )}

      {detail.status === 'RETURN_REQUESTED' && (
        <div className="settle-card">
          <div className="muted" style={{ fontSize: '16px' }}>📦 Free return requested</div>
          <div className="muted">The centre has been notified and will ship your items back at no cost.</div>
        </div>
      )}

      {detail.status === 'RETURNED' && (
        <div className="settle-card">
          <div className="muted" style={{ fontSize: '16px' }}>✅ Your items have been shipped back to you (free).</div>
        </div>
      )}

      {detail.status === 'SETTLED' && detail.settlement && (
        <div className="settle-card">
          <div className="settle-amount">{fmtMoney(detail.settlement.final_amount)}</div>
          <div className="muted">Final settlement amount</div>
          {detail.certificate && (
            <button className="btn-primary" onClick={() => setShowCert(!showCert)}>
              {showCert ? 'Hide certificate' : 'View certificate'}
            </button>
          )}
          {showCert && detail.certificate && (
            <div className="cert-box">
              <div className="cert-badge">♻️ Eco Recycling Certificate</div>
              <div className="cert-no">{detail.certificate.cert_no}</div>
              <div className="muted">Issued at: {detail.certificate.issued_at}</div>
            </div>
          )}
        </div>
      )}

      <h3 className="section-title">Timeline</h3>
      <Timeline steps={detail.timeline || []} />

      <div className="footer">
        {['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(detail.status) && (
          <button className="btn-danger" onClick={onCancel}>Cancel request</button>
        )}
        <button className="btn-ghost" onClick={onBack}>← Back to list</button>
      </div>
    </div>
  )
}

export function Timeline({ steps }) {
  return (
    <ol className="timeline">
      {steps.map((s, i) => (
        <li key={i}>
          <div className="dot" />
          <div className="tl-body">
            <div className="tl-label">{s.label}</div>
            <div className="tl-note">{s.note}{s.weightKg != null ? ` (${s.weightKg} kg)` : ''} {s.amount != null ? fmtMoney(s.amount) : ''}</div>
            <div className="tl-time">{s.at}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}