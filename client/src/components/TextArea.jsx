import { useId } from 'react'
import Field, { controlClass } from './Field.jsx'

export default function TextArea({ label, hint, error, value, maxLength, rows = 3, ...props }) {
  const id = useId()
  const count = maxLength && typeof value === 'string' ? `${value.length} / ${maxLength} characters` : null
  return (
    <Field id={id} label={label} hint={hint ?? (count && <span className="tabular-nums">{count}</span>)} error={error}>
      {(a11y) => (
        <textarea {...a11y} rows={rows} value={value} maxLength={maxLength} className={`px-3 py-2 leading-relaxed ${controlClass(error)}`} {...props} />
      )}
    </Field>
  )
}
