/**
 * The whole flow on a running demo, in Chromium, at a phone's width and at a laptop's: a PDF goes
 * in, and the script checks what a reviewer would look at, then saves a screenshot of each run.
 *
 *   npx playwright install chromium     # once
 *   node e2e/live-check.ts <pdf> [url] [out-dir]
 *
 * At 360 px the file goes through the file input; at 1280 px it is dropped on the page heading,
 * outside the upload zone. Not part of CI: it calls the real AI API and spends its free quota.
 */
import { mkdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { chromium, type Page } from 'playwright'

const DEMO_URL = 'https://oleksandruskov.github.io/pdf-insight/'
const RESULT_TIMEOUT_MS = 120_000

const [pdf, url = DEMO_URL, outDir = 'e2e/out'] = process.argv.slice(2)
if (!pdf) {
  console.error('Usage: node e2e/live-check.ts <pdf> [url] [out-dir]')
  process.exit(2)
}

interface Run {
  width: number
  upload: 'input' | 'drop outside the zone'
  seconds: number
  facts: Record<string, string | number | boolean>
  problems: string[]
}

/** Drops the file on the page heading, as a user dragging it from the disk would. */
async function dropOnHeading(page: Page, file: string): Promise<void> {
  const data = (await readFile(file)).toString('base64')
  await page.evaluate(
    ({ name, data }) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
      const transfer = new DataTransfer()
      transfer.items.add(new File([bytes], name, { type: 'application/pdf' }))
      const target = document.querySelector('h1') ?? document.body
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }),
        )
      }
    },
    { name: basename(file), data },
  )
}

async function check(width: number, upload: Run['upload'], file: string): Promise<Run> {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`)
  })

  await page.goto(url)
  const started = Date.now()
  if (upload === 'input') await page.setInputFiles('input[type=file]', file)
  else await dropOnHeading(page, file)

  const done = page.getByRole('status').filter({ hasText: /^Gotowe:/ })
  const failed = page.getByRole('alert')
  await done.or(failed).first().waitFor({ timeout: RESULT_TIMEOUT_MS })
  const seconds = (Date.now() - started) / 1000
  if (await failed.count()) problems.push(`error shown: ${await failed.first().innerText()}`)

  const facts: Run['facts'] = {}
  if (!problems.some((problem) => problem.startsWith('error shown'))) {
    const json = JSON.parse(await page.locator('pre.json-preview').innerText()) as {
      amounts: unknown[]
      dates: unknown[]
      meta: { provider: string; model: string; ocrPages?: number[]; injectionPages: number[] }
    }
    facts.provider = json.meta.provider
    facts.model = json.meta.model
    facts.amounts = json.amounts.length
    facts.dates = json.dates.length
    facts.injectionPages = json.meta.injectionPages.join(', ') || 'none'
    facts.ocrPages = json.meta.ocrPages?.join(', ') ?? 'none'

    // A long table shows its first rows; the button must bring back every row of the JSON.
    const amounts = page.locator('section[aria-labelledby=amounts-title]')
    const showAll = amounts.getByRole('button', { name: /^Pokaż wszystkie/ })
    if (await showAll.count()) await showAll.click()
    const rows = await amounts.locator('tbody tr').count()
    if (rows !== json.amounts.length) {
      problems.push(
        `amounts table has ${String(rows)} rows, the JSON ${String(json.amounts.length)}`,
      )
    }
  }

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  if (overflow > 0) problems.push(`the page scrolls sideways by ${String(overflow)} px`)

  await mkdir(outDir, { recursive: true })
  await page.screenshot({ path: join(outDir, `result-${String(width)}.png`), fullPage: true })
  await browser.close()
  return { width, upload, seconds, facts, problems }
}

const runs = [await check(360, 'input', pdf), await check(1280, 'drop outside the zone', pdf)]

for (const run of runs) {
  console.log(
    `${String(run.width)} px, ${run.upload}: ${run.seconds.toFixed(1)} s from upload to result`,
  )
  for (const [name, value] of Object.entries(run.facts)) console.log(`  ${name}: ${String(value)}`)
  for (const problem of run.problems) console.log(`  PROBLEM: ${problem}`)
}
console.log(`Screenshots: ${outDir}/result-360.png, ${outDir}/result-1280.png`)
process.exit(runs.some((run) => run.problems.length > 0) ? 1 : 0)
