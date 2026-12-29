import { useId } from 'react'
import type { HTMLAttributes, HTMLInputTypeAttribute } from 'react'

interface InputProps {
  label: string
  name: string
  type: HTMLInputTypeAttribute
  value: string
  onChange: (value: string) => void
  step?: string | number
  min?: string | number
  disabled?: boolean
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode']
}

export function Input({
  label,
  name,
  type,
  value,
  onChange,
  step,
  min,
  disabled,
  inputMode,
}: InputProps) {
  const id = useId()

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field-control"
        name={name}
        type={type}
        value={value}
        step={step}
        min={min}
        disabled={disabled}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
