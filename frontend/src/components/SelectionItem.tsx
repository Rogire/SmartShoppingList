import ProductImage from './ProductImage'
import { formatBRL } from '../lib/format'
import type { SelectionItemProps } from '../types/props'


export default function SelectionItem({
  list,
  selected = false,
  onSelect,
  onRemove,
}: SelectionItemProps) {
  const total = list.items.reduce((sum, item) => sum + item.price, 0)

  return (
    <li
      className={`SelectionItem${selected ? ' SelectionItem-selected' : ''}${
        onRemove ? ' SelectionItem--removable' : ''
      }`}
    >
      <button
        type="button"
        className="SelectionItem-main"
        onClick={() => onSelect(list.id)}
        aria-pressed={selected}
      >
        {list.imageUrl && (
          <ProductImage
            src={list.imageUrl}
            alt={list.title}
            title={list.title}
            className="SelectionItem-image"
          />
        )}
        <span className="SelectionItem-title">{list.title}</span>
        <span className="SelectionItem-total">{formatBRL(total)}</span>
      </button>
      {onRemove && (
        <button
          type="button"
          className="SelectionItem-remove"
          onClick={() => onRemove(list.id)}
          aria-label={`Remover lista ${list.title}`}
        >
          ×
        </button>
      )}
    </li>
  )
}