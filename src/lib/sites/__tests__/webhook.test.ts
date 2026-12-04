import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { DISPATCH_TYPES, MAX_BODY, deploymentStatusDelivery, vercelDispatchDelivery, verifyGitHubSignature } from '../webhook'
import { deploymentStatusFixture } from './deployment-status-fixture'
import { repositoryDispatchFixture } from './repository-dispatch-fixture'

// GitHub's deployment_status delivery before it is stored (V2a 1·8): the signature, and the fields the store definer reads.
const sign = (raw: string, secret: string) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')

describe('verifyGitHubSignature', () => {
  it('matches GitHub\'s own test vector (github/docs validating-webhook-deliveries)', () => {
    expect(verifyGitHubSignature('Hello, World!', 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17', "It's a Secret to Everybody")).toBe(true)
  })

  it('refuses another body, another secret, an empty secret and every misshapen header', () => {
    const raw = JSON.stringify(deploymentStatusFixture()), good = sign(raw, 's3cret')
    expect(verifyGitHubSignature(raw, good, 's3cret')).toBe(true)
    expect(verifyGitHubSignature(raw + ' ', good, 's3cret')).toBe(false)
    expect(verifyGitHubSignature(raw, good, 'other')).toBe(false)
    expect(verifyGitHubSignature(raw, good, '')).toBe(false)
    expect(verifyGitHubSignature(raw, null, 's3cret')).toBe(false)
    expect(verifyGitHubSignature(raw, good.slice(7), 's3cret')).toBe(false) // no prefix
    expect(verifyGitHubSignature(raw, good.toUpperCase(), 's3cret')).toBe(false)
    expect(verifyGitHubSignature(raw, good.slice(0, -2), 's3cret')).toBe(false) // short: refused on length, before the compare
    expect(verifyGitHubSignature(raw, good + '00', 's3cret')).toBe(false)
    expect(verifyGitHubSignature(raw, 'sha1=' + createHmac('sha1', 's3cret').update(raw).digest('hex'), 's3cret')).toBe(false)
    expect(verifyGitHubSignature(raw, 'sha256=' + 'z'.repeat(64), 's3cret')).toBe(false)
  })
})

describe('deploymentStatusDelivery', () => {
  it('keeps only what the definer reads: no sender, no repository details, no URLs but the environment\'s', () => {
    const d = deploymentStatusDelivery(deploymentStatusFixture({ state: 'in_progress' }))
    expect(d).toEqual({
      repository: { id: 1001 },
      installation: { id: 185265402 },
      deployment: { id: 3100000001, sha: 'c'.repeat(40), ref: 'studio/c9000000-0000-0000-0000-0000000000b1', environment: 'Preview', creator: { login: 'vercel[bot]' } },
      deployment_status: { id: 31000000001, state: 'in_progress', environment_url: 'https://site-c9000000-git-studio-c9000000-team.vercel.app' },
    })
    expect(JSON.stringify(d)).not.toMatch(/sender|avatar|organization|target_url/)
  })

  it('leaves the pins to the definer: another installation or creator passes through as sent', () => {
    expect(deploymentStatusDelivery(deploymentStatusFixture({ installationId: 1, creator: 'someone' }))).toMatchObject({ installation: { id: 1 }, deployment: { creator: { login: 'someone' } } })
    expect(deploymentStatusDelivery(deploymentStatusFixture({ environmentUrl: null }))!.deployment_status).not.toHaveProperty('environment_url')
  })

  it('takes FrrataGit\'s repositories only', () => {
    expect(deploymentStatusDelivery(deploymentStatusFixture({ owner: 'someone-else' }))).toBeNull()
    expect(deploymentStatusDelivery(deploymentStatusFixture({ owner: 'frratagit' }))).toBeNull()
  })

  it('refuses ids JavaScript cannot hold exactly, and anything not shaped like a delivery', () => {
    expect(deploymentStatusDelivery(deploymentStatusFixture({ statusId: 2 ** 53 }))).toBeNull()
    expect(deploymentStatusDelivery(deploymentStatusFixture({ deploymentId: 0 }))).toBeNull()
    const f = deploymentStatusFixture() as Record<string, unknown>
    expect(deploymentStatusDelivery({ ...f, repository: { ...(f.repository as object), id: '1001' } })).toBeNull()
    expect(deploymentStatusDelivery({ ...f, deployment_status: undefined })).toBeNull()
    expect(deploymentStatusDelivery([f])).toBeNull()
    expect(deploymentStatusDelivery(null)).toBeNull()
  })

  it('the documented delivery fits well inside the body cap (measured again at 1·0)', () => {
    const n = Buffer.byteLength(JSON.stringify(deploymentStatusFixture()))
    expect(n).toBeGreaterThan(5_000)
    expect(n * 3).toBeLessThan(MAX_BODY)
  })
})

// V2a 1·8b: Vercel's repository_dispatch through the same App (drizzle/0212 app_site_dispatch_store).
describe('vercelDispatchDelivery', () => {
  it('keeps ids, the type, sha, ref and URL; the sender\'s login only; no author, alias, error text or avatar', () => {
    const d = vercelDispatchDelivery(repositoryDispatchFixture())
    expect(d).toEqual({
      action: 'vercel.deployment.success', repository: { id: 1002 }, installation: { id: 185265402 }, sender: { login: 'vercel[bot]' },
      client_payload: { id: 'dpl_6EoUqhN7CBvY3mYG2pfpScCaJ6iU', url: 'https://site-d70576bf-q4ryv4bws-frrata-sites.vercel.app', environment: 'preview',
        git: { sha: 'd8af30eadd33f675528401e65c888f016effccc2', ref: 'studio/9969618a-5a96-4670-95b3-bb6e17663d24' }, project: { id: 'prj_pENDEpHx6NfR9themnOddCP5lfRq' } },
    })
    expect(JSON.stringify(d)).not.toMatch(/avatar|alias|shortSha|organization|exited|name/)
  })

  it('an error event carries no deployment id or URL: passed as null, the definer keys it on the commit', () => {
    expect(vercelDispatchDelivery(repositoryDispatchFixture({ type: 'vercel.deployment.error' }))!.client_payload).toMatchObject({ id: null, url: null })
  })

  it('takes the six types acted on, and nothing else', () => {
    for (const t of DISPATCH_TYPES) expect(vercelDispatchDelivery(repositoryDispatchFixture({ type: t }))?.action).toBe(t)
    for (const t of ['vercel.deployment.promoted', 'vercel.deployment.ignored', 'vercel.deployment.skipped', 'deploy', '']) {
      expect(vercelDispatchDelivery(repositoryDispatchFixture({ type: t }))).toBeNull()
    }
  })

  it('FrrataGit only, exact ids only, and only a dispatch-shaped body; the pins are the definer\'s', () => {
    expect(vercelDispatchDelivery(repositoryDispatchFixture({ owner: 'someone' }))).toBeNull()
    expect(vercelDispatchDelivery(repositoryDispatchFixture({ repositoryId: 2 ** 53 }))).toBeNull()
    const f = repositoryDispatchFixture() as Record<string, unknown>
    expect(vercelDispatchDelivery({ ...f, client_payload: null })).toBeNull()
    expect(vercelDispatchDelivery([f])).toBeNull()
    expect(vercelDispatchDelivery(repositoryDispatchFixture({ sender: 'someone', environment: 'production', installationId: 1 })))
      .toMatchObject({ sender: { login: 'someone' }, installation: { id: 1 }, client_payload: { environment: 'production' } })
  })

  it('the documented dispatch fits well inside the body cap', () => {
    expect(Buffer.byteLength(JSON.stringify(repositoryDispatchFixture())) * 10).toBeLessThan(MAX_BODY)
  })
})
