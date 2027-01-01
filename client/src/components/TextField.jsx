import { useId } from 'react'
import Field, { controlClass } from './Field.jsx'

export default function TextField({ label, hint, error, ...props }) {
  const id = useId()
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      {(a11y) => <input {...a11y} className={`h-10 px-3 ${controlClass(error)}`} {...props} />}
    </Field>
  )
}
