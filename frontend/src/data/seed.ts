import type { ShoppingItem, ShoppingList } from '../types/types'

const hoursAgo = (hours: number): string =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()

function item(
  id: string,
  title: string,
  store: string,
  price: number,
  updatedAt: string,
  url?: string,
): ShoppingItem {
  return {
    id,
    title,
    store,
    price,
    url,
    createdAt: updatedAt,
    updatedAt,
  }
}

export function seedLists(): ShoppingList[] {
  return [
    {
      id: 'lista-exemplo',
      title: 'Lista exemplo',
      createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      items: [
        item('seed-1', 'Item exemplo', 'nome loja', 12.9, hoursAgo(0.3), 'https://example.com/item-1'),
        item('seed-2', 'Item exemplo', 'nome loja', 8.5, hoursAgo(1.2), 'https://example.com/item-2'),
        item('seed-3', 'Item exemplo', 'nome loja', 25, hoursAgo(3), 'https://example.com/item-3'),
        item('seed-4', 'Item exemplo', 'nome loja', 5.9, hoursAgo(7), 'https://example.com/item-4'),
        item('seed-5', 'Item exemplo', 'nome loja', 42.3, hoursAgo(20), 'https://example.com/item-5'),
      ],
    },
    {
      id: 'compras-semana',
      title: 'Compras da semana',
      createdAt: new Date(Date.now() - 20 * 60 * 60_000).toISOString(),
      items: [
        item('seed-6', 'Arroz branco 5 kg', 'Atacadão da praça', 24.9, hoursAgo(3)),
        item('seed-7', 'Feijão carioca 1 kg', 'Atacadão da praça', 7.5, hoursAgo(4)),
        item('seed-8', 'Leite integral 1 L', 'Supermercado Central', 6.2, hoursAgo(8)),
        item('seed-9', 'Café 500 g', 'Supermercado Central', 18.9, hoursAgo(12)),
      ],
    },
  ]
}