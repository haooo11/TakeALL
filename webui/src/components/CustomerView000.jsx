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
    if (!window.confirm('确定取消这笔回收预约吗？')) return
    await safe(() => api.cancelRequest(id), {
      setBusy,
      onOk: () => { load(); if (detail) viewDetail(id) },
      onErr: (ex) => setErr(ex.code === 'invalid_transition' ? '当前状态不能取消。' : ex.message),
    })
  }

  return (
    <div className="app">
      <TopBar user={user} title="客户中心" onLogout={onLogout} />
      <nav className="tabs">
        <button className={tab === 'list' ? 'active' : ''} onClick={() => { setTab('list'); setDetail(null) }}>🗂 我的回收</button>
        <button className={tab === 'new' ? 'active' : ''} onClick={() => { setTab('new'); setDetail(null) }}>➕ 新建回收</button>
        {detail && <button className="active" onClick={() => setTab('detail')}>📄 详情</button>}
      </nav>
      <Notice err={err} />
      <main className="content">
        {tab === 'list' && <RequestList requests={requests} onView={viewDetail} onCancel={cancel} busy={busy} />}
        {tab === 'new' && <NewRequestForm cats={cats} onDone={(id) => { load(); viewDetail(id) }} />}
        {tab === 'detail' && detail && <RequestDetail detail={detail} onCancel={() => cancel(detail.id)} onBack={() => { setDetail(null); setTab('list') }} />}
      </main>
    </div>
  )
}

function RequestList({ requests, onView, onCancel, busy }) {
  return (
    <div className="panel">
      <h2 className="panel-title">我的回收预约</h2>
      <table>
        <thead>
          <tr><th>单号</th><th>地址</th><th>预估金额</th><th>状态</th><th>创建时间</th><th>操作</th></tr>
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
                <button className="btn-ghost" onClick={() => onView(r.id)}>查看</button>
                {['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(r.status) && (
                  <button className="btn-danger" disabled={busy} onClick={() => onCancel(r.id)}>取消</button>
                )}
              </td>
            </tr>
          ))}
          {requests.length === 0 && <tr><td colSpan={6} className="empty">暂无回收预约</td></tr>}
        </tbody>
      </table>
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
    if (items.length === 0) { setErr('请至少选择一种回收类别。'); return }
    if (!address.trim()) { setErr('请填写上门地址。'); return }
    await safe(
      () => api.createRequest({
        items, address: address.trim(), estWeight: Number(estWeight) || undefined,
        slotStart: slotStart || undefined, slotEnd: slotEnd || undefined,
      }),
      {
        setBusy,
        onOk: (d) => onDone(d.requestId),
        onErr: (ex) => setErr(ex.fields ? '请检查填写的字段。' : ex.message),
      })
  }

  return (
    <div className="panel">
      <h2 className="panel-title">新建回收预约</h2>
      <form className="form" onSubmit={submit}>
        <label>回收类别（可多选）</label>
        <div className="cat-grid">
          {cats.map((c) => {
            const sel = items.find((i) => i.categoryId === c.id)
            return (
              <div key={c.id} className={`cat-card ${sel ? 'selected' : ''}`} onClick={() => toggleCat(c)}>
                <div className="cat-name">{c.name}</div>
                <div className="cat-price">{fmtMoney(c.unit_price)}/件</div>
                {sel && (
                  <input type="number" min="1" value={sel.quantity}
                         onClick={(e) => e.stopPropagation()}
                         onChange={(e) => setQty(c.id, e.target.value)} />
                )}
              </div>
            )
          })}
        </div>

        <label>预估重量（kg）</label>
        <input type="number" step="0.1" min="0" value={estWeight} onChange={(e) => setEstWeight(e.target.value)} />

        <label>上门地址</label>
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="例如：九龙旺角弥敦道 78 号" />

        <div className="row">
          <div>
            <label>时段开始</label>
            <input value={slotStart} onChange={(e) => setSlotStart(e.target.value)} placeholder="09:00" />
          </div>
          <div>
            <label>时段结束</label>
            <input value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} placeholder="11:00" />
          </div>
        </div>

        {err && <div className="error">{err}</div>}
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? '提交中…' : '提交预约'}</button>
      </form>
    </div>
  )
}

function RequestDetail({ detail, onCancel, onBack }) {
  const [showCert, setShowCert] = useState(false)
  return (
    <div className="panel">
      <div className="panel-head">
        <h2 className="panel-title">回收单 #{detail.id}</h2>
        <StatusBadge status={detail.status} />
      </div>

      <div className="kv">
        <div><span>上门地址</span><b>{detail.address}</b></div>
        <div><span>预估重量</span><b>{detail.estWeightKg ?? '—'} kg</b></div>
        <div><span>预估金额</span><b>{fmtMoney(detail.estAmount)}</b></div>
        <div><span>时段</span><b>{[detail.slotStart, detail.slotEnd].filter(Boolean).join(' ~ ') || '—'}</b></div>
      </div>

      {(detail.items || []).length > 0 && (
        <div className="kv">
          <div><span>回收物品</span><b>
            {detail.items.map((i) => `${i.category_name || '#' + i.category_id} ×${i.quantity}`).join('、')}
          </b></div>
        </div>
      )}

      {detail.status === 'SETTLED' && detail.settlement && (
        <div className="settle-card">
          <div className="settle-amount">{fmtMoney(detail.settlement.final_amount)}</div>
          <div className="muted">最终结算金额</div>
          {detail.certificate && (
            <button className="btn-primary" onClick={() => setShowCert(!showCert)}>
              {showCert ? '收起证书' : '查看证书'}
            </button>
          )}
          {showCert && detail.certificate && (
            <div className="cert-box">
              <div className="cert-badge">♻️ 环保回收证书</div>
              <div className="cert-no">{detail.certificate.cert_no}</div>
              <div className="muted">签发时间：{detail.certificate.issued_at}</div>
            </div>
          )}
        </div>
      )}

      <h3 className="section-title">时间线</h3>
      <Timeline steps={detail.timeline || []} />

      <div className="footer">
        {['PENDING', 'ASSIGNED', 'ACCEPTED'].includes(detail.status) && (
          <button className="btn-danger" onClick={onCancel}>取消预约</button>
        )}
        <button className="btn-ghost" onClick={onBack}>← 返回列表</button>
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
            <div className="tl-note">{s.note}{s.weightKg != null ? `（${s.weightKg}kg）` : ''} {s.amount != null ? fmtMoney(s.amount) : ''}</div>
            <div className="tl-time">{s.at}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}