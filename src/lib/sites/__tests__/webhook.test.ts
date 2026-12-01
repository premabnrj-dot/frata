import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { MAX_BODY, deploymentStatusDelivery, verifyGitHubSignature } from '../webhook'
import { deploymentStatusFixture } from './deployment-status-fixture'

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
