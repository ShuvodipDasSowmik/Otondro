import { Link, Navigate } from 'react-router-dom'
import AuthLayout from '../../components/layouts/AuthLayout.jsx'
import { homeFor, useAuth } from '../../features/auth/AuthContext.jsx'
import LoginForm from '../../features/auth/LoginForm.jsx'

export default function AdminLogin() {
  const { user } = useAuth()
  if (user?.role === 'admin') return <Navigate to={homeFor(user)} replace />

  return (
    <AuthLayout
      tone="ink"
      headline="The operator's desk for every bank on the service."
      lede="Approve banks, watch runs as they happen, and see where each case spent its LLM budget."
      footer={<p className="text-sm text-on-ink-muted">For Golden Hour staff only. Bank officers sign in at the <Link to="/bank/login" className="text-on-ink underline">bank portal</Link>.</p>}
    >
      <h1 className="font-display text-3xl font-semibold tracking-tight">Admin sign-in</h1>
      <p className="mt-2 text-ink-muted">Use the admin account made for this event.</p>
      <LoginForm portal="admin" emailLabel="Email" badCredentials="That email and password don't match. Check for typos; after 5 tries the account locks for 10 minutes." />
    </AuthLayout>
  )
}
