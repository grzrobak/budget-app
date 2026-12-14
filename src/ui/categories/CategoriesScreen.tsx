import { useEffect, useMemo, useState } from 'react'
import { repository, toCategoryInput } from '../../data'
import { moveCategory } from '../../domain/categoryOrder'
import { groupIntoSections, moveGroup, sectionInfos } from '../../domain/groups'
import { formatPLN } from '../../domain/money'
import type { Category, Group } from '../../domain/types'
import EditCategorySheet from './EditCategorySheet'
import EditGroupSheet from './EditGroupSheet'

const byOrder = (a: Category, b: Category) => a.order - b.order || a.name.localeCompare(b.name, 'pl')

type Tab = 'categories' | 'groups'

export default function CategoriesScreen() {
  const [categories, setCategories] = useState<Category[] | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('categories')
  const [editing, setEditing] = useState<Category | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [editingGroup, setEditingGroup] = useState<Group | 'new' | null>(null)

  async function reload() {
    const [c, g] = await Promise.all([repository.listCategories(), repository.listGroups()])
    setCategories(c)
    setGroups(g)
  }

  useEffect(() => {
    reload().catch((e: unknown) => setError(String(e)))
  }, [])

  const sections = useMemo(
    () => groupIntoSections((categories ?? []).filter((c) => !c.archived).sort(byOrder), (c) => c, groups),
    [categories, groups],
  )
  const archived = useMemo(() => (categories ?? []).filter((c) => c.archived).sort(byOrder), [categories])
  const sortedGroups = useMemo(() => sectionInfos(groups).filter((s) => s.kind === 'expense' && s.id !== 'ungrouped'), [groups])
  const groupLabel = (c: Category) => groupIntoSections([c], (x) => x, groups)[0]?.label ?? ''
  const countIn = (groupId: string) => (categories ?? []).filter((c) => c.kind === 'expense' && c.groupId === groupId).length

  async function run(action: () => Promise<unknown>) {
    try {
      await action()
      await reload()
    } catch (e) {
      setError(String(e))
    }
  }

  const saveCategories = (changed: Category[]) =>
    run(() => Promise.all(changed.map((c) => repository.saveCategory(toCategoryInput(c)))))
  const saveGroups = (changed: Group[]) =>
    run(() => Promise.all(changed.map(({ updatedAt: _u, ...g }) => repository.saveGroup(g))))

  if (error) return <p role="alert" className="error">Błąd: {error}</p>
  if (!categories) return <p>Wczytywanie…</p>

  return (
    <section className="categories">
      <h2>Kategorie</h2>
      <div className="segmented" role="group" aria-label="Widok">
        <button type="button" aria-pressed={tab === 'categories'} onClick={() => setTab('categories')}>
          Kategorie
        </button>
        <button type="button" aria-pressed={tab === 'groups'} onClick={() => setTab('groups')}>
          Grupy wydatków ({groups.length})
        </button>
      </div>

      {tab === 'categories' && (
        <>
          {sections.length === 0 && <p className="hint">Nie ma jeszcze żadnych kategorii.</p>}
          {sections.map((section) => (
            <section key={section.id} className="category-group">
              <h3>
                {section.color && <span className="group-swatch" style={{ background: section.color }} aria-hidden="true" />}
                {section.label}
              </h3>
              <ul className="category-list">
                {section.items.map((c, i) => (
                  <li key={c.id}>
                    <button type="button" className="category-main" onClick={() => setEditing(c)}>
                      <span className="category-name">{c.name}</span>
                      <span className="category-meta">
                        {c.kind === 'expense' && c.accounting !== 'regular' && (
                          <em>{c.accounting === 'savings' ? 'oszczędności · ' : 'działalność · '}</em>
                        )}
                        {c.kind !== 'tracker' && formatPLN(c.defaultAmount)}
                        {c.kind === 'income' && !c.includeInBalance && <em> · poza bilansem</em>}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon"
                      aria-label={`Przesuń „${c.name}” w górę`}
                      disabled={i === 0}
                      onClick={() => void saveCategories(moveCategory(categories, c.id, -1))}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon"
                      aria-label={`Przesuń „${c.name}” w dół`}
                      disabled={i === section.items.length - 1}
                      onClick={() => void saveCategories(moveCategory(categories, c.id, 1))}
                    >
                      ↓
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {archived.length > 0 && (
            <label className="check show-archived">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Pokaż zarchiwizowane ({archived.length})
            </label>
          )}
          {showArchived && archived.length > 0 && (
            <section className="category-group archived">
              <h3>Zarchiwizowane</h3>
              <p className="hint">
                Nie pojawiają się w „Dodaj pozycję”, „Nowy rok” ani w roku bieżącym bez wpisów; ich historia zostaje.
              </p>
              <ul className="category-list">
                {archived.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="category-main" onClick={() => setEditing(c)}>
                      <span className="category-name">{c.name}</span>
                      <span className="category-meta">{groupLabel(c)}</span>
                    </button>
                    <button type="button" onClick={() => void saveCategories([{ ...c, archived: false }])}>
                      Przywróć
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === 'groups' && (
        <section className="category-group">
          <p className="hint">
            Grupy porządkują wydatki na ekranach Miesiąc i Rok. Nie wpływają na obliczenia – o tym decyduje „Rozliczenie”
            kategorii. Przychody i salda mają stałe sekcje.
          </p>
          <ul className="category-list">
            {sortedGroups.map((g, i) => (
              <li key={g.id}>
                <button
                  type="button"
                  className="category-main"
                  onClick={() => setEditingGroup(groups.find((x) => x.id === g.id)!)}
                >
                  <span className="category-name">
                    <span className="group-swatch" style={{ background: g.color ?? undefined }} aria-hidden="true" />
                    {g.label}
                  </span>
                  <span className="category-meta">{countIn(g.id)} kat.</span>
                </button>
                <button
                  type="button"
                  className="icon"
                  aria-label={`Przesuń grupę „${g.label}” w górę`}
                  disabled={i === 0}
                  onClick={() => void saveGroups(moveGroup(groups, g.id, -1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon"
                  aria-label={`Przesuń grupę „${g.label}” w dół`}
                  disabled={i === sortedGroups.length - 1}
                  onClick={() => void saveGroups(moveGroup(groups, g.id, 1))}
                >
                  ↓
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="add-button" onClick={() => setEditingGroup('new')}>
            + Nowa grupa
          </button>
        </section>
      )}

      {editing && (
        <EditCategorySheet
          category={editing}
          categories={categories}
          groups={groups}
          onClose={() => setEditing(null)}
          onSave={async (c) => {
            await saveCategories([c])
            setEditing(null)
          }}
        />
      )}

      {editingGroup && (
        <EditGroupSheet
          group={editingGroup === 'new' ? null : editingGroup}
          groups={groups}
          categoryCount={editingGroup === 'new' ? 0 : countIn(editingGroup.id)}
          onClose={() => setEditingGroup(null)}
          onSave={async (input) => {
            await run(() => repository.saveGroup(input))
            setEditingGroup(null)
          }}
          onDelete={async (id, moveTo) => {
            await run(() => repository.deleteGroup(id, moveTo))
            setEditingGroup(null)
          }}
        />
      )}
    </section>
  )
}
