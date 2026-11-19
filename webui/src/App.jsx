import { useEffect, useState } from 'react'
import { api, setToken } from './api'
import LoginPage from './components/LoginPage'
import CustomerView from './components/CustomerView'
import RiderView from './components/RiderView'
import CentreView from './components/CentreView'
import AdminView from './components/AdminView'

const VIEWS = {
  customer: CustomerView,
  rider: RiderView,
  centre: CentreView,
  admin: AdminView,
}

export default function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(true)

  useEffect(() => {
    api.me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setBooting(false))
  }, [])

  const handleLogout = () => {
    setToken(null)
    setUser(null)
  }

  if (booting) return <div className="boot">Loading…</div>

  if (!user) return <LoginPage onLogin={setUser} />

  const View = VIEWS[user.role] || CustomerView
  return <View user={user} onLogout={handleLogout} />
}