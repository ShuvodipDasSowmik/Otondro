import { useId } from 'react'
import Field, { controlClass } from './Field.jsx'
import Icon from './Icon.jsx'

export default function SelectField({ label, hint, error, children, ...props }) {
  const id = useId()
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      {(a11y) => (
        <div className="relative">
          <select {...a11y} className={`h-10 appearance-none ps-3 pe-9 ${controlClass(error)}`} {...props}>{children}</select>
          <Icon name="chev-d" className="size-4 absolute end-3 top-3 text-ink-muted pointer-events-none" />
        </div>
      )}
    </Field>
  )
}
