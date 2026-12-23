import { useMemo, useState, type FormEvent } from 'react'
import ListItem from './ListItem'
import { isExtractionConfigured, suggestFromUrl } from '../lib/extract'
import {
  extractProductOutcome,
  type ApiExtractionOutcome,
} from '../services/api'
import { formatBRL, formatDate, parsePrice } from '../lib/format'
import type { ViewListProps } from '../types/props'
import '../styles/components.css'


interface ManualItem {
  title: string
  store: string
  price: string
  url: string
}

export default function ViewList({
  list,
  onAddItem,
  onRemoveItem,
}: ViewListProps) {
  const [url, setUrl] = useState('')
  const [manual, setManual] = useState<ManualItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState<ApiExtractionOutcome | null>(null)

  const total = useMemo(
    () => list.items.reduce((sum, item) => sum + item.price, 0),
    [list.items],
  )

  const startManual = (link: string) => {
    setUrl('')
    setOutcome(null)
    setManual({ ...suggestFromUrl(link), url: link })
  }

  const handleAddLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const link = url.trim()
    if (!link) {
      setError('Informe o link do anúncio.')
      return
    }

    setBusy(true)
    setError('')

    try {
      const extracted = await extractProductOutcome(link)

      if (extracted.status === 'success') {
        onAddItem(list.id, {
          title: extracted.product.title,
          store: extracted.product.store,
          price: extracted.product.price,
          imageUrl: extracted.product.imageUrl,
          url: link,
        })
        setUrl('')
        setManual(null)
        setOutcome(null)
        return
      }

      setOutcome(extracted)

      if (extracted.status === 'requires_login') {
        setError('Faça login para continuar.')
        return
      }

      startManual(link)
      setError(
        isExtractionConfigured()
          ? 'Não foi possível extrair os dados do anúncio. Preencha os campos manualmente.'
          : 'Preencha os dados do item para adicioná-lo à lista.',
      )
    } catch {
      startManual(link)
      setError(
        'Não foi possível extrair os dados do anúncio. Preencha os campos manualmente.',
      )
    } finally {
      setBusy(false)
    }
  }

  const updateManual = (field: keyof ManualItem, value: string) => {
    setManual((current) => (current ? { ...current, [field]: value } : current))
  }

  const handleManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!manual) return

    const title = manual.title.trim()
    const store = manual.store.trim()
    const price = parsePrice(manual.price)

    if (!title) {
      setError('Informe o título do item.')
      return
    }
    if (!Number.isFinite(price) || price < 0) {
      setError('Informe um preço válido.')
      return
    }

    onAddItem(list.id, { title, store, price, url: manual.url })
    setManual(null)
    setError('')
    setUrl('')
  }

  const closeManual = () => {
    setManual(null)
    setError('')
  }

  const renderForm = () => {
    if (manual) {
      return (
        <form className="ManualForm" onSubmit={handleManualSubmit}>
          <h3>Preenchimento manual</h3>
          <div className="ManualForm-grid">
            <label>
              <span>Título</span>
              <input
                value={manual.title}
                onChange={(event) => updateManual('title', event.target.value)}
                placeholder="Nome do item"
              />
            </label>
            <label>
              <span>Loja</span>
              <input
                value={manual.store}
                onChange={(event) => updateManual('store', event.target.value)}
                placeholder="Nome da loja"
              />
            </label>
            <label>
              <span>Preço (R$)</span>
              <input
                inputMode="decimal"
                value={manual.price}
                onChange={(event) => updateManual('price', event.target.value)}
                placeholder="0,00"
              />
            </label>
          </div>
          <div className="ManualForm-actions">
            <button type="submit" className="Button-save">
              Salvar item
            </button>
            <button
              type="button"
              className="Button-cancel"
              onClick={closeManual}
            >
              Cancelar
            </button>
          </div>
        </form>
      )
    }

    return (
      <form className="AddItemForm" onSubmit={handleAddLink}>
        <input
          className="AddItemForm-input"
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Adicionar o link para o anúncio"
          aria-label="Link do anúncio"
          disabled={busy}
        />
        <button type="submit" className="AddItemForm-button" disabled={busy}>
          {busy ? '...' : 'Salvar'}
        </button>
      </form>
    )
  }

  return (
    <section className="ViewList">
      <header className="ViewList-header">
        <h2>{list.title}</h2>
        <span>{formatDate(list.createdAt)}</span>
      </header>

      {list.items.length === 0 ? (
        <p className="ViewList-empty">
          Nenhum item ainda. Adicione o link de um anúncio abaixo.
        </p>
      ) : (
        <ul className="ViewList-items">
          {list.items.map((item) => (
            <ListItem
              key={item.id}
              item={item}
              onRemove={(itemId) => onRemoveItem(list.id, itemId)}
            />
          ))}
        </ul>
      )}

      <div className="ViewList-total">
        <span>Total</span>
        <strong>{formatBRL(total)}</strong>
      </div>

      {error && <p className="ViewList-error" role="alert">{error}</p>}

      {outcome?.status === 'requires_login' && (
        <div className="ViewList-requiresLogin" role="status">
          <p>{outcome.message}</p>
          {outcome.finalUrl && (
            <p>
              <a href={outcome.finalUrl} rel="noreferrer" target="_blank">
                Abrir a página de verificação
              </a>
            </p>
          )}
          <p>
            Depois de concluir o login na janela do navegador, a extração
            retoma automaticamente. Se não retomar, adicione o link novamente.
          </p>
        </div>
      )}

      {renderForm()}
    </section>
  )
}