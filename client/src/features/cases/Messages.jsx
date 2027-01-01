import EmptyState from '../../components/EmptyState.jsx'
import { issuerName, languageName } from '../documents/format.js'
import { AttachmentChip, Reply } from './CaseParts.jsx'
import { bnProps, cityTime } from './format.js'

const language = (code) => (code === 'banglish' ? 'Banglish' : languageName(code))

export default function Messages({ messages }) {
  if (messages.length === 0) {
    return <EmptyState icon="message" title="No messages or files" body="Messages from your bank's callers and their attachments show here." />
  }
  return (
    <div className="space-y-6">
      {messages.map((m) => (
        <div key={m.id} id={`msg-${m.cityMessageId}`} tabIndex={-1} className="scroll-mt-20 space-y-3">
          <article className="rounded-card border border-rule bg-surface p-4 shadow-card">
            <p className="text-sm text-ink-muted break-words">
              {[
                m.customerName,
                // The server already names another bank's customer "<bank> customer".
                m.bankId && !m.customerName?.endsWith(' customer') && `${issuerName(m.bankId)} customer`,
                language(m.language),
                // cityMessageId carries the order; createdAt is the officer's clock, not the city's.
                m.cityMessageId,
              ].filter(Boolean).join(' · ')}
            </p>
            <p className="mt-2 leading-[1.7] whitespace-pre-wrap break-words" {...bnProps(m.text)}>{m.text}</p>
            {m.transferRef && <p className="mt-2 text-sm text-ink-muted">Transfer named: <span className="font-mono">{m.transferRef}</span></p>}
          </article>
          {m.attachments?.map((file, i) => <AttachmentChip key={file.id ?? i} file={file} />)}
          {m.reply && <Reply title="Reply sent to caller" text={m.reply} />}
        </div>
      ))}
    </div>
  )
}

export function Report({ item, bankName }) {
  const closed = cityTime(item.closedCityAt)
  if (!item.messageToCaller && !item.reportToBank && !item.outcome && !item.unsureAbout.length) {
    return <EmptyState icon="file" title="No report yet" body="The outcome, the message to the caller and the report to the bank are written when the case closes." />
  }
  return (
    <div className="space-y-4">
      {closed && <p className="text-sm text-ink-muted">Closed at city <span className="font-mono tabular-nums">{closed}</span></p>}
      {item.messageToCaller && <Reply title="Message to the caller" text={item.messageToCaller} />}
      {item.reportToBank && (
        <div className="rounded-card border border-rule bg-surface p-5 shadow-card">
          <p className="text-sm font-medium">Report to {bankName}</p>
          <p className="mt-2 text-sm max-w-[62ch] whitespace-pre-wrap break-words" {...bnProps(item.reportToBank)}>{item.reportToBank}</p>
        </div>
      )}
      {item.unsureAbout.length > 0 && (
        <div className="rounded-card border border-rule bg-surface p-5 shadow-card text-sm">
          <p className="font-medium">What the system was unsure about</p>
          <ul className="mt-2 list-disc ps-5 space-y-1">{item.unsureAbout.map((text, i) => <li key={i}>{text}</li>)}</ul>
        </div>
      )}
    </div>
  )
}
