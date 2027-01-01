import { useState } from 'react'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import Card from '../../components/Card.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { formatCount, sourceName } from '../../features/admin/format.js'
import { serverMap } from '../../features/diagrams/adminDiagrams.js'
import { useAsync } from '../../hooks/useAsync.js'
import { adminSettings, testCity } from '../../lib/api.js'

function Rows({ rows }) {
  return (
    <dl className="divide-y divide-rule text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="font-mono break-all">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ConnectionTest({ source }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  async function run() {
    setBusy(true)
    setResult(null)
    try {
      setResult(await testCity())
    } catch (e) {
      setResult({ ok: false, error: e.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pt-4">
      <Button loading={busy} loadingText="Testing…" onClick={run}>Test connection</Button>
      {result?.ok && (
        <Alert tone="success" className="mt-4">
          Connected to the {sourceName(source)}. GET /v1/documents answered in {result.ms} ms. {formatCount(result.documents)} documents available.
        </Alert>
      )}
      {result && !result.ok && (
        <Alert tone="danger" className="mt-4"><span className="font-semibold">Connection test failed.</span> {result.error}</Alert>
      )}
    </div>
  )
}

export default function AdminSettings() {
  const { data, error, loading, reload } = useAsync(adminSettings)

  return (
    <>
      <h1 className="font-display text-3xl font-semibold tracking-tight">City connection</h1>
      <p className="mt-2 max-w-[68ch] text-ink-muted">Only the city address and key change between the Test Runner and the Evaluator. They are set in the server's environment.</p>
      {!data && error && <ErrorState className="mt-6" title="Couldn't load settings" body={error.message} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6 max-w-xl" />}
      {data && (
        <div className="mt-6 max-w-xl">
          {!data.keyLast4 && <EmptyState className="mb-6" icon="sliders" title="No city configured" body="Set CITY_URL and CITY_KEY to start receiving events." />}
          <Card as="section" aria-label="City">
            <Rows rows={[
              ['CITY_URL', data.cityUrl],
              ['Source', sourceName(data.citySource)],
              ['CITY_KEY', data.keyLast4 ? `Ends in ••••${data.keyLast4}` : 'Not set'],
            ]} />
            <ConnectionTest source={data.citySource} />
          </Card>
          <div className="mt-8 flex items-center gap-2">
            <h2 className="font-display text-xl font-semibold">How the system runs</h2>
            <DiagramInfo diagram={serverMap} />
          </div>
          <div className="mt-3 border-y border-rule">
            <Rows rows={[
              ['Case pipeline', data.pipeline === 'on' ? 'On' : 'Off'],
              ['Light model', data.models.light || 'Not set'],
              ['Medium model', data.models.medium || 'Not set'],
              ['Heavy model', data.models.heavy || 'Not set'],
              ['Local OCR', data.ocrLocal === 'on' ? 'On' : 'Off'],
            ]} />
          </div>
        </div>
      )}
    </>
  )
}
