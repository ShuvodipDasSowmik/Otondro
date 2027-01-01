import { Outlet } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { listBanks } from '../../lib/api.js'
import Shell from './Shell.jsx'

export default function AdminLayout() {
  const { user } = useAuth()
  // Loaded here so the nav can show how many banks have requests waiting.
  const banks = useAsync(listBanks)
  const pending = banks.data?.banks.filter((b) => b.requests.some((r) => r.status === 'pending')).length

  const items = [
    { to: '/admin/overview', icon: 'activity', label: 'Activity', group: 'Live' },
    { to: '/admin/runs', icon: 'server', label: 'Runs and failures' },
    { to: '/admin/banks', icon: 'bank', label: 'Banks', badge: pending ? `${pending} pending` : null, group: 'Manage' },
    { to: '/admin/costs', icon: 'coins', label: 'LLM cost' },
    { to: '/admin/reviews', icon: 'check', label: 'Decision reviews' },
    { to: '/admin/settings', icon: 'sliders', label: 'City connection' },
    { to: '/admin/ml-preview', icon: 'layers', label: 'ML preview (sample)', group: 'Illustration only' },
  ]

  return (
    <Shell items={items} detail={user.email} mobileTitle="Golden Hour admin">
      <Outlet context={banks} />
    </Shell>
  )
}
