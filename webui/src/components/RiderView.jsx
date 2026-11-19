import { useEffect, useState, useCallback } from 'react'
import { api } from '../api'
import { TopBar, Notice, StatusBadge, safe } from './Shell'

export default function RiderView({ user, onLogout }) {
  const [jobs, setJobs] = useState([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [pickupId, setPickupId] = useState(null)

  const load = useCallback(async () => {
    try { const d = await api.riderJobs(); setJobs(d.jobs || []) }
    catch (ex) { setErr(ex.message) }
  }, [])

  useEffect(() => { load() }, [load])

  async function accept(id) {
    await safe(() => api.accept(id), {
      setBusy, onOk: load,
      onErr: (ex) => setErr(ex.code === 'already_taken' ? 'This job was already taken.' : ex.message),
    })
  }
  async function decline(id) {
    const reason = window.prompt('Reason for declining (optional):')
    await safe(() => api.decline(id, reason || undefined), { setBusy, onOk: load, onErr: (ex) => setErr(ex.message) })
  }
  async function arrive(id) {
    await safe(() => api.arrive(id), { setBusy, onOk: load, onErr: (ex) => setErr(ex.message) })
  }
  async function doPickup(id, weightKg, photoUrl) {
    await safe(() => api.pickup(id, Number(weightKg), photoUrl), {
      setBusy,
      onOk: () => { setPickupId(null); load() },
      onErr: (ex) => setErr(ex.fields ? 'Weight must be > 0 and a photo URL is required.' : ex.message),
    })
  }

  return (
    <div className="app">
      <TopBar user={user} title="Rider Dashboard" onLogout={onLogout} />
      <nav className="tabs">
        <button className="active">🛵 My Jobs</button>
      </nav>
      <Notice err={err} />
      <main className="content">
        <div className="panel">
          <h2 className="panel-title">Jobs assigned to me</h2>
          <table>
            <thead>
              <tr><th>ID</th><th>Address</th><th>Est. weight</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td>{j.id}</td>
                  <td className="left">{j.address}</td>
                  <td>{j.estWeightKg ?? '—'} kg</td>
                  <td><StatusBadge status={j.status} /></td>
                  <td className="actions">
                    {j.status === 'ASSIGNED' && (
                      <>
                        <button className="btn-primary" disabled={busy} onClick={() => accept(j.id)}>Accept</button>
                        <button className="btn-ghost" disabled={busy} onClick={() => decline(j.id)}>Decline</button>
                      </>
                    )}
                    {j.status === 'ACCEPTED' && (
                      <button className="btn-primary" disabled={busy} onClick={() => setPickupId(j.id)}>Confirm pickup</button>
                    )}
                    {j.status === 'PICKED_UP' && (
                      <button className="btn-primary" disabled={busy} onClick={() => arrive(j.id)}>Delivered to centre</button>
                    )}
                  </td>
                </tr>
              ))}
              {jobs.length === 0 && <tr><td colSpan={5} className="empty">No jobs yet</td></tr>}
            </tbody>
          </table>
        </div>

        {pickupId && <PickupForm id={pickupId} onSubmit={doPickup} onClose={() => setPickupId(null)} busy={busy} />}
      </main>
    </div>
  )
}

function PickupForm({ id, onSubmit, onClose, busy }) {
  const [weight, setWeight] = useState('')
  const [photo, setPhoto] = useState('')
  const [err, setErr] = useState('')

  function submit(e) {
    e.preventDefault()
    setErr('')
    if (!weight || Number(weight) <= 0) { setErr('Please enter a valid weight.'); return }
    if (!photo.trim()) { setErr('Please enter a photo URL.'); return }
    onSubmit(id, weight, photo.trim())
  }

  return (
    <div className="modal-mask">
      <div className="modal">
        <h3>Confirm pickup · Request #{id}</h3>
        <form className="form" onSubmit={submit}>
          <label>Actual weight (kg)</label>
          <input type="number" step="0.1" min="0" autoFocus value={weight} onChange={(e) => setWeight(e.target.value)} />
          <label>Photo URL</label>
          <input value={photo} onChange={(e) => setPhoto(e.target.value)} placeholder="https://…/photo.jpg" />
          {err && <div className="error">{err}</div>}
          <div className="row">
            <button type="submit" className="btn-primary" disabled={busy}>Confirm pickup</button>
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  )
}