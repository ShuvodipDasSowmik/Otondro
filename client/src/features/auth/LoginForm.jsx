import { useState } from 'react'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import Checkbox from '../../components/Checkbox.jsx'
import TextField from '../../components/TextField.jsx'
import { useAuth } from './AuthContext.jsx'
import { authErrorText } from './errors.js'

export default function LoginForm({ portal, emailLabel, badCredentials }) {
  const { login, rejected } = useAuth()
  const [values, setValues] = useState({ email: '', password: '', remember: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      // On success the page redirects because the user is now set.
      await login({ ...values, email: values.email.trim(), portal })
    } catch (err) {
      setError(err.code === 'INVALID_CREDENTIALS' ? badCredentials : authErrorText(err))
    } finally {
      setBusy(false)
    }
  }

  const message = error ?? (rejected && !busy ? 'Your access request was rejected. Contact Golden Hour staff.' : null)

  return (
    <form onSubmit={submit}>
      {message && <Alert tone="danger" className="mt-6">{message}</Alert>}
      <div className="mt-6 space-y-5">
        <TextField label={emailLabel} type="email" autoComplete="username" required value={values.email} onChange={set('email')} />
        <TextField label="Password" type="password" autoComplete="current-password" required value={values.password} onChange={set('password')} />
        <Checkbox label="Keep me signed in for 30 days" checked={values.remember} onChange={set('remember')} />
      </div>
      <Button type="submit" size="lg" loading={busy} loadingText="Signing in…" className="mt-7 w-full">Sign in</Button>
    </form>
  )
}
