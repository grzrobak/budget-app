import { useEffect, useMemo, useState } from 'react'
import { repository, toCategoryInput } from '../../data'
import { moveCategory } from '../../domain/categoryOrder'
import { formatPLN } from '../../domain/money'
import { GROUP_LABELS, GROUP_ORDER, groupOf } from '../../domain/monthView'
import type { Category } from '../../domain/types'
import EditCategorySheet from './EditCategorySheet'

const byOrder = (a: Category, b: Category) => a.order - b.order || a.name.localeCompare(b.name, 'pl')

export default function CategoriesScreen() {
  const [categories, setCategories] = useState<Category[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Category | null>(null)

  useEffect(() => {
    repository.listCategories().then(setCategories, (e: unknown) => setError(String(e)))
  }, [])

  const groups = useMemo(() => {
    if (!categories) return []
    const active = categories.filter((c) => !c.archived).sort(byOrder)
    return GROUP_ORDER.map((id) => ({ id, label: GROUP_LABELS[id], items: active.filter((c) => groupOf(c) === id) })).filter(
      (g) => g.items.length > 0,
    )
  }, [categories])
  const archived = useMemo(() => (categories ?? []).filter((c) => c.archived).sort(byOrder), [categories])

  async function save(changed: Category[]) {
    try {
      const saved = await Promise.all(changed.map((c) => repository.saveCategory(toCategoryInput(c))))
      setCategories((list) => list && list.map((c) => saved.find((s) => s.id === c.id) ?? c))
    } catch (e) {
      setError(String(e))
    }
  }

  function move(category: Category, direction: -1 | 1) {
    if (categories) void save(moveCategory(categories, category.id, direction))
  }

  if (error) return <p role="alert" className="error">Błąd: {error}</p>
  if (!categories) return <p>Wczytywanie…</p>

  return (
    <section className="categories">
      <h2>Kategorie</h2>
      {groups.length === 0 && <p className="hint">Nie ma jeszcze żadnych kategorii.</p>}
      {groups.map((group) => (
        <section key={group.id} className="category-group">
          <h3>{group.label}</h3>
          <ul className="category-list">
            {group.items.map((c, i) => (
              <li key={c.id}>
                <button type="button" className="category-main" onClick={() => setEditing(c)}>
                  <span className="category-name">{c.name}</span>
                  <span className="category-meta">
                    {c.kind !== 'tracker' && formatPLN(c.defaultAmount)}
                    {c.kind === 'income' && !c.includeInBalance && <em> · poza bilansem</em>}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon"
                  aria-label={`Przesuń „${c.name}” w górę`}
                  disabled={i === 0}
                  onClick={() => move(c, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon"
                  aria-label={`Przesuń „${c.name}” w dół`}
                  disabled={i === group.items.length - 1}
                  onClick={() => move(c, 1)}
                >
                  ↓
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {archived.length > 0 && (
        <details className="category-group archived">
          <summary>Zarchiwizowane ({archived.length})</summary>
          <ul className="category-list">
            {archived.map((c) => (
              <li key={c.id}>
                <button type="button" className="category-main" onClick={() => setEditing(c)}>
                  <span className="category-name">{c.name}</span>
                  <span className="category-meta">{GROUP_LABELS[groupOf(c)]}</span>
                </button>
                <button type="button" onClick={() => void save([{ ...c, archived: false }])}>
                  Przywróć
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {editing && (
        <EditCategorySheet
          category={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSave={async (c) => {
            await save([c])
            setEditing(null)
          }}
        />
      )}
    </section>
  )
}
