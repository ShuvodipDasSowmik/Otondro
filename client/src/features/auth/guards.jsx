import { Navigate } from 'react-router-dom'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { homeFor, useAuth } from './AuthContext.jsx'

/** Shows loading / error while the session is being checked. */
export function SessionGate({ children }) {
  const { user, loading, error, retry } = useAuth()
  if (loading) {
    return <div className="mx-auto max-w-lg px-4 py-16"><Skeleton /></div>
  }
  if (error && !user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <ErrorState title="Couldn't check your sign-in" body="The server didn't answer. Try again in a moment." onRetry={retry} />
      </div>
    )
  }
  return children
}

function Guard({ role, access, loginPath, children }) {
  const { user } = useAuth()
  if (!user) return <Navigate to={loginPath} replace />
  if (user.role !== role || (access && user.access !== access)) return <Navigate to={homeFor(user)} replace />
  return children
}

export const RequireAdmin = ({ children }) => (
  <SessionGate>
    <Guard role="admin" loginPath="/admin/login">{children}</Guard>
  </SessionGate>
)

export const RequireBank = ({ access = 'full', children }) => (
  <SessionGate>
    <Guard role="bank_officer" access={access} loginPath="/bank/login">{children}</Guard>
  </SessionGate>
)
