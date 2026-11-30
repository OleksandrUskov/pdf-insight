/** The brief requires telling the user that the content goes to an AI API, before it is sent. */
export function PrivacyNotice() {
  return (
    <p className="privacy-notice">
      Plik PDF nie opuszcza Twojej przeglądarki. Do analizy wysyłamy tylko odczytany z niego tekst,
      a strony zeskanowane, bez tekstu, jako obrazy do odczytu (OCR). Przez nasz serwer
      pośredniczący trafiają one do API sztucznej inteligencji Google Gemini (tekst, gdy Gemini jest
      niedostępne, do Cloudflare Workers AI). Wynik zapisujemy tylko w tej przeglądarce, w historii,
      którą możesz wyczyścić. Nie wgrywaj dokumentów poufnych ani zawierających dane osobowe.
    </p>
  )
}
