/** Klucz porównania nazw: bez wielkości liter, bez spacji na brzegach i wielokrotnych spacji. */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl')
}
