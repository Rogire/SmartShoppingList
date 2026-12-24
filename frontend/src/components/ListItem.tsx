import type { ShoppingItem } from '../types/types'
import ProductImage from './ProductImage'
import { formatBRL, formatRelativeTime } from '../lib/format'
import { storeFromUrl } from '../lib/extract'

interface ListItemProps {
  item: ShoppingItem
  onRemove?: (itemId: string) => void
}

export default function ListItem({ item, onRemove }: ListItemProps) {
  // A loja é derivada do link, não da página; isso mantém o ListItem coerente
  // com o que foi informado na extração e para itens antigos.
  const store = item.url ? storeFromUrl(item.url) ?? item.store : item.store

  return (
    <li className={`ListItem${onRemove ? ' ListItem--removable' : ''}`}>
      <ProductImage
        src={item.imageUrl}
        alt={item.title}
        title={item.title}
        className="ListItem-image"
      />
      <div className="ListItem-content">
        {item.url ? (
          <a
            className="ListItem-title"
            href={item.url}
            target="_blank"
            rel="noreferrer"
          >
            {item.title}
          </a>
        ) : (
          <span className="ListItem-title">{item.title}</span>
        )}
        <span className="ListItem-store">
          {store || 'Loja não informada'}
        </span>
      </div>
      <div className="ListItem-meta">
        <span className="ListItem-price">{formatBRL(item.price)}</span>
        <span className="ListItem-updated">
          {formatRelativeTime(item.updatedAt)}
        </span>
      </div>
      {onRemove && (
        <button
          type="button"
          className="ListItem-remove"
          onClick={() => onRemove(item.id)}
          aria-label={`Remover ${item.title}`}
        >
          ×
        </button>
      )}
    </li>
  )
}