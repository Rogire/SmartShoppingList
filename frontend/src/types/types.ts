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

export interface ButtonProps{
  text: string
  action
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