import type { ShoppingList, NewItemInput } from "./types"

export interface ProductImageProps {
  src?: string
  alt: string
  title?: string
  className?: string
}

export interface ButtonProps {
  text: string
  action: (value: string) => void | Promise<void>
  placeholder?: string
  submitText?: string
}

export interface SelectionItemProps {
  list: ShoppingList
  selected?: boolean
  onSelect: (listId: string) => void
  onRemove?: (listId: string) => void
}

export interface ViewListProps {
  list: ShoppingList
  onAddItem: (listId: string, input: NewItemInput) => void
  onRemoveItem: (listId: string, itemId: string) => void
}