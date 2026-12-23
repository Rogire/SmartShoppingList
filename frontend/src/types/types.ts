export interface ShoppingItem {
  id: string
  title: string
  store: string
  price: number
  imageUrl?: string
  url?: string
  createdAt: string
  updatedAt: string
}

export interface ShoppingList {
  id: string
  imageUrl?:string
  title: string
  createdAt: string
  items: ShoppingItem[]
}

export interface NewItemInput {
  title: string
  store: string
  price: number
  imageUrl?: string
  url?: string
}

export interface ExtractedProduct {
  title: string
  store: string
  price: number
  imageUrl?: string
}

export interface ProductSuggestion {
  title: string
  store: string
  price: string
}
