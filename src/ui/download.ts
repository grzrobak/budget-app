/** Pobiera dane jako plik JSON (bez wysyłania gdziekolwiek – plik powstaje w przeglądarce). */
export function downloadJson(fileName: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Odroczone, żeby przeglądarka zdążyła rozpocząć pobieranie.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Nazwa kopii zapasowej, np. „budzet-2026-12-14-0930.backup.json” (*.backup.json jest w .gitignore). */
export function backupFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `budzet-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.backup.json`
}
