const API = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

export interface DriveFile {
  id: string
  name: string
  modifiedTime?: string
  /** ETag wersji pliku – do zapisu warunkowego (If-Match). */
  etag?: string
}

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'DriveError'
  }
}

/** Plik zmienił się między pobraniem a zapisem – trzeba pobrać ponownie i scalić. */
export class DriveConflictError extends DriveError {
  constructor(message = 'Plik synchronizacji zmienił się w międzyczasie.') {
    super(message, 412)
    this.name = 'DriveConflictError'
  }
}

/** Minimalny klient Dysku, którego potrzebuje synchronizacja (w testach podmienialny). */
export interface DriveClient {
  /** Pliki o danej nazwie w appDataFolder (najnowsze pierwsze). */
  list(name: string): Promise<DriveFile[]>
  /** Metadane pliku wraz z ETag. */
  get(id: string): Promise<DriveFile>
  download(id: string): Promise<string>
  create(name: string, content: string): Promise<DriveFile>
  /** Nadpisuje treść warunkowo: gdy plik ma inną wersję niż `etag`, rzuca `DriveConflictError`. */
  update(id: string, content: string, etag?: string): Promise<DriveFile>
}

export interface GoogleDriveOptions {
  /** Zwraca ważny token dostępu (może odświeżyć lub poprosić o logowanie). */
  accessToken: () => Promise<string>
  fetch?: typeof fetch
}

/**
 * Klient Google Drive REST v3 działający w przeglądarce (bez backendu).
 * Plik trzymamy w appDataFolder aplikacji, więc użytkownik go nie widzi w „Moim Dysku”.
 */
export class GoogleDriveClient implements DriveClient {
  private readonly token: () => Promise<string>
  private readonly doFetch: typeof fetch

  constructor(options: GoogleDriveOptions) {
    this.token = options.accessToken
    this.doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const accessToken = await this.token()
    const headers = {
      ...(init.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${accessToken}`,
    }
    const response = await this.doFetch(url, { ...init, headers })
    if (response.status === 412) throw new DriveConflictError()
    if (!response.ok) throw new DriveError(`Google Drive: ${response.status} ${response.statusText}`, response.status)
    return response
  }

  async list(name: string): Promise<DriveFile[]> {
    const params = new URLSearchParams({
      spaces: 'appDataFolder',
      q: `name = '${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed = false`,
      fields: 'files(id,name,modifiedTime)',
      orderBy: 'modifiedTime desc',
    })
    const response = await this.request(`${API}?${params.toString()}`)
    const json = (await response.json()) as { files?: DriveFile[] }
    return json.files ?? []
  }

  async get(id: string): Promise<DriveFile> {
    const response = await this.request(`${API}/${encodeURIComponent(id)}?fields=id,name,modifiedTime`)
    const file = (await response.json()) as DriveFile
    // ETag nagłówka odpowiada tej wersji zasobu.
    return { ...file, etag: response.headers.get('ETag') ?? undefined }
  }

  async download(id: string): Promise<string> {
    const response = await this.request(`${API}/${encodeURIComponent(id)}?alt=media`)
    return response.text()
  }

  async create(name: string, content: string): Promise<DriveFile> {
    const boundary = `budget-app-${Math.random().toString(36).slice(2)}`
    const body = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({ name, parents: ['appDataFolder'] }),
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      content,
      `--${boundary}--`,
      '',
    ].join('\r\n')
    const response = await this.request(`${UPLOAD}?uploadType=multipart&fields=id,name,modifiedTime`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    })
    return (await response.json()) as DriveFile
  }

  async update(id: string, content: string, etag?: string): Promise<DriveFile> {
    const response = await this.request(
      `${UPLOAD}/${encodeURIComponent(id)}?uploadType=media&fields=id,name,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          ...(etag ? { 'If-Match': etag } : {}),
        },
        body: content,
      },
    )
    return (await response.json()) as DriveFile
  }
}
