/** Zakres Dysku dla synchronizacji: tylko ukryty folder aplikacji (appDataFolder). */
export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'

const GIS_SRC = 'https://accounts.google.com/gsi/client'
const TOKEN_KEY = 'budget-app:googleToken'

export interface GoogleToken {
  accessToken: string
  /** Czas wygaśnięcia (ms), z zapasem 60 s na zegar przeglądarki. */
  expiresAt: number
}

interface TokenResponse {
  access_token?: string
  expires_in?: number | string
  error?: string
  error_description?: string
}

export interface GoogleTokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void
}

interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string
    scope: string
    callback: (response: TokenResponse) => void
    error_callback?: (error: { type: string; message?: string }) => void
  }): GoogleTokenClient
}

interface GoogleAccounts {
  accounts?: { oauth2?: GoogleOAuth2 }
}

declare global {
  interface Window {
    google?: GoogleAccounts
  }
}

let loader: Promise<GoogleOAuth2> | null = null

/** Ładuje skrypt Google Identity Services (raz) i zwraca API logowania. */
export function loadGoogleOAuth(): Promise<GoogleOAuth2> {
  if (typeof document === 'undefined') return Promise.reject(new Error('Logowanie Google działa tylko w przeglądarce.'))
  if (loader) return loader
  loader = new Promise((resolve, reject) => {
    const existing = window.google?.accounts?.oauth2
    if (existing) {
      resolve(existing)
      return
    }
    const script = document.createElement('script')
    script.src = GIS_SRC
    script.async = true
    script.defer = true
    script.onload = () => {
      const oauth2 = window.google?.accounts?.oauth2
      if (oauth2) resolve(oauth2)
      else {
        loader = null
        reject(new Error('Skrypt Google nie udostępnił logowania.'))
      }
    }
    script.onerror = () => {
      loader = null
      reject(new Error('Nie udało się pobrać skryptu Google.'))
    }
    document.head.appendChild(script)
  })
  return loader
}

/**
 * Prosi o token dostępu (token flow w przeglądarce, bez backendu).
 * `prompt: ''` pokazuje zgodę tylko, gdy trzeba – wywołuj z gestu użytkownika.
 */
export async function requestGoogleToken(clientId: string, scope: string): Promise<GoogleToken> {
  const oauth2 = await loadGoogleOAuth()
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description ?? response.error ?? 'Nie udało się zalogować do Google.'))
          return
        }
        const ttl = Math.max(60, Number(response.expires_in ?? 3600) - 60)
        resolve({ accessToken: response.access_token, expiresAt: Date.now() + ttl * 1000 })
      },
      error_callback: (error) => reject(new Error(error.message ?? `Błąd logowania Google: ${error.type}`)),
    })
    client.requestAccessToken({ prompt: '' })
  })
}

/** Token z tej sesji przeglądarki (po przeładowaniu strony nie trzeba logować się ponownie). */
export function loadGoogleToken(): GoogleToken | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(TOKEN_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as GoogleToken
    return typeof parsed.accessToken === 'string' && typeof parsed.expiresAt === 'number' ? parsed : null
  } catch {
    return null
  }
}

export function storeGoogleToken(token: GoogleToken): void {
  try {
    globalThis.sessionStorage?.setItem(TOKEN_KEY, JSON.stringify(token))
  } catch {
    // Brak sessionStorage – token zostaje tylko w pamięci wywołującego.
  }
}

export function clearGoogleToken(): void {
  try {
    globalThis.sessionStorage?.removeItem(TOKEN_KEY)
  } catch {
    // ignore
  }
}
