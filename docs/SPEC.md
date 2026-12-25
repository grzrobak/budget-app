# Budżet domowy – specyfikacja v2

Dokument nie zawiera imion, nazw pozycji ani kwot z prawdziwego budżetu, więc można go dodać do repozytorium jako `docs/SPEC.md`.

## Cel aplikacji

Aplikacja ma zastąpić roczny arkusz planu budżetu jednej osoby. Nie kopiuje arkusza. Odpowiada na cztery pytania:
1. **Jak stoję w tym miesiącu?** Ile zostanie po opłatach, czy zachowam bezpieczny zapas, co mam jeszcze zapłacić ręcznie.
2. **Co jest wyższe niż zwykle?** Odchylenia grup i pozycji od ich zwykłego poziomu.
3. **Czy osiągnę cele na koniec roku?** Nadpłata kredytu, stan oszczędności.
4. **Jak szybko zaplanować kolejny rok?** Bez kopiowania arkusza i usuwania wierszy.

Zakres: jedna osoba, kilka urządzeń (telefon i komputer). Dane lokalne (IndexedDB) z synchronizacją przez Google Drive użytkownika (patrz „Synchronizacja”). Bez współdzielenia z innymi osobami. Warstwa repozytorium musi pozwolić później zmienić backend synchronizacji (np. Firebase/Supabase przy wielu użytkownikach).

Plan nie obejmuje wszystkiego. Drobne, niecykliczne wydatki (ubrania, więcej paliwa) pokrywa **nadwyżka**, a jej minimalny poziom to **bezpieczny zapas**, ustawienie użytkownika (domyślnie 2 500 zł). Tych wydatków się nie wpisuje.

## Pojęcia i model danych

- **Group**: grupa do prezentacji (nazwa, kolejność, kolor). Domyślnie 7 grup wydatków: Kredyt i raty, Dom i media, Dzieci, Zdrowie i ubezpieczenia, Samochód, Codzienne i inne, Działalność. Oprócz nich jest sekcja „Oszczędności i nadpłaty”. Mało grup to celowa decyzja.
- **Category** (pozycja): `name`, `kind` (`expense` | `income`), `groupId`, `accounting` (`regular` | `savings` | `business`, steruje tylko obliczeniami), `defaultAmount`, `method` (`standing_order` | `manual`), `variable` (bool: kwota zmienna, w planie to szacunek), `includeInBalance` (przychody), `archived`.
- **PlanRule** (reguła powtarzania pozycji): `categoryId`, `amount`, `frequency` (`monthly` | `months` | `once`), `months[]` (dla `months`), `from` (rok-miesiąc), `to` (rok-miesiąc lub null; np. ostatnia rata). Z reguł generuje się plan roku.
- **Entry** (wpis pozycji w miesiącu): `categoryId`, `year`, `month`, `planned` (kwota z planu, ustalana przy planowaniu roku i niezmieniana w trakcie roku), `amount` (kwota bieżąca/rzeczywista), `paid`, `method`, `note`, `includeInBalance` (nadpisanie dla przychodu, null = z kategorii). Plan i rzeczywistość są osobno, żeby dało się je porównać.
- **MonthBudget**: kwota „budżet na życie” na miesiąc.
- **Settings**: `safetyBuffer` (bezpieczny zapas miesięcznej nadwyżki).
- **Account** (saldo): `name`, `type` (`loan` | `savings` | `other`), `flows[]`. Każdy przepływ to `{categoryId, factor}`, np. nadpłata kredytu ×(−1) do salda kredytu albo wpłata na oszczędności ×(+1) do salda oszczędności. Do tego `monthlyDelta`: stała zmiana miesięczna, np. około −1 000 zł kapitału z raty kredytu.
- **Snapshot**: `accountId`, `year`, `month`, `value`. Rzeczywisty stan z banku wpisany ręcznie.
- **Withdrawal** (wydatek z oszczędności): `accountId`, `year`, `month`, `amount`, `note`. To zwykle duże wydatki: wyjazd, meble, remont. Zmniejsza saldo oszczędności i **nie** wpływa na „Zostaje” miesiąca.
- **Goal**: `year`, `type` (`contributions`: suma wpisów pozycji w roku, np. nadpłata; `balance`: stan salda na 31.12), `categoryId` albo `accountId`, `target`.

## Obliczenia

- Koszty = suma wydatków (`amount`).
- Koszty bez oszczędzania = wydatki z `accounting = regular`.
- Dochód = przychody wliczane − wydatki `business`.
- Zostaje = przychody wliczane − Koszty.
- Nadwyżka = Zostaje − budżet na życie. Porównywana z `safetyBuffer`: zapas zachowany albo brakuje X.
- **Saldo konta w miesiącu**: jeśli jest Snapshot, to jego wartość. W przeciwnym razie saldo poprzedniego miesiąca + `monthlyDelta` + Σ(`amount` × `factor` przepływów) − wypłaty z oszczędności. Snapshot nadpisuje prognozę, a kolejne miesiące liczą się od niego. Tak samo działa ręczne nadpisanie formuły w arkuszu.
- **Cel**: `contributions` to suma bieżących kwot całego roku (także poprawionych w przyszłych miesiącach) wobec celu. `balance` to prognozowane saldo na grudzień wobec celu.
- **„Zwykle”**: średnia z 12 poprzednich miesięcy (grupa lub pozycja). **Odchylenie**: wartość > 1,3 × zwykle i różnica ≥ 300 zł. Dla pozycji zmiennych podawaj też zakres min–max z 12 miesięcy.
- **Maksymalna kwota celu**: największa kwota wpisu celu w miesiącu, przy której nadwyżka ≥ zapas.

## Ekrany

### Zasada układu
Trzy zakładki: **Miesiąc**, **Rok**, **Cele**. Każda odpowiada na jedno pytanie. Narzędzia (plan roku, kategorie, import, kopia zapasowa, ustawienia) są pod ikoną w nagłówku. Kwoty bez groszy, grosze tylko w edycji.

### Miesiąc (telefon, ekran główny)
1. Nawigacja miesiącami.
2. Jedna liczba: **nadwyżka**, pod nią „zapas zachowany” albo ile brakuje. Składniki (przychody, wydatki, budżet na życie) są zwinięte w „Skąd ta kwota”.
3. Przełącznik **Do zapłaty (N) / Wszystko**.
   - „Do zapłaty”: niezapłacone wydatki z kwotą. Odhaczenie usuwa wiersz z listy i pokazuje „Cofnij”. Niezapłacone zlecenia stałe to jeden wiersz „Odhacz wszystkie”.
   - „Wszystko”: przychody i grupy, domyślnie zwinięte, z sumą, liczbą zapłaconych i ostrzeżeniem „X więcej niż zwykle”. Pozycje z kwotą 0 są schowane pod „Zakończone (0 zł)”.
4. **Zapłacone musi być widoczne od razu**: pełne zielone kółko z ptaszkiem, zielone tło wiersza i podpis „zapłacone”, a nie sam kolor. Odhaczenie nie przestawia wierszy.
5. **Zmiana kwoty w wierszu**: dotknięcie kwoty, wpisanie, „Zapisz”. Zmienia się **tylko ten miesiąc**. Potem można wybrać „Zmień też kolejne” (późniejsze niezapłacone wpisy tego roku; zakończone, czyli 0, zostają) albo „Cofnij”.
6. Dotknięcie nazwy otwiera panel szczegółów. „Dodaj pozycję od tego miesiąca” jest pod listą „Wszystko”.

### Koniec wpłat
Kwota 0 albo brak wpisu zwykle oznacza koniec wpłat. Wyjątkiem są wydatki sezonowe: w poprzednim roku w tych samych miesiącach też nic nie było.

### Panel edycji kwoty (bottom sheet)
- **Musi działać z otwartą klawiaturą.** „Anuluj” i „Zapisz” są w nagłówku panelu, nigdy na dole. Wszystko istotne mieści się nad klawiaturą (ok. 300 px). Szybkie kwoty są w jednym rzędzie przewijanym poziomo. W PWA: `interactive-widget=resizes-content` w meta viewport i testy na prawdziwym telefonie.
- Pole kwoty (`inputmode="decimal"`), szybkie kwoty (plan, ostatnie miesiące, średnia, a dla celów „Maks.” przy zachowanym zapasie), „Zapłacone”.
- Skutek na żywo: nadwyżka miesiąca ze stanem zapasu, a dla pozycji celu postęp celu.
- Mniejsza kwota celu niż w planie: wybór „Tylko ten miesiąc / Dołóż w następnym miesiącu / Rozłóż na resztę roku (lub na kolejny rok)”. Domyślnie zmienia się tylko ten miesiąc; przeniesienie różnicy to świadomy wybór. Wybór zmienia `amount` przyszłych wpisów, ale nie `planned`.

### Rok
Na telefonie: nadwyżka roku i 12 wierszy z nadwyżką miesiąca; dotknięcie otwiera miesiąc. Poniżej zwinięte „Nietypowe koszty”. Na szerokim ekranie:
- Karty: przychody, wydatki, zostaje, nadwyżka (z liczbą miesięcy poniżej zapasu).
- Karty celów i sald: postęp, prognoza na 31.12, mini-wykres salda. Dla oszczędności: wpłaty i wypłaty w roku.
- Tabela: grupy × 12 miesięcy + suma + poprzedni rok. Odchylenia podświetlone, bieżący miesiąc wyróżniony. Wiersze stopki: przychody, zostaje, nadwyżka. Kliknięcie grupy rozwija pozycje z planem i rzeczywistością. Kliknięcie komórki otwiera panel edycji, także dla przyszłych miesięcy.
- Lista „Co było nietypowe”: automatyczne odchylenia z notatkami wpisów, bez oszczędności i nadpłat (to świadome decyzje).

### Cele (cele roku, salda i oszczędności)
- Cele roku: postęp i jedno zdanie, czy cel będzie osiągnięty, albo ile zabraknie.
- Konto pokazuje tylko: kwotę, z którego stanu z banku pochodzi, i prognozę na koniec roku. Bez danych do prognozy zamiast niej jest „Uzupełnij, żeby zobaczyć prognozę” (prognoza równa ostatniemu stanowi byłaby myląca).
- „Wpisz stan z banku” (Snapshot): kwota i miesiąc, z różnicą względem prognozy.
- „Dodaj wydatek z oszczędności” (Withdrawal): kwota, na co, miesiąc. Listy stanów i wydatków roku są zwinięte.
- Ustawienia prognozy jako pytania, bez znaków i mnożników. Kredyt: „Ile kapitału spłacasz w racie?” i „Która pozycja to nadpłata?”. Oszczędności: „Która pozycja to wpłata?”. Znak wynika z rodzaju konta.
- Każdy formularz to osobny widok panelu, „Anuluj” i „Zapisz” w nagłówku.

### Plan nowego roku (kreator)
1. **Do decyzji**: tylko pozycje wymagające decyzji. Rata bez daty końca – ustaw ostatnią ratę. Wydatki powtarzające się w tych samych miesiącach (rozpoznane z notatek i historii) – zaplanuj. Zmiana kwoty w ostatnich miesiącach – wybierz nową.
   Pozycje zakończone (minęła data `to`, kwota 0 albo brak wpłat na końcu roku) są pomijane automatycznie i widoczne na zwiniętej liście „Zakończone”, z której można je przywrócić.
2. **Nowe pozycje**: formularz (nazwa, grupa, kwota, częstotliwość: co miesiąc z od–do / wybrane miesiące / jednorazowo, zlecenie, kwota zmienna).
3. **Przechodzą bez zmian**: grupy z liczbą pozycji i sumą, z możliwością rozwinięcia i poprawy.
4. **Cele i ustawienia**: cel nadpłaty w roku, docelowy stan oszczędności, budżet na życie, bezpieczny zapas.
5. **Prognoza miesiąca**: przychody, wydatki stałe, cele, budżet, nadwyżka. Zapas zachowany albo ostrzeżenie, ile go brakuje, oraz ile zostaje ponad zapas (np. „możesz podnieść nadpłatę do X rocznie”).
6. „Utwórz plan”: generuje Entry (`planned` = `amount`) z reguł.

## Synchronizacja

- Logowanie Google (Google Identity Services, token flow w przeglądarce, bez backendu). Ten sam projekt Google Cloud co import arkusza. Zakres `drive.appdata` (sync) oraz `drive.file` (tylko import arkusza).
- Dane: jeden plik JSON w `appDataFolder` na Dysku użytkownika, zawierający wszystkie rekordy.
- Local-first: aplikacja zawsze pracuje na IndexedDB i działa offline. Sync uruchamia się przy starcie, po zmianach (debounce ok. 3 s), przy powrocie do karty lub aplikacji (`visibilitychange`) i ręcznie przyciskiem.
- Scalanie per rekord po `updatedAt` (nowszy wygrywa). Usunięcia jako „nagrobki” (`deletedAt`), czyszczone po 90 dniach. Zapis pliku warunkowy, po wersji lub ETag pliku. Gdy plik zmienił się w międzyczasie: pobierz, scal, zapisz ponownie.
- Widoczny stan: „zsynchronizowano o 12:58” / „zmiany czekają na wysłanie” / „offline” / „zaloguj ponownie”.
- Kopia zapasowa JSON (eksport/import) zostaje niezależnie od synchronizacji.

## Zasady

- UI po polsku, kwoty w groszach (integer), format „1 234 zł” (grosze tylko w edycji).
- Pola dotykowe ≥ 44 px. Przyciski akcji w panelach na telefonie u góry.
- Repozytorium jest publiczne: żadnych imion, nazw pozycji z prawdziwego budżetu ani kwot w kodzie, testach i dokumentacji.
- Import z arkusza to narzędzie migracyjne (moduł `legacy-sheet`), reszta aplikacji od niego nie zależy.
