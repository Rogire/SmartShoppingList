import { useEffect, useMemo, useState } from 'react'
import Button from '../components/Button'
import SelectionItem from '../components/SelectionItem'
import ViewList from '../components/ViewList'
import { apiItems, apiLists } from '../services/api'
import type { ApiItem, ApiList } from '../services/api'
import { createId, loadLists, saveLists } from '../lib/storage'
import type { NewItemInput, ShoppingItem, ShoppingList } from '../types/types'
import '../styles/App.css'

function toShoppingItem(item: ApiItem): ShoppingItem {
  return {
    id: item.id,
    title: item.title,
    store: item.store,
    price: item.price,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
    ...(item.url ? { url: item.url } : {}),
  }
}

function toShoppingList(list: ApiList): ShoppingList {
  return {
    id: list.id,
    title: list.title,
    createdAt: list.createdAt,
    items: list.items.map(toShoppingItem),
    ...(list.imageUrl ? { imageUrl: list.imageUrl } : {}),
  }
}

export default function App() {
  const [lists, setLists] = useState<ShoppingList[]>(loadLists)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<'local' | 'api'>('local')

  useEffect(() => {
    let cancelled = false

    async function loadFromApi() {
      try {
        const remote = await apiLists.list(true)
        if (cancelled) return

        const mapped = remote.map(toShoppingList)
        setLists(mapped)
        setMode('api')
        setSelectedId((current) =>
          current && mapped.some((list) => list.id === current)
            ? current
            : (mapped[0]?.id ?? null),
        )
      } catch {
        if (!cancelled) {
          const fallback = loadLists()
          setLists(fallback)
          setMode('local')
        }
      }
    }

    void loadFromApi()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (mode === 'local') saveLists(lists)
  }, [lists, mode])

  const selectedList = useMemo(
    () => lists.find((list) => list.id === selectedId) ?? lists[0] ?? null,
    [lists, selectedId],
  )

  const createList = async (title: string) => {
    if (mode === 'api') {
      try {
        const created = await apiLists.create(title)
        setLists((current) => [toShoppingList(created), ...current])
        setSelectedId(created.id)
        return
      } catch {
        setMode('local')
      }
    }

    const newList: ShoppingList = {
      id: createId(),
      title,
      createdAt: new Date().toISOString(),
      items: [],
    }

    setLists((current) => [newList, ...current])
    setSelectedId(newList.id)
  }

  const addItem = async (listId: string, input: NewItemInput) => {
    if (mode === 'api') {
      try {
        const created = await apiItems.add(listId, {
          title: input.title,
          store: input.store,
          price: input.price,
          imageUrl: input.imageUrl || null,
          url: input.url || null,
        })
        setLists((current) =>
          current.map((list) =>
            list.id === listId
              ? { ...list, items: [...list.items, toShoppingItem(created)] }
              : list,
          ),
        )
        return
      } catch {
        setMode('local')
      }
    }

    const now = new Date().toISOString()

    setLists((current) =>
      current.map((list) =>
        list.id === listId
          ? {
              ...list,
              items: [
                ...list.items,
                { ...input, id: createId(), createdAt: now, updatedAt: now },
              ],
            }
          : list,
      ),
    )
  }

  const removeItem = async (listId: string, itemId: string) => {
    if (mode === 'api') {
      try {
        await apiItems.remove(listId, itemId)
      } catch {
        setMode('local')
      }
    }

    setLists((current) =>
      current.map((list) =>
        list.id === listId
          ? { ...list, items: list.items.filter((item) => item.id !== itemId) }
          : list,
      ),
    )
  }

  const removeList = async (listId: string) => {
    if (mode === 'api') {
      try {
        await apiLists.remove(listId)
      } catch {
        setMode('local')
      }
    }

    const remaining = lists.filter((list) => list.id !== listId)
    setLists(remaining)

    if (selectedId === listId) {
      setSelectedId(remaining[0]?.id ?? null)
    }
  }

  return (
    <div className="App">
      <aside className="side1">
        <Button
          text="+"
          action={createList}
          placeholder="Digite o nome da lista"
          submitText="Salvar"
        />

        {lists.length === 0 ? (
          <p className="side1-empty">
            Nenhuma lista ainda. Clique em + para criar a primeira.
          </p>
        ) : (
          <ul className="side1-list">
            {lists.map((list) => (
              <SelectionItem
                key={list.id}
                list={list}
                selected={list.id === selectedList?.id}
                onSelect={setSelectedId}
                onRemove={removeList}
              />
            ))}
          </ul>
        )}
      </aside>

      <main className="side2">
        {selectedList ? (
          <ViewList
            list={selectedList}
            onAddItem={addItem}
            onRemoveItem={removeItem}
          />
        ) : (
          <div className="side2-empty">
            <h2>Nenhuma lista selecionada</h2>
            <p>Crie uma lista pelo botão + ao lado.</p>
          </div>
        )}
      </main>
    </div>
  )
}