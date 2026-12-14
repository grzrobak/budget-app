/** Klucz porównania nazw: bez wielkości liter, bez spacji na brzegach i wielokrotnych spacji. */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl')
}

/**
 * Błąd nazwy kategorii albo null. Nazwa musi być niepusta i unikalna w obrębie rodzaju
 * (przychód / wydatek / saldo), bez względu na wielkość liter – tak samo łączy kategorie import.
 */
export function categoryNameError(
  categories: readonly { id: string; kind: string; name: string }[],
  kind: string,
  name: string,
  selfId?: string,
): string | null {
  const key = nameKey(name)
  if (key === '') return 'Podaj nazwę.'
  const clash = categories.find((c) => c.id !== selfId && c.kind === kind && nameKey(c.name) === key)
  return clash ? `Pozycja „${clash.name}” już istnieje.` : null
}
