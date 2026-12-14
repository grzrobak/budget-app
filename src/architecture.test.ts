import { describe, expect, it } from 'vitest'

// Źródła wszystkich plików aplikacji (bez testów modułu – one mogą importować, co chcą).
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const LEGACY = '/src/import/legacy-sheet/'
const outside = Object.entries(sources).filter(([path]) => !path.startsWith(LEGACY))

/** Wszystkie specyfikatory importów w pliku: statyczne, re-eksporty i dynamiczne import(). */
function imports(source: string): { spec: string; dynamic: boolean }[] {
  const result: { spec: string; dynamic: boolean }[] = []
  for (const m of source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/g)) result.push({ spec: m[1]!, dynamic: false })
  for (const m of source.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) result.push({ spec: m[1]!, dynamic: false })
  for (const m of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) result.push({ spec: m[1]!, dynamic: true })
  return result
}

describe('granice modułów', () => {
  it('reszta aplikacji nie zależy od importu z arkusza (poza leniwym wejściem z Ustawień)', () => {
    const offenders = outside.flatMap(([path, src]) =>
      imports(src)
        .filter(({ spec }) => spec.includes('legacy-sheet'))
        .filter(
          ({ spec, dynamic }) =>
            !(path === '/src/ui/settings/SettingsScreen.tsx' && dynamic && /\/import\/legacy-sheet$/.test(spec)),
        )
        .map(({ spec }) => `${path} → ${spec}`),
    )
    expect(offenders).toEqual([])
  })

  it('SheetJS (xlsx) jest używany wyłącznie w module importu z arkusza', () => {
    const offenders = outside.filter(([, src]) => imports(src).some(({ spec }) => spec === 'xlsx')).map(([p]) => p)
    expect(offenders).toEqual([])
  })

  it('test widzi pliki aplikacji', () => {
    expect(Object.keys(sources)).toContain('/src/import/legacy-sheet/index.ts')
    expect(Object.keys(sources)).toContain('/src/App.tsx')
  })
})
