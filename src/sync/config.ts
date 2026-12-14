/** Identyfikator klienta OAuth Google (ten sam projekt Google Cloud co import arkusza). */
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

/** Czy aplikacja ma skonfigurowane logowanie Google. */
export const hasGoogleConfig = Boolean(GOOGLE_CLIENT_ID)
