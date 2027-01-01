import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import SelectField from '../../components/SelectField.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import TextField from '../../components/TextField.jsx'
import { homeFor, useAuth } from '../../features/auth/AuthContext.jsx'
import { authErrorText } from '../../features/auth/errors.js'
import { useAsync } from '../../hooks/useAsync.js'
import { getBanks } from '../../lib/api.js'

function validate(v) {
  const errors = {}
  if (!v.bankId) errors.bankId = 'Choose your bank.'
  if (!v.fullName.trim()) errors.fullName = 'Enter your full name.'
  if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) errors.email = 'Enter a valid email address.'
  if (v.password.length < 10) errors.password = `Use at least 10 characters. This one has ${v.password.length}.`
  return errors
}

function SignupForm({ banks }) {
  const { signup } = useAuth()
  const [values, setValues] = useState({ bankId: '', fullName: '', jobTitle: '', email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const field = (key) => ({
    name: key,
    value: values[key],
    error: errors[key],
    onChange: (e) => {
      setValues((v) => ({ ...v, [key]: e.target.value }))
      setErrors((x) => ({ ...x, [key]: undefined }))
    },
  })

  async function submit(e) {
    e.preventDefault()
    const found = validate(values)
    setErrors(found)
    setError(null)
    const first = Object.keys(found)[0]
    if (first) return e.target.elements[first].focus()
    setBusy(true)
    const email = values.email.trim()
    try {
      await signup({ ...values, email, fullName: values.fullName.trim(), jobTitle: values.jobTitle.trim() })
    } catch (err) {
      setError(err.code === 'ACCOUNT_EXISTS'
        ? <>An account already exists for {email}. <Link to="/bank/login" className="underline">Sign in instead</Link>, or use a different work email.</>
        : authErrorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="mt-8 rounded-card border border-rule bg-surface p-5 sm:p-6 shadow-card">
      {error && <Alert tone="danger" className="mb-6">{error}</Alert>}
      <div className="space-y-5">
        <SelectField label="Bank" {...field('bankId')}>
          <option value="">Choose your bank</option>
          {banks.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.id})</option>)}
        </SelectField>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Full name" autoComplete="name" {...field('fullName')} />
          <TextField label="Role" autoComplete="organization-title" placeholder="Your job title (optional)" {...field('jobTitle')} />
        </div>
        <TextField label="Work email" type="email" autoComplete="email" hint="No verification email is sent." {...field('email')} />
        <TextField label="Password" type="password" autoComplete="new-password" hint="At least 10 characters. Use one made only for this event." {...field('password')} />
      </div>
      <Button type="submit" size="lg" loading={busy} loadingText="Sending request…" className="mt-7 w-full">Send access request</Button>
    </form>
  )
}

export default function BankSignup() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useAsync(getBanks)
  if (user?.role === 'bank_officer') return <Navigate to={homeFor(user)} replace />

  return (
    <main className="mx-auto max-w-lg px-4 py-12 sm:py-16">
      <Link to="/bank/login" className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink"><Icon name="arrow-l" />Back to sign-in</Link>
      <h1 className="mt-6 font-display text-3xl font-semibold tracking-tight">Request access for your bank</h1>
      <p className="mt-2 max-w-[60ch] text-ink-muted">Golden Hour staff review every request. Until then you can't see any case. The AI keeps handling your bank's cases either way.</p>
      {error ? (
        <ErrorState className="mt-8" title="Couldn't load the bank list" body="The server didn't answer. No request was sent." onRetry={reload} retrying={loading} />
      ) : loading ? (
        <Skeleton className="mt-8" />
      ) : data.banks.length === 0 ? (
        <EmptyState className="mt-8" icon="bank" title="No banks are on the service yet" body="Try again later, or contact Golden Hour staff." />
      ) : (
        <SignupForm banks={data.banks} />
      )}
    </main>
  )
}
