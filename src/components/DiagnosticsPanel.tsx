import { GEMINI_DOWN_PER_DAY } from '../../shared/api'
import type { AnalysisState, Fault } from '../hooks/useDocumentAnalysis'
import { fallbackReasonText } from '../lib/display'

interface FaultOption {
  fault: Fault
  label: string
  /** What the app should do, so whoever runs it can compare that with what happens. */
  expected: string
}

/** The server-side faults change what happens to a real answer of a real model; none invents one. */
const FAULTS: readonly FaultOption[] = [
  {
    fault: 'repairable-json',
    label: 'JSON do naprawy',
    expected:
      'Odpowiedź modelu przychodzi w bloku Markdown z dopiskiem. Serwer naprawia ją w kodzie, bez ponownego pytania modelu.',
  },
  {
    fault: 'invalid-then-valid',
    label: 'Błędna, potem poprawna odpowiedź',
    expected:
      'Pierwsza odpowiedź nie przechodzi walidacji. Serwer pyta model drugi raz, podając listę błędów.',
  },
  {
    fault: 'invalid-twice',
    label: 'Dwie błędne odpowiedzi',
    expected:
      'Obie odpowiedzi nie przechodzą walidacji. Pojawia się komunikat z przyciskiem „Spróbuj ponownie”.',
  },
  {
    fault: 'primary-down',
    label: 'Główny model niedostępny',
    expected:
      'Serwer pomija główny model Gemini i pyta drugi model Gemini, z osobnym limitem. Wynik przychodzi w podobnym czasie.',
  },
  {
    fault: 'gemini-down',
    label: 'Gemini niedostępne',
    expected: `Serwer pomija oba modele Gemini i używa modelu zapasowego Workers AI. Wynik przychodzi wolniej i jest uboższy. Serwer przyjmuje najwyżej ${String(GEMINI_DOWN_PER_DAY)} takich zapytań dziennie, łącznie dla wszystkich: model zapasowy ma mały dzienny limit. Dokument analizowany w częściach zużywa jedno na każdą część i jedno na scalenie.`,
  },
  {
    fault: 'rate-limited',
    label: 'Przekroczony limit zapytań',
    expected: 'Serwer odpowiada kodem 429. Aplikacja prosi o ponowienie za minutę.',
  },
  {
    fault: 'network-error',
    label: 'Brak połączenia',
    expected: 'Zapytanie nie dociera do serwera. Aplikacja prosi o sprawdzenie połączenia.',
  },
  {
    fault: 'timeout',
    label: 'Przekroczony czas odpowiedzi',
    expected: 'Odpowiedź nie przychodzi na czas. Aplikacja proponuje ponowienie.',
  },
]

const PROVIDER_NAMES: Partial<Record<string, string>> = {
  gemini: 'Gemini',
  'workers-ai': 'Workers AI',
}

/** The Worker records its repairs in English, in the JSON; here they are told in Polish. */
const REPAIR_NAMES: Partial<Record<string, string>> = {
  'removed a Markdown code fence': 'usunięto blok Markdown',
  'dropped text around the JSON object': 'usunięto tekst wokół obiektu JSON',
  'removed trailing commas': 'usunięto przecinki przed nawiasem zamykającym',
}

function LastRun({ state }: { state: AnalysisState }) {
  if (state.step === 'error') {
    return (
      <p className="diagnostics__run">
        Ostatni przebieg: błąd <code>{state.problem}</code>.
      </p>
    )
  }
  if (state.step !== 'done' || state.savedAt !== null || !state.result.meta) return null

  const { provider, model, attempts, repairs, durationMs } = state.result.meta
  const seconds = (durationMs / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })
  return (
    <dl className="diagnostics__run facts">
      <div>
        <dt>Model</dt>
        <dd>
          {PROVIDER_NAMES[provider] ?? provider} ({model})
        </dd>
      </div>
      <div>
        <dt>Liczba prób</dt>
        <dd>{attempts}</dd>
      </div>
      <div>
        <dt>Naprawy JSON</dt>
        <dd>
          {repairs.length > 0
            ? repairs.map((repair) => REPAIR_NAMES[repair] ?? repair).join(', ')
            : 'brak'}
        </dd>
      </div>
      <div>
        <dt>Czas po stronie serwera</dt>
        <dd>{seconds} s</dd>
      </div>
      {provider === 'workers-ai' && state.result.meta.fallbackReason && (
        <div>
          <dt>Model zapasowy</dt>
          <dd>{fallbackReasonText(state.result.meta.fallbackReason)}</dd>
        </div>
      )}
      {state.result.meta.parts && (
        <div>
          <dt>Części dokumentu</dt>
          <dd>{state.result.meta.parts}</dd>
        </div>
      )}
    </dl>
  )
}

interface Props {
  state: AnalysisState
  /** Whether a document read in this visit is there to analyse again. */
  canRun: boolean
  busy: boolean
  onRun: (fault: Fault) => void
}

/**
 * A tool for checking the error handling on the live demo: it analyses the document already read
 * once more, with one fault switched on, and shows how the run went.
 */
export function DiagnosticsPanel({ state, canRun, busy, onRun }: Props) {
  return (
    <details className="card diagnostics">
      <summary>Diagnostyka dla sprawdzających: symulacja błędów</summary>
      <p className="card__note">
        Ten panel celowo zostawiono w wersji demo: pozwala sprawdzić obsługę błędów bez odłączania
        internetu.
      </p>
      <p className="card__note">
        Ponownie analizuje wczytany dokument, symulując jeden błąd. Błędy po stronie serwera są
        nakładane na prawdziwą odpowiedź modelu.
      </p>
      {!canRun && (
        <p className="card__note">Najpierw wgraj plik PDF: symulacja korzysta z jego tekstu.</p>
      )}
      <ul className="diagnostics__faults">
        {FAULTS.map((option) => (
          <li key={option.fault}>
            <button
              type="button"
              className="button"
              disabled={!canRun || busy}
              onClick={() => {
                onRun(option.fault)
              }}
            >
              {option.label}
            </button>
            <span className="diagnostics__expected">{option.expected}</span>
          </li>
        ))}
      </ul>
      <LastRun state={state} />
    </details>
  )
}
