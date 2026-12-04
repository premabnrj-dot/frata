import { describe, expect, it, vi } from 'vitest'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { starterCartLink, starterFrrataWords, starterPromises } from '../../../../scripts/kit-sync.mjs'
import { consoleOf, envFile, plain, pollStep, storeOf, terminal } from '../../../../kit/starter/scripts/frrata-dev-lib.mjs'
import { Brand } from '../2026-12/schemas'

// The starter's own files, loaded by path: the starter has its own `@/` (its root), which this project's tsc must not resolve.
const kitModule = (file: string) => import(/* @vite-ignore */ join(process.cwd(), 'kit/starter', file))

describe('the partner kit (SA1b D·9)', () => {
  it('the starter’s bag link is the app’s own, limits written in (node scripts/kit-sync.mjs)', () => {
    expect(readFileSync('kit/starter/lib/cart-link.ts', 'utf8')).toBe(starterCartLink())
  })
  it('the starter’s promise words are the checkout’s own: delivery window and returns line (K·3, node scripts/kit-sync.mjs)', async () => {
    const out = readFileSync('kit/starter/lib/promises.ts', 'utf8')
    expect(out).toBe(starterPromises())
    // The copy answers as the source does (zones aside), so the two can never say different things.
    const { writeFileSync: w } = await import('node:fs')
    const dir = mkdtempSync(join(tmpdir(), 'promises-'))
    try {
      w(join(dir, 'p.ts'), out)
      const copy = await import(/* @vite-ignore */ join(dir, 'p.ts'))
      const src = await import('@/domains/brand/checkout')
      for (const f of [{ dispatchDays: 2, metroDays: 2, restDays: 5 }, { dispatchDays: 1, metroDays: 0, restDays: 4 }, { dispatchDays: 3, metroDays: 0, restDays: 0 }])
        expect(copy.deliveryWindow(f)).toEqual(src.deliveryWindow({ ...f, zones: null }))
      for (const k of ['exchange_or_refund', 'exchange_only', 'refund_only', 'none', 'other']) for (const d of [0, 7]) for (const form of ['line', 'block'] as const)
        expect(copy.returnsWords(k, d, form)).toBe(src.returnsWords(k, d, form))
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('npm run frrata says the terminal’s words as Frrata’s device module has them (kit-sync)', () => {
    expect(readFileSync('kit/starter/scripts/frrata-words.mjs', 'utf8')).toBe(starterFrrataWords())
  })
  it('npm run frrata: the store, Frrata’s address, and each poll answer as the next step', () => {
    expect(envFile('# x\nFRRATA_STORE="house-of-ayuda"\nFRRATA_KEY=\n')).toEqual({ FRRATA_STORE: 'house-of-ayuda', FRRATA_KEY: '' })
    expect(storeOf(['house-of-ayuda'], {})).toBe('house-of-ayuda')
    expect(storeOf([], { FRRATA_STORE: 'Neel-Studio' })).toBe('neel-studio')
    expect(storeOf(['--x', '../etc'], {})).toBeNull()
    expect(consoleOf({})).toBe('https://frata.vercel.app')
    expect(plain('Code \u001b[2JHXKT\u0007')).toBe('Code [2JHXKT')
    expect(terminal('Open frata.vercel.app/partner/developer', false)).toBe('Open  frata.vercel.app/partner/developer')
    expect(terminal('Code HXKT-7P2M ends in 10 minutes', false)).toBe('Code  HXKT-7P2M   ends in 10 minutes')
    expect(terminal('Code HXKT-7P2M ends in 10 minutes', true)).toBe('Code  \u001b[36mHXKT-7P2M\u001b[0m   \u001b[2mends in 10 minutes\u001b[0m')
    expect(terminal('Signed in. This computer has a key for 24 hours.', true)).toBe('\u001b[36mSigned in.\u001b[0m This computer has a key for 24 hours.')
    expect(consoleOf({ FRRATA_CONSOLE_ORIGIN: 'http://localhost:3077/' })).toBe('http://localhost:3077')
    expect(consoleOf({ FRRATA_CONSOLE_ORIGIN: 'http://evil.test' })).toBe('https://frata.vercel.app')
    expect(pollStep(202, {}, 5)).toEqual({ next: 'wait', seconds: 5 })
    expect(pollStep(200, { key: 'frs_build_' + 'x'.repeat(38) }, 5)).toMatchObject({ next: 'key' })
    expect(pollStep(429, { message: 'Too many tries. Wait a minute, then run it again.' }, 5)).toEqual({ next: 'wait', seconds: 30, say: 'Too many tries. Wait a minute, then run it again.' })
    for (const [status, message] of [[409, 'The store has its limit of keys. Delete one first, then run it again.'], [404, 'This sign-in ended. Run `npm run frrata` again.'], [403, 'x']] as const)
      expect(pollStep(status, { message }, 5)).toEqual({ next: 'stop', say: message })
    expect(pollStep(0, {}, 5)).toEqual({ next: 'stop', say: 'Frrata could not answer. Try again in a minute.' })
  })
  it('npm run frrata: start, wait, the key to `next dev` in its environment only, never printed', async () => {
    const { createServer } = await import('node:http')
    const { spawn } = await import('node:child_process')
    const key = 'frs_build_' + 'K'.repeat(38)
    let polls = 0
    const server = createServer((req, res) => {
      res.setHeader('content-type', 'application/json')
      if (req.url === '/api/dev/device/start') return res.end(JSON.stringify({ device: 'd'.repeat(43), code: 'HXKT-7P2M', interval: 0, message: 'Open localhost/partner/developer\nCode HXKT-7P2M ends in 10 minutes' }))
      polls++
      if (polls < 2) { res.statusCode = 202; return res.end(JSON.stringify({ status: 'pending' })) }
      res.end(JSON.stringify({ key, expiresAt: '2026-11-23T10:00:00Z' }))
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    const port = (server.address() as { port: number }).port
    const dir = mkdtempSync(join(tmpdir(), 'frrata-dev-'))
    try {
      // A stand-in `next`: says what `next dev` would get, never the key itself.
      mkdirSync(join(dir, 'node_modules/next/dist/bin'), { recursive: true })
      writeFileSync(join(dir, 'package.json'), '{}')
      writeFileSync(join(dir, 'node_modules/next/package.json'), '{"name":"next"}')
      writeFileSync(join(dir, 'node_modules/next/dist/bin/next'), 'const k = process.env.FRRATA_KEY || ""\nconsole.log("args=next " + process.argv.slice(2).join(" "))\nconsole.log("has_key=" + (k ? "yes" : ""))\nconsole.log("mode=" + process.env.FRRATA_KEY_MODE)\nconsole.log("key_ok=" + (k.startsWith("frs_build_") ? 1 : 0))\n')
      const out = await new Promise<string>((resolve, reject) => {
        const c = spawn(process.execPath, [join(process.cwd(), 'kit/starter/scripts/frrata-dev.mjs'), 'house-of-ayuda'], {
          cwd: dir, env: { PATH: process.env.PATH, FRRATA_CONSOLE_ORIGIN: `http://localhost:${port}` } as unknown as NodeJS.ProcessEnv })
        let text = ''
        c.stdout.on('data', (d) => (text += d)); c.stderr.on('data', (d) => (text += d))
        c.on('exit', (code) => (code === 0 ? resolve(text) : reject(new Error(text))))
      })
      expect(out).toContain('Code  HXKT-7P2M   ends in 10 minutes')
      expect(out).toContain('Waiting for you to confirm…')
      expect(out).toContain('Signed in. This computer has a key for 24 hours.')
      expect(out).toContain('args=next dev')
      expect(out).toContain('has_key=yes')
      expect(out).toContain('mode=header')
      expect(out).toContain('key_ok=1')
      expect(out).not.toContain(key)
      expect(polls).toBe(2)
    } finally {
      server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 20_000)
  it('the starter never reads its key in the browser', () => {
    const lib = readFileSync('kit/starter/lib/frrata.ts', 'utf8')
    expect(lib).toContain("import 'server-only'")
    expect(lib).not.toMatch(/NEXT_PUBLIC_/)
  })
  // The owner's Claude Code decision (2026-11-15): the starter's own check catches the mistakes whoever wrote the code.
  const check = (dir: string) => { try { execFileSync(process.execPath, ['scripts/check.mjs'], { cwd: dir, stdio: 'pipe' }); return '' } catch (e) { return String((e as { stderr?: Buffer }).stderr ?? '') } }
  it('the starter passes its own check', () => { expect(check('kit/starter')).toBe('') })
  it('the check refuses a key in source, price arithmetic, HTML from the API and a missing legal block', () => {
    const dir = mkdtempSync(join(tmpdir(), 'starter-'))
    try {
      for (const d of ['app', 'components', 'lib', 'scripts']) cpSync(join('kit/starter', d), join(dir, d), { recursive: true })
      writeFileSync(join(dir, 'lib/bad.ts'), ["const k = 'frs_pub_" + "abcdef123456'", 'export const off = (p: { price: number }) => p.price * 0.9', 'export const html = <div dangerouslySetInnerHTML={{ __html: k }} />'].join('\n'))
      writeFileSync(join(dir, 'app/layout.tsx'), 'export default function L({ children }: { children: unknown }) { return children }')
      writeFileSync(join(dir, '.env.local'), 'FRRATA_KEY=frs_test_' + 'abcdef123456')
      const out = check(dir)
      expect(out.split('\n').filter((l) => l.startsWith('.env.local'))).toEqual([])
      for (const want of ['a Frrata key in source', 'arithmetic on a price', 'dangerouslySetInnerHTML', 'legal.grievanceOfficer']) expect(out).toContain(want)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  // One-address P1·7: the brand is the store's. A partner's site reads shop.brand; it never keeps a logo, colour or font.
  // Source lines the fixtures write, spelled in parts: check:layers reads this folder for imports of next and components.
  const IMP = { link: 'im' + 'port Link from \'next/' + 'link\'', icon: 'im' + 'port { Icon } from \'@/' + 'components/icons\'' }
  // Colour functions spelled in parts: check:hex reads this file too.
  const FN = { rgba: 'rg' + 'ba', mix: 'color' + '-mix' }
  const copy = () => {
    const dir = mkdtempSync(join(tmpdir(), 'starter-'))
    for (const d of ['app', 'components', 'lib', 'scripts']) cpSync(join('kit/starter', d), join(dir, d), { recursive: true })
    return dir
  }
  it('the check refuses a logo file, a header without <Logo> or with an inline SVG, and a colour or font of the site’s own', () => {
    const dir = copy()
    try {
      cpSync(join(dir, 'app/globals.css'), join(dir, 'app/x.css'))
      writeFileSync(join(dir, 'app/x.css'), `/* two\n   lines */\n.a { color: #8C1D2C }\n.b { font-family: \'Mukta\', sans-serif }\n.c { box-shadow: 0 1px 2px ${FN.rgba}(0,0,0,.1) }\n`)
      cpSync(join(dir, 'app'), join(dir, 'public'), { recursive: true })
      writeFileSync(join(dir, 'public/monogram.svg'), '<svg/>')
      writeFileSync(join(dir, 'public/logos-main.png'), '')
      writeFileSync(join(dir, 'public/house-wordmark.svg'), '<svg/>')
      mkdirSync(join(dir, 'public/brand'), { recursive: true })
      writeFileSync(join(dir, 'public/brand/house-stacked.svg'), '<svg/>')
      writeFileSync(join(dir, 'components/hero.tsx'), "export const H = () => <p style={{ color: '#8C1D2C', fontFamily: 'Mukta' }}>x</p>")
      writeFileSync(join(dir, 'components/frrata/mine.tsx'), "export const M = () => <p style={{ color: '#000000' }}>x</p>")
      const layout = readFileSync(join(dir, 'app/layout.tsx'), 'utf8')
      writeFileSync(join(dir, 'app/layout.tsx'), layout.replace(/<Logo [^>]*\/>/, '<svg viewBox="0 0 1 1"/>').replace(/<BrandStyle [^>]*\/>/, ''))
      const out = check(dir)
      expect(out).toContain('public/monogram.svg: a logo file')
      expect(out).toContain('public/logos-main.png: a logo file')
      expect(out).toContain('public/house-wordmark.svg: a logo file')
      expect(out).toContain('public/brand/house-stacked.svg: a logo file')
      expect(out).toContain('the header must draw the store\'s logo with <Logo>')
      expect(out).toContain('an inline <svg> in the header')
      expect(out).toContain('render <BrandStyle')
      expect(out).toContain('app/x.css:3: a colour set in the site') // the line number counts the comment's lines
      expect(out).toContain('app/x.css:4: a font of the site\'s own')
      expect(out).toContain('app/x.css:5: a colour set in the site')
      expect(out).toContain('components/hero.tsx:1: a colour in code')
      expect(out).toContain('components/hero.tsx:1: a font in code')
      expect(out).toContain('components/frrata/mine.tsx:1: a colour in code') // only the kit's own two files are exempt
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('the check lets ordinary site code through: id selectors, url(#…), generic fonts, a #fragment link, a lookbook photo, a <Link> with prefetch off, an <Icon>', () => {
    const dir = copy()
    try {
      writeFileSync(join(dir, 'app/y.css'), `#faded { mask: url(#fade) }\n.n { font-family: ui-monospace, monospace }\n.u { font: unset }\n.s { box-shadow: 0 1px 2px ${FN.mix}(in srgb, var(--brand-text) 12%, transparent) }\n`)
      writeFileSync(join(dir, 'components/z.tsx'), 'export const Z = () => <a href="#add">Add</a>')
      cpSync(join(dir, 'app'), join(dir, 'public'), { recursive: true })
      writeFileSync(join(dir, 'public/brand-story-hero.jpg'), '')
      writeFileSync(join(dir, 'components/nav-bits.tsx'), `${IMP.link}\n${IMP.icon}\nexport const N = () => <Link\n  href=\"/bag\"\n  prefetch={false}\n  className=\"a > b\"\n><Icon name=\"bag\" /></Link>`)
      expect(check(dir)).toBe('')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('the check lets a header component through when the layout’s own <header> hands it <Logo>', () => {
    const dir = copy()
    try {
      const layout = readFileSync(join(dir, 'app/layout.tsx'), 'utf8')
      const header = /<header\b[\s\S]*?<\/header>/.exec(layout)![0]
      writeFileSync(join(dir, 'components/site-header.tsx'), "export const SiteHeader = ({ logo }: { logo: React.ReactNode }) => <header className=\"top\">{logo}</header>")
      writeFileSync(join(dir, 'app/layout.tsx'), layout.replace(header, '<header className="top"><SiteHeader logo={' + /<Logo [^>]*\/>/.exec(header)![0] + '} /></header>'))
      expect(check(dir)).toBe('')
      writeFileSync(join(dir, 'app/layout.tsx'), layout.replace(header, '<header className="top"><SiteHeader logo={null} /></header>'))
      expect(check(dir)).toContain('the header must draw the store\'s logo with <Logo>')
      writeFileSync(join(dir, 'app/layout.tsx'), layout.replace(header, '<SiteHeader logo={' + /<Logo [^>]*\/>/.exec(header)![0] + '} />'))
      expect(check(dir)).toContain('keep the <header> here')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  // Starter 1 · 1·1 (plan docs/plans/2026-12-04-starter-universal.md): the rules that keep a site fast and its icons one set.
  it('the check refuses a <Link> without prefetch={false} (read across lines), router.prefetch, and a fetch outside lib/frrata.ts', () => {
    const dir = copy()
    try {
      writeFileSync(join(dir, 'components/links.tsx'), [
        IMP.link, 'export const A = () => <Link href="/a">a</Link>',
        'export const B = () => (', '  <Link', '    href="/b"', '    className="x"', '  >b</Link>', ')',
        'export const C = () => <Link href="/c" prefetch={false}>c</Link>',
        'export const D = () => <Link href="/d" prefetch>d</Link>',
        '// <Link href="/in-a-comment">',
        'export const warm = (r: { prefetch: (p: string) => void }) => r.prefetch("/x")',
      ].join('\n'))
      writeFileSync(join(dir, 'components/reads.ts'), ['// fetch( in a comment is not a read', 'export const go = () => fetch("https://example.com/x")', 'export const other = () => globalThis.fetch ("/y")'].join('\n'))
      writeFileSync(join(dir, 'lib/more.ts'), 'export const x = () => fetch("/z")')
      const out = check(dir)
      expect(out).toContain('components/links.tsx:2: a <Link> without prefetch={false}')
      expect(out).toContain('components/links.tsx:4: a <Link> without prefetch={false}')
      expect(out).toContain('components/links.tsx:10: a <Link> without prefetch={false}')
      expect(out).not.toContain('components/links.tsx:9:')
      expect(out).not.toContain('components/links.tsx:11:') // a comment
      expect(out).toContain('components/links.tsx:12: router.prefetch')
      expect(out).toContain('components/reads.ts:2: a fetch outside lib/frrata.ts')
      expect(out).toContain('components/reads.ts:3: a fetch outside lib/frrata.ts')
      expect(out).toContain('lib/more.ts:1: a fetch outside lib/frrata.ts')
      expect(out).not.toMatch(/lib\/frrata\.ts:\d+: a fetch/)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('the check refuses a raw <svg> in the header, a menu or a nav file, and any extra symbol, <text> or <image> in components/icons.tsx', () => {
    const dir = copy()
    try {
      const layout = readFileSync(join(dir, 'app/layout.tsx'), 'utf8')
      writeFileSync(join(dir, 'app/layout.tsx'), layout.replace('<MenuButton />', '<MenuButton /><svg viewBox="0 0 24 24" aria-hidden="true"/>'))
      writeFileSync(join(dir, 'components/menu-drawer.tsx'), 'export const M = () => <svg viewBox="0 0 24 24"><path d="M1 1" /></svg>')
      writeFileSync(join(dir, 'components/site-nav.tsx'), 'export const N = () => <svg viewBox="0 0 24 24" />')
      const icons = readFileSync(join(dir, 'components/icons.tsx'), 'utf8')
      writeFileSync(join(dir, 'components/icons.tsx'), icons.replace('</defs>', '<symbol id="i-logo" viewBox="0 0 24 24"><text x="1" y="1">A</text><image href="x.png" /><foreignObject /></symbol></defs>'))
      const out = check(dir)
      expect(out).toContain('app/layout.tsx: an inline <svg> in the header')
      expect(out).toContain('components/menu-drawer.tsx: a raw <svg> in a header or menu file')
      expect(out).toContain('components/site-nav.tsx: a raw <svg> in a header or menu file')
      expect(out).not.toContain('components/icons.tsx: a raw <svg>') // the sprite itself is an <svg>
      expect(out).toContain('the symbol "i-logo" is not in the approved icon set')
      for (const tag of ['text', 'image', 'foreignObject']) expect(out).toContain(`<${tag}> in the icon file`)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('the icon sprite is the mockup’s set, path for path (docs/mockups/2026-12-04-starter-universal.html § Icons)', () => {
    const num = (inner: string) => inner.replace(/\d+\.\d+/g, (n) => n.replace(/0+$/, '').replace(/\.$/, ''))
    const mock = new Map([...readFileSync('docs/mockups/2026-12-04-starter-universal.html', 'utf8').matchAll(/<symbol id="i-([a-z-]+)" viewBox="0 0 24 24">(.*?)<\/symbol>/g)].map((m) => [m[1]!, num(m[2]!)]))
    const own = new Map([...readFileSync('kit/starter/components/icons.tsx', 'utf8').matchAll(/<symbol id="i-([a-z-]+)" viewBox="0 0 24 24">(.*?)<\/symbol>/g)].map((m) => [m[1]!, num(m[2]!)]))
    expect(mock.size).toBe(27)
    expect([...own]).toEqual([...mock])
    const names = /ICON_NAMES = \[([^\]]*)\]/.exec(readFileSync('kit/starter/components/icons.tsx', 'utf8'))![1]!.match(/'([a-z-]+)'/g)!.map((n) => n.slice(1, -1))
    expect(names).toEqual([...mock.keys()])
  })
  it('the page is white and the brand’s colours that read badly on it are replaced (BrandStyle, owner call 5)', async () => {
    const { shownColours, contrast, BrandStyle, TYPE_SCALE } = await kitModule('components/frrata/brand-style')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const brand = (colours: Record<string, string>, fonts = { headings: 'Mukta', body: 'Mukta' }) => ({
      logos: { main: null, mark: null, stacked: null, reversed: null }, fonts, radius: 8, density: 'standard', season: null,
      colours: { background: '#FFF4E0', panel: '#F6F5F3', text: '#171615', secondaryText: '#67625C', accent: '#8C1D2C', onAccent: '#FFFFFF', controlEdge: '#8F8A84', hairline: '#E3E1DD', success: '#1A6B43', warning: '#85500B', error: '#A82828', ...colours },
    })
    const css = (b: ReturnType<typeof brand> | null) => renderToStaticMarkup(BrandStyle({ brand: b }))
    // The page is white whatever the brand's background says; the brand's own value is kept as a variable, never painted on the page.
    expect(css(brand({}))).toContain('--page:#FFFFFF;')
    expect(css(brand({}))).toContain('--brand-background:#FFF4E0;')
    // A passing brand is shown as it is.
    expect(shownColours(brand({}))).toMatchObject({ accent: '#8C1D2C', text: '#171615', secondaryText: '#67625C', controlEdge: '#8F8A84' })
    // Each colour below its contrast on white falls back: text and secondary text 4.5, the accent 4.5 (with its words), a control's edge 3.
    const weak = shownColours(brand({ text: '#CCCCCC', secondaryText: '#BBBBBB', accent: '#F5E6A8', onAccent: '#FFFFFF', controlEdge: '#DDDDDD' }))
    expect(weak).toMatchObject({ text: '#171615', secondaryText: '#67625C', accent: '#171615', onAccent: '#FFFFFF', controlEdge: '#8F8A84' })
    // Exactly at the line: 4.5 passes, a hair under does not; the edge's line is 3.
    expect(contrast('#767676', '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(4.5)
    expect(shownColours(brand({ accent: '#767676' })).accent).toBe('#767676')
    expect(shownColours(brand({ accent: '#777777' })).accent).toBe('#171615')
    expect(shownColours(brand({ controlEdge: '#949494' })).controlEdge).toBe('#949494') // 3.03:1
    expect(shownColours(brand({ controlEdge: '#999999' })).controlEdge).toBe('#8F8A84') // 2.85:1
    // An accent that reads on white but whose words do not read on it gets the better of white and ink.
    expect(shownColours(brand({ accent: '#767676', onAccent: '#6A6A6A' })).onAccent).toBe('#FFFFFF')
    expect(shownColours(brand({ accent: '#8C1D2C', onAccent: '#222222' })).onAccent).toBe('#FFFFFF')
    // Not a colour at all: the default.
    expect(shownColours(brand({ text: 'red; background: url(x)' })).text).toBe('#171615')
    // The type scale is variables: 12, 14, 16, 20, 28, 40, 56.
    expect((TYPE_SCALE as readonly (readonly [number, number, string])[]).map(([px]) => px)).toEqual([12, 14, 16, 20, 28, 40, 56])
    for (const px of [12, 14, 16, 20, 28, 40, 56]) expect(css(null)).toContain(`--t-${px}:${px}px;--lh-${px}:`)
    // Fonts (owner 2026-12-04: brand fonts only): no brand record, system fonts and no Google link; a brand, Google's stylesheet at 400, 500 and 600 with both hosts preconnected.
    const none = css(null)
    expect(none).toContain('--brand-headings:Georgia, serif')
    expect(none).toContain('--brand-body:system-ui, sans-serif')
    expect(none).not.toContain('fonts.googleapis.com')
    expect(none).not.toContain('font-default')
    const own = css(brand({}))
    expect(own).toContain('<link rel="preconnect" href="https://fonts.googleapis.com"/>')
    expect(own).toContain('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin=""/>')
    expect(own).toContain('family=Mukta:wght@400;500;600&amp;display=swap')
    expect(own).toContain("--brand-headings:'Mukta', Georgia, serif")
  })
  it('a preview or local run keeps search engines out: robots.txt disallows all and every page says noindex; production does neither', async () => {
    const { default: robots } = await kitModule('app/robots')
    const layout = readFileSync('kit/starter/app/layout.tsx', 'utf8')
    for (const env of [undefined, 'preview', 'development']) {
      vi.stubEnv('VERCEL_ENV', env as string)
      expect(robots()).toEqual({ rules: { userAgent: '*', disallow: '/' } })
    }
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(robots()).toEqual({ rules: { userAgent: '*', allow: '/', disallow: ['/bag', '/search'] } })
    vi.unstubAllEnvs()
    expect(layout).toMatch(/process\.env\.VERCEL_ENV === 'production' \? \{\} : \{ robots: \{ index: false, follow: false \} \}/)
  })
  it('the starter’s Brand type names every field shop.brand answers', () => {
    const lib = readFileSync('kit/starter/lib/frrata.ts', 'utf8')
    const type = lib.slice(lib.indexOf('export type Brand'))
    for (const k of [...Object.keys(Brand.shape), ...Object.keys(Brand.shape.logos.shape), ...Object.keys(Brand.shape.colours.shape), ...Object.keys(Brand.shape.fonts.shape)]) expect(type).toContain(`${k}:`)
    const style = readFileSync('kit/starter/components/frrata/brand-style.tsx', 'utf8')
    for (const d of Brand.shape.density.options) expect(style).toContain(`${d}:`)
  })
  it('links from the store’s data go through one guard: a path of this site stays, a policy is the shop’s page, any other store path is the store’s own, everything else is dropped (Starter 1 plan, Review fixes)', async () => {
    const { storeHref, whatsappHref, instagramHref } = await kitModule('lib/links')
    const shop = { checkoutOrigin: 'https://kesar.frrata.shop', policies: [{ kind: 'returns', title: 'Returns', url: 'https://kesar.frrata.shop/policies/returns' }] }
    for (const ok of ['/', '/products/a-b', '/collections/kurtas', '/pages/about', '/faq', '/search']) expect(storeHref(ok, shop)).toBe(ok)
    expect(storeHref('/policies/returns', shop)).toBe('https://kesar.frrata.shop/policies/returns')
    expect(storeHref('/policies/terms', shop)).toBeNull()
    expect(storeHref('/orders/track', shop)).toBe('https://kesar.frrata.shop/orders/track')
    expect(storeHref('/orders/track', null)).toBeNull()
    for (const bad of ['//evil.example/x', 'https://evil.example', 'javascript:alert(1)', '/a?b=c', '/A', '/a.b', '/' + 'a'.repeat(200), '', null, undefined]) expect(storeHref(bad as string, shop)).toBeNull()
    expect(whatsappHref('919876543210')).toBe('https://wa.me/919876543210')
    for (const bad of ['9876543210', '91987654321x', '+919876543210', null]) expect(whatsappHref(bad)).toBeNull()
    expect(instagramHref('house.of_ayuda')).toBe('https://www.instagram.com/house.of_ayuda')
    for (const bad of ['a b', 'a/b', '', 'x'.repeat(31), null]) expect(instagramHref(bad)).toBeNull()
  })
})
