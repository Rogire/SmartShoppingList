import { useEffect, useState } from 'react'
import { createId, loadLists, saveLists } from '../lib/storage'
import type { NewItemInput, ShoppingList } from '../types/types'
import "../styles/App.css"

import Button from '../components/Button'
import ViewList from '../components/ViewList'
import SelectionItem from '../components/SelectionItem'

export default function App() {
  const [lists, setLists] = useState<ShoppingList[]>(loadLists)

  useEffect(() => {
    saveLists(lists)
  }, [lists])

  const createList = (title: string): ShoppingList => {
    const list: ShoppingList = {
      id: createId(),
      title,
      createdAt: new Date().toISOString(),
      items: [],
    }

    setLists((current) => [list, ...current])
    return list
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
                {
                  ...input,
                  id: createId(),
                  createdAt: now,
                  updatedAt: now,
                },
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
    setLists((current) => current.filter((list) => list.id !== listId))
  }

  return (
    <div>
      <div className="App">
        <div className="side1">
          <Button text="Adicionar" action={addItem}/>
          testesteet
        </div>
        <div className="side2">
          tesetetetet
        </div>
      </div>
    </div>
  )
}