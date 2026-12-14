# Budżet

PWA do planowania rocznego budżetu domowego: React + TypeScript + Vite, dane w IndexedDB (Dexie), bez backendu. UI po polsku.

## Uruchomienie

```bash
npm install
npm run dev      # serwer deweloperski
npm test         # testy (Vitest)
npm run build    # typecheck + build produkcyjny
```

Specyfikacja: [`docs/SPEC.md`](docs/SPEC.md).

## Synchronizacja z Google Drive (opcjonalna)

Dane są zawsze lokalne; synchronizacja kopiuje je do **ukrytego folderu aplikacji** (`appDataFolder`) na Dysku Google użytkownika. Bez backendu – przeglądarka dostaje token dostępu przez Google Identity Services.

1. W [Google Cloud Console](https://console.cloud.google.com/) utwórz projekt i włącz **Google Drive API**.
2. Skonfiguruj ekran zgody OAuth (typ: zewnętrzny) i dodaj zakres `https://www.googleapis.com/auth/drive.appdata`.
3. Utwórz **OAuth client ID** typu „Web application” i dodaj do „Authorized JavaScript origins” adresy:
   - `http://localhost:5173` (dev),
   - adres wdrożenia, np. `https://<użytkownik>.github.io`.
4. Skopiuj `.env.example` jako `.env.local` i wpisz identyfikator klienta:
   ```
   VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
   ```

Identyfikator klienta nie jest sekretem (trafia do zbudowanej aplikacji). Sekretów OAuth nie używamy – token flow w przeglądarce ich nie potrzebuje. Pliki `.env*` poza `.env.example` są ignorowane przez git.

Po restarcie aplikacji: **Ustawienia → Synchronizacja → Połącz z Google Drive**. Pierwsze logowanie na drugim urządzeniu pobiera całość, a gdy oba urządzenia mają dane – scala je i pokazuje podsumowanie.

## Import z arkusza

Jednorazowa migracja z dotychczasowego arkusza xlsx (własny układ) jest w **Ustawieniach**. Plik jest czytany wyłącznie w przeglądarce; SheetJS ładuje się tylko przy otwarciu importu.
