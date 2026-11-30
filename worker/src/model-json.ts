/**
 * Turns the model's raw answer into a value. Structured output makes a clean JSON object the
 * normal case, but a model can still wrap it in a Markdown fence, add a sentence around it or
 * leave a trailing comma. Those are repaired here, in code and for free, and each repair is
 * recorded. Only what cannot be repaired costs the one retry with the model.
 */

export type ModelJson =
  { ok: true; value: unknown; repairs: string[] } | { ok: false; repairs: string[] }

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

export function parseModelJson(raw: string): ModelJson {
  const repairs: string[] = []
  let text = raw.trim()

  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text)
  if (fenced?.[1] !== undefined) {
    text = fenced[1]
    repairs.push('removed a Markdown code fence')
  }

  let parsed = tryParse(text)
  if (parsed.ok) return { ok: true, value: parsed.value, repairs }

  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start && (start > 0 || end < text.length - 1)) {
    text = text.slice(start, end + 1)
    repairs.push('dropped text around the JSON object')
    parsed = tryParse(text)
    if (parsed.ok) return { ok: true, value: parsed.value, repairs }
  }

  const withoutTrailingCommas = text.replace(/,\s*([}\]])/g, '$1')
  if (withoutTrailingCommas !== text) {
    parsed = tryParse(withoutTrailingCommas)
    if (parsed.ok) {
      repairs.push('removed trailing commas')
      return { ok: true, value: parsed.value, repairs }
    }
  }

  return { ok: false, repairs }
}
