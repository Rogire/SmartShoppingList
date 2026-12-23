import { useEffect, useMemo, useState } from 'react'
import Button from '../components/Button'
import SelectionItem from '../components/SelectionItem'
import ViewList from '../components/ViewList'
import { createId, loadLists, saveLists } from '../lib/storage'
import type { NewItemInput, ShoppingList } from '../types/types'
import '../styles/App.css'

export default function App() {
  const [lists, setLists] = useState<ShoppingList[]>(loadLists)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    saveLists(lists)
  }, [lists])

  const selectedList = useMemo(
    () => lists.find((list) => list.id === selectedId) ?? lists[0] ?? null,
    [lists, selectedId],
  )

  const createList = (title: string) => {
    const newList: ShoppingList = {
      id: createId(),
      title,
      createdAt: new Date().toISOString(),
      items: [],
    }

    setLists((current) => [newList, ...current])
    setSelectedId(newList.id)
  }

  const addItem = (listId: string, input: NewItemInput) => {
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

  const removeItem = (listId: string, itemId: string) => {
    setLists((current) =>
      current.map((list) =>
        list.id === listId
          ? { ...list, items: list.items.filter((item) => item.id !== itemId) }
          : list,
      ),
    )
  }

  const removeList = (listId: string) => {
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