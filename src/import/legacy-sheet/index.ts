/**
 * Import z arkusza (format własny) – narzędzie migracyjne dla jednego, konkretnego pliku xlsx
 * (dotychczasowy arkusz właściciela). Nie jest ścieżką startową dla nowych użytkowników.
 *
 * Granica modułu: reszta aplikacji nie importuje niczego z tego katalogu; jedyny punkt wejścia
 * to dynamiczny `import()` tego pliku w ekranie Ustawień (pilnuje tego src/architecture.test.ts).
 * Moduł korzysta z domeny i warstwy danych (`BudgetRepository`), nie odwrotnie.
 */
export { default } from './LegacySheetImportScreen'
