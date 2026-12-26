# Budżet – PWA do planowania rocznego budżetu domowego

> **Nadrzędna specyfikacja:** `docs/SPEC.md` (specyfikacja v2) jest nadrzędna wobec ustaleń w tym pliku i wcześniejszej dokumentacji – przy sprzeczności obowiązuje `docs/SPEC.md`.

Proof of concept aplikacji, która ma zastąpić arkusz kalkulacyjny właściciela. Na tym etapie **odwzorowujemy dokładnie to, co robi arkusz – bez nowych funkcji**.

## Stos
- Vite + React + TypeScript
- vite-plugin-pwa (manifest, service worker, działanie offline, instalowalność)
- Dexie (IndexedDB) – dane wyłącznie lokalnie w przeglądarce, **bez backendu**
- Vitest do testów logiki
- UI po polsku; kwoty w PLN w formacie „1 234,56 zł” (`formatPLN` w `src/domain/money.ts`)
- Kwoty przechowujemy jako **liczby całkowite w groszach** (typ `Grosze`)
- Mobile-first, ale widok roku ma wygodnie działać na komputerze
- Deploy na GitHub Pages przez GitHub Actions (`.github/workflows/deploy.yml`), `base: /budget-app/`

## Polecenia
- `npm run dev` – serwer deweloperski
- `npm test` – testy (Vitest), `npm run test:watch` – tryb watch
- `npm run build` – typecheck + build produkcyjny do `dist/`
- `npm run preview` – podgląd builda (z service workerem)
- `npm run generate-icons` – generuje ikony PWA z `public/favicon.svg`

## Struktura
- `src/domain/` – czysta logika (obliczenia, formatowanie), bez zależności od Reacta i Dexie; każda funkcja pokryta testami (`*.test.ts` obok pliku)
  - `types.ts` – model: `Category` (unia po `kind`: expense/income/tracker), `Group`, `Entry`, `MonthBudget`
  - `groups.ts` – grupy prezentacji wydatków: domyślne grupy i ogólne reguły dopasowania nazw (`DEFAULT_GROUPS`: dokładnie / początek / słowo; nieznane → „Inne”), migracja kategorii v1 (`migrateCategory`), sekcje list (`groupIntoSections`: Przychody, grupy wg `order`, Salda), kolejność grup
  - `summary.ts` – `monthSummary`, `yearSummary`, `paidProgress`
  - `yearPlan.ts` – kreator planu roku: wykrywanie przypadków do decyzji (zakończone raty, pozycje bez kwot, raty bez daty końca, sezonowość, zmiana kwoty), generowanie wpisów z `PlanRule`, prognoza miesiąca i ocena bezpiecznego zapasu
  - `categoryOrder.ts` – przesuwanie kategorii w obrębie grupy; `names.ts` – `nameKey`, `categoryNameError` (nazwa unikalna w obrębie rodzaju)
  - `yearGrid.ts` – tabela ekranu „Rok” (widoczne: kategorie z wpisem w tym roku, także zarchiwizowane, oraz niezarchiwizowane w roku bieżącym i przyszłych; puste grupy pomijane): kategorie w grupach × 12 miesięcy + suma roczna (dla sald bez sumy)
  - `monthGroups.ts` – lista „Wszystko” ekranu Miesiąc (grupy, stan opłacenia, odchylenia) i `laterEntriesToChange` („Zmień też kolejne”)
  - `monthView.ts` – logika ekranu „Miesiąc”: sekcje (najpierw niezapłacone), salda, kategorie do dodania, przełączanie „zapłacone”, „Odhacz zlecenia”, dziedziczenie sposobu płatności
- `src/data/` – dostęp do danych. `repository.ts` to interfejs `BudgetRepository`; `dexie/` to implementacja na IndexedDB. **UI importuje wyłącznie `repository` z `src/data` i nigdy nie woła Dexie bezpośrednio** (później dojdzie synchronizacja z chmurą).
  - Każdy rekord ma trwałe `id` (UUID nadawany przez aplikację) i `updatedAt` (ms) ustawiane przez repozytorium.
  - `Entry` jest unikalny po (categoryId, year, month), `MonthBudget` po (year, month) – zapis przez upsert.
  - Zmiana schematu = nowa `version()` w `src/data/dexie/db.ts`, nigdy edycja istniejącej. v2: tabela `groups`, migracja `group` → `accounting` + `groupId` wg mapowania (test: `dexie/migration.test.ts`); nowa baza dostaje domyślne grupy (`populate`).
  - `deleteGroup(id, moveTo)` przenosi kategorie usuwanej grupy (także zarchiwizowane) w jednej transakcji.
  - Usuwanie wpisu nie pyta o potwierdzenie – UI pokazuje powiadomienie z „Cofnij” (`restoreEntry` przywraca ten sam id).
  - Kopia zapasowa: `exportAll()` → `BackupData` (format `budget-app-backup` v2 z `groups`; kopie v1 są przy wczytaniu migrowane jak baza), pobierana przez `downloadBackup()` (`src/ui/backupActions.ts`) jako `budzet-RRRR-MM-DD-GGMM.backup.json`; przywracanie: `parseBackup()` (`src/data/backup.ts`, walidacja) → `importAll()` – zastępuje wszystko w jednej transakcji. Data ostatniej kopii w `localStorage` (ustawienie urządzenia); po ponad 30 dniach przypomnienie na ekranie „Miesiąc”.
  - `createYearPlan()` – plan nowego roku (kategorie, wpisy, budżety) w jednej transakcji.
  - Przy starcie `navigator.storage.persist()` (`src/ui/storage.ts`).
- `src/import/legacy-sheet/` – „Import z arkusza (format własny)”, w Ustawieniach. **To narzędzie migracyjne dla jednego, konkretnego pliku** (dotychczasowy arkusz właściciela, z jego układem wierszy, etykiet i formuł), a nie ogólny import xlsx ani ścieżka startowa produktu. Nie rozbudowujemy go pod inne układy arkuszy.
  - **Granica modułu:** reszta aplikacji nic z niego nie importuje; jedyne wejście to leniwy `import('../../import/legacy-sheet')` w `src/App.tsx` (Narzędzia → Import z arkusza). SheetJS (`xlsx`) wolno używać tylko tutaj. Pilnuje tego `src/architecture.test.ts`. Moduł może zależeć od `src/domain`, `src/data` i wspólnych drobiazgów z `src/ui` – nigdy odwrotnie.
  - SheetJS z cdn.sheetjs.com, **nie** paczka `xlsx` z rejestru npm. Plik jest czytany wyłącznie w przeglądarce.
  - `index.ts` – punkt wejścia (ekran `LegacySheetImportScreen`)
  - `parseWorkbook.ts` – arkusz → wiersze, budżety i wartości referencyjne; miesiące z dat w D1, F1, H1…, sekcje po etykietach w kolumnie A
  - `formula.ts` – analiza formuły „Zostaje” (SUM, +, −): przychód odejmowany albo spoza SUM → wpis z `includeInBalance = false`
  - notatki przy pustej kwocie nie tworzą wpisu, ale trafiają do raportu „pominięte notatki”
  - `plan.ts` – łączenie arkuszy: kategorie po (rodzaj, nazwa bez wielkości liter), konflikty miesięcy; wydatki dostają rozliczenie (`guessAccounting`) i grupę wg mapowania z `src/domain/groups` (zmienialne w podglądzie; istniejąca kategoria domyślnie zostaje w swojej grupie). Wiersze informacyjne stają się kontami (`Account`): wartość wpisana ręcznie → `Snapshot`, formuła → tylko prognoza do porównania; wiersz „wydane z oszczędności” → `Withdrawal`. Prognozę (typ, `flows`, `monthlyDelta`) ustawia się w podglądzie tymi samymi pytaniami co w zakładce Cele (`src/ui/balances/ForecastQuestions.tsx`); konta już istniejące zachowują ustawienia (`keepAccountSettings`).
  - `archive.ts` – archiwizacja po imporcie: kategoria jest „aktualna”, jeśli jest wierszem (choćby bez kwot) w arkuszu najnowszego importowanego roku → `archived = false`, pozostałe (także spoza pliku) → `archived = true`; kategorie z wpisami po tym roku nie są archiwizowane. W podglądzie listy „do zarchiwizowania / do przywrócenia” z „Archiwizuj nieużywane” i odznaczaniem pozycji.
  - `apply.ts` – zapis przez `BudgetRepository` w jednym z dwóch trybów (+ wybrana archiwizacja); `validate.ts` – porównanie `monthSummary` z wartościami z arkusza
    - „Zastąp dane z importowanych miesięcy” (domyślny): potwierdzenie z liczbą danych do usunięcia → pobranie kopii zapasowej JSON (`exportAll`) → `replaceMonths` w jednej transakcji usuwa wpisy i budżety ze wszystkich miesięcy wybranych arkuszy i zapisuje import. Istniejące kategorie są łączone po nazwie i **nie są zmieniane**; nowe dostają ustawienia z podglądu.
    - „Dodaj do istniejących”: upsert; ręczne wpisy zostają (walidacja może pokazać różnice), dopasowane kategorie dostają ustawienia z podglądu.
  - `testing/fakeWorkbook.ts` – **zmyślony** skoroszyt do testów
- `src/ui/` – ekrany (React): „Miesiąc” (główny, `month/`), „Rok” (`year/` – tabela jak w arkuszu: edycja w komórce, Enter zapisuje, Tab przechodzi dalej, puste pole usuwa wpis; walidacja synchroniczna, zapis w tle, żeby nie gubić szybko wpisywanych znaków), „Kategorie” (`categories/` – nazwa, grupa, kwota domyślna, wliczanie do bilansu, kolejność ↑↓, archiwizacja), „Ustawienia” (`settings/` – kopia zapasowa i narzędzia, np. import z arkusza). Nawigacja na dole ekranu (`App.tsx`): Miesiąc, Rok, Cele; narzędzia pod ikoną w nagłówku. Zmiana kwoty zawsze dotyczy jednego miesiąca, chyba że użytkownik wybierze inaczej. „Nowy rok” to panel na ekranie „Rok” (`year/NewYearPanel.tsx`)
  - `month/useYearData.ts` – dane roku z repozytorium; zapisy od razu aktualizują stan, więc podsumowania przeliczają się natychmiast
- `public/` – ikony i statyczne zasoby PWA

## Kierunek produktu
- Na start nowy użytkownik dostanie **kreator planu roku z szablonem kategorii** (jeszcze niezaimplementowany; „Nowy rok” tworzy plan tylko z istniejących kategorii). To docelowa ścieżka rozpoczęcia pracy z aplikacją.
- Import z arkusza (`src/import/legacy-sheet`) służy tylko do jednorazowej migracji danych właściciela; nowe funkcje nie mogą od niego zależeć ani zakładać, że dane pochodzą z arkusza.

## Dziedzina (jak działa arkusz)
- Jeden arkusz = jeden rok. Wiersze to pozycje (kategorie), kolumny to miesiące.
- Każda pozycja ma domyślną, planowaną kwotę (kolumna B). Dla każdego miesiąca są dwie wartości: **kwota** i **status/notatka**.
- Na początku roku wpisywany jest plan na wszystkie miesiące, potem co miesiąc odhacza się, co zapłacone, i poprawia kwoty na rzeczywiste.
- Status:
  - „zlecenie” – zapłacone zleceniem stałym,
  - „x” – zapłacone ręcznie,
  - puste – jeszcze niezapłacone,
  - inny tekst – notatka (np. „wakacje”, „przegląd auta”).
- Kwoty ujemne to zwroty i są poprawne.
- Pozycje **wydatków** mają **rozliczenie** (`ExpenseCategory.accounting` – steruje wyłącznie obliczeniami):
  - **zwykłe** (domowe),
  - **oszczędności** (np. lokata, nadpłata kredytu) – liczą się do Kosztów, ale nie do „Kosztów bez oszczędzania”,
  - **działalność** (np. biuro rachunkowe, koszty firmy) – koszty firmy.
- Niezależnie od rozliczenia każdy wydatek należy do edytowalnej **grupy prezentacji** (`groupId` → `Group`: nazwa, kolor, kolejność), np. „Dom i media”, „Samochód”. Grupy porządkują listy (Miesiąc, Rok – z sumą każdej grupy) i nie wpływają na obliczenia. Przychody i salda mają stałe sekcje.
- Pozycje **przychodów** (pensje, 800+, dodatki). Każdy przychód ma flagę, czy wlicza się do bilansu; pojedynczy wpis może ją nadpisać (`Entry.includeInBalance`, `null` = jak w kategorii).
- Dla każdego miesiąca jest **budżet** – kwota na bieżące życie, niewypisana w pozycjach.

### Podsumowania miesiąca
- **Koszty** = suma wszystkich wydatków
- **Koszty bez oszczędzania** = suma wydatków z grupy „zwykłe”
- **Dochód** = przychody wliczane − wydatki z grupy „działalność”
- **Zostaje** = przychody wliczane − Koszty
- **Nadwyżka** = Zostaje − budżet

### Trackery (wiersze informacyjne)
Pod podsumowaniami arkusz ma wiersze informacyjne: np. saldo kredytu, stan oszczędności, zadłużenie karty, oszczędności emerytalne. Każdy ma wartość i notatkę na każdy miesiąc i **nie wpływa na podsumowania**.

### Widoczność kategorii
- Miesiąc: tylko kategorie z wpisem w danym miesiącu.
- Rok: kategorie z wpisem w tym roku (zarchiwizowane bez wyróżnienia – to historia) + niezarchiwizowane, jeśli rok bieżący lub przyszły.
- „Dodaj pozycję”, „Nowy rok”, domyślna lista w Kategoriach: tylko niezarchiwizowane (w Kategoriach przełącznik „Pokaż zarchiwizowane” z „Przywróć”).
- Grupa bez widocznych kategorii nie pokazuje się w danym widoku.

## Zasady
- **Repozytorium jest publiczne** (GitHub, strona na GitHub Pages). W kodzie, testach, fixture'ach, komunikatach commitów i dokumentacji nie ma żadnych imion, nazw pozycji ani notatek z arkusza właściciela ani kwot z jego danych. Przykłady i dane testowe są zmyślone; reguły dopasowania (np. domyślne grupy w `src/domain/groups.ts`) używają wyłącznie ogólnych słów. Konkretne pozycje właściciela przypisuje się ręcznie w aplikacji (podgląd importu, ekran Kategorie).
- **Prawdziwych danych finansowych nigdy nie commitujemy.** `.gitignore` wyklucza `*.xlsx`, `*.xls`, `*.csv` i `*.backup.json`. Nie czytaj, nie kopiuj ani nie cytuj zawartości plików z prawdziwymi danymi (np. arkusza w katalogu projektu) do kodu, testów, fixture'ów, commitów ani do zewnętrznych usług.
- W testach używamy wyłącznie zmyślonych danych.
- Logika obliczeń to czyste funkcje TypeScript w `src/domain`, oddzielone od UI i pokryte testami.
- Nie dodajemy funkcji, których arkusz nie ma, dopóki właściciel o to nie poprosi.
