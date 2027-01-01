import { Link, Navigate } from 'react-router-dom'
import AuthLayout from '../../components/layouts/AuthLayout.jsx'
import { homeFor, useAuth } from '../../features/auth/AuthContext.jsx'
import LoginForm from '../../features/auth/LoginForm.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { getBanks } from '../../lib/api.js'

function BankList() {
  const { data, error, loading, reload } = useAsync(getBanks)
  if (loading) return <p className="text-sm text-primary-tint animate-pulse">Loading banks…</p>
  if (error) {
    return <p className="text-sm text-primary-tint">Couldn't load the bank list. <button type="button" onClick={reload} className="underline">Try again</button></p>
  }
  if (!data.banks.length) return <p className="text-sm text-primary-tint">No banks are on the service yet.</p>
  return (
    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm text-primary-tint">
      {data.banks.map((b) => <li key={b.id}><span className="font-mono text-on-primary">{b.id}</span> {b.name}</li>)}
    </ul>
  )
}

export default function BankLogin() {
  const { user } = useAuth()
  if (user?.role === 'bank_officer') return <Navigate to={homeFor(user)} replace />

  return (
    <AuthLayout
      headline="Follow every case that touches your bank, step by step."
      lede="See what the system froze, released or refused at your bank, which of your documents it relied on, and what it wasn't sure about."
      footer={<BankList />}
    >
      <h1 className="font-display text-3xl font-semibold tracking-tight">Sign in to your bank's portal</h1>
      <p className="mt-2 text-ink-muted">For fraud officers of approved banks.</p>
      <LoginForm
        portal="bank"
        emailLabel="Work email"
        badCredentials={<>That email and password don't match any officer account. Check for typos, or <Link to="/bank/signup" className="underline">request access</Link> if you haven't signed up.</>}
      />
      <p className="mt-6 text-sm text-ink-muted">New officer? <Link to="/bank/signup" className="font-medium text-primary underline">Request access</Link></p>
    </AuthLayout>
  )
}
