/** The brief requires telling the user that the content goes to an AI API, before it is sent. */
export function PrivacyNotice() {
  return (
    <p className="privacy-notice">
      Plik PDF nie opuszcza Twojej przeglądarki. Do analizy wysyłamy tylko odczytany z niego tekst:
      przez nasz serwer pośredniczący trafia on do API sztucznej inteligencji Google Gemini (gdy
      jest niedostępne — Cloudflare Workers AI). Wynik zapisujemy tylko w tej przeglądarce, w
      historii, którą możesz wyczyścić. Nie wgrywaj dokumentów poufnych ani zawierających dane
      osobowe.
    </p>
  )
}
