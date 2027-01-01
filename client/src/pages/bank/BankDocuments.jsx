import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import Drawer from '../../components/Drawer.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import Tabs from '../../components/Tabs.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import { bankRules, ruleChange } from '../../features/diagrams/bankDiagrams.js'
import DocumentDetail from '../../features/documents/DocumentDetail.jsx'
import DocumentList from '../../features/documents/DocumentList.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { bankDocuments } from '../../lib/api.js'

const filters = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'current', label: 'Current', test: (d) => d.status === 'current' },
  { id: 'old', label: 'Replaced or withdrawn', test: (d) => d.status === 'replaced' || d.status === 'withdrawn' },
  { id: 'fraud', label: 'Fraud rules', test: (d) => d.fraudRelated === true },
]

export default function BankDocuments() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useAsync(bankDocuments)
  const [filter, setFilter] = useState('all')
  // The open document lives in the URL, so a citation can link straight to it.
  const [params, setParams] = useSearchParams()
  const openId = params.get('doc')

  const documents = data?.documents ?? []
  const shown = documents.filter(filters.find((f) => f.id === filter).test)
  const withdrawn = documents.filter((d) => d.status === 'withdrawn')

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{user.bank?.name}'s documents</h1>
        <DiagramInfo diagram={bankRules} />
      </div>
      <p className="mt-2 max-w-[68ch] text-ink-muted">
        Read only: your bank can read these documents but can't change them. These decide what can be frozen; notices can never allow a freeze. If a document and the bank's API disagree, the system follows the API.
      </p>
      {withdrawn.length > 0 && (
        <div className="mt-4 flex items-center gap-2">
          <Alert tone="warning" icon="refresh" className="min-w-0 flex-1">
            Withdrawn by a rule change: <span className="font-mono break-words">{withdrawn.map((d) => d.id).join(', ')}</span>
          </Alert>
          <DiagramInfo diagram={ruleChange} />
        </div>
      )}

      {!data && error && <ErrorState className="mt-5" title="Couldn't load documents" body="The prepared library didn't load. Decisions still use the server's copy." onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-5" />}
      {data && (documents.length === 0 ? (
        <EmptyState className="mt-5" icon="book" title="No documents yet" body="They appear after the library is prepared." />
      ) : (
        <>
          <div className="mt-5">
            <Tabs label="Filter documents" tabs={filters} value={filter} onChange={setFilter} />
          </div>
          <div role="tabpanel" aria-label={filters.find((f) => f.id === filter).label} className="mt-4">
            {shown.length === 0
              ? <EmptyState icon="filter" title="No documents match this filter" />
              : <DocumentList resetKey={filter} documents={shown} onOpen={(doc) => setParams({ doc })} />}
          </div>
        </>
      ))}

      <Drawer open={openId !== null} onClose={() => setParams({}, { replace: true })} title={<span className="font-mono">{openId}</span>}>
        <DocumentDetail key={openId} documentId={openId} />
      </Drawer>
    </>
  )
}
