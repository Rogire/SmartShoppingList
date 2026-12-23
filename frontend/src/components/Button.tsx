import { useRef, useState, type FormEvent } from 'react'
import type { ButtonProps } from '../types/props'

export default function Button({
  text,
  action,
  placeholder = 'Digite o nome da lista',
  submitText = 'Salvar',
}: ButtonProps) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const openForm = () => {
    setOpen(true)
    setError('')
    setValue('')
  }

  const closeForm = () => {
    setOpen(false)
    setError('')
    setValue('')
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const title = value.trim()
    if (!title) {
      setError('Digite um nome para a lista.')
      inputRef.current?.focus()
      return
    }

    setError('')
    try {
      await action(title)
      closeForm()
    } catch {
      setError('Não foi possível criar a lista.')
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="Button"
        onClick={openForm}
        aria-label="Adicionar nova lista"
      >
        {text}
      </button>
    )
  }

  return (
    <form className="Button-active" onSubmit={handleSubmit}>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus
      />
      <button type="submit">{submitText}</button>
      {error && <p className="Button-error" role="alert">{error}</p>}
    </form>
  )
}