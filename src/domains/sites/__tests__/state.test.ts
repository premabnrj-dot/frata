import { describe, expect, it } from 'vitest'
import { DAILY_CAP, deploymentState, finished, inFlight, repoName, STALE_AFTER_MINUTES, type DeploymentTimes } from '../state'

const now = new Date('2026-12-01T10:00:00Z')
const ago = (min: number) => new Date(now.getTime() - min * 60_000)
const row = (t: Partial<DeploymentTimes> = {}): DeploymentTimes => ({
  createdAt: ago(1), pushedAt: null, buildingAt: null, readyAt: null, failedAt: null, canceledAt: null, ...t,
})

describe('deploymentState', () => {
  it('requested until GitHub reports a build, pushed or not', () => {
    expect(deploymentState(row(), false, now)).toBe('requested')
    expect(deploymentState(row({ pushedAt: ago(1) }), false, now)).toBe('requested')
  })
  it('building once reported', () => {
    expect(deploymentState(row({ pushedAt: ago(2), buildingAt: ago(1) }), false, now)).toBe('building')
  })
  it('the finished states win, in their order', () => {
    expect(deploymentState(row({ readyAt: ago(0) }), false, now)).toBe('ready')
    expect(deploymentState(row({ failedAt: ago(0) }), false, now)).toBe('failed')
    expect(deploymentState(row({ canceledAt: ago(0) }), false, now)).toBe('canceled')
    expect(deploymentState(row({ canceledAt: ago(0), failedAt: ago(0) }), true, now)).toBe('canceled')
    expect(deploymentState(row({ failedAt: ago(0), readyAt: ago(0) }), true, now)).toBe('failed')
  })
  it('a ready row stays a version when a later row exists; an unfinished one is superseded', () => {
    expect(deploymentState(row({ readyAt: ago(0) }), true, now)).toBe('ready')
    expect(deploymentState(row({ buildingAt: ago(1) }), true, now)).toBe('superseded')
    expect(deploymentState(row({ createdAt: ago(60) }), true, now)).toBe('superseded')
  })
  it(`stale after ${STALE_AFTER_MINUTES} minutes without a finish, from the build's start or the request`, () => {
    expect(deploymentState(row({ createdAt: ago(STALE_AFTER_MINUTES) }), false, now)).toBe('requested')
    expect(deploymentState(row({ createdAt: ago(STALE_AFTER_MINUTES + 1) }), false, now)).toBe('stale')
    expect(deploymentState(row({ createdAt: ago(40), buildingAt: ago(5) }), false, now)).toBe('building')
    expect(deploymentState(row({ createdAt: ago(40), buildingAt: ago(16) }), false, now)).toBe('stale')
    // A pushed row is measured from its push, as app_site_request measures it (security review LOW-4, 2026-12-01).
    expect(deploymentState(row({ createdAt: ago(40), pushedAt: ago(5) }), false, now)).toBe('requested')
    expect(deploymentState(row({ createdAt: ago(40), pushedAt: ago(16) }), false, now)).toBe('stale')
  })
  it('finished and in flight are its two views', () => {
    expect(finished(row({ readyAt: ago(0) }))).toBe(true)
    expect(finished(row({ buildingAt: ago(0) }))).toBe(false)
    expect(inFlight(row())).toBe(true)
    expect(inFlight(row({ buildingAt: ago(0) }))).toBe(false)
    expect(inFlight(row({ canceledAt: ago(0) }))).toBe(false)
  })
})

describe('the site', () => {
  it('its repository name is derived from its id', () => {
    expect(repoName('7e13d8c4-3c04-4ab2-b2d1-4bc3573a8ade')).toBe('site-7e13d8c4')
  })
  it('the daily cap is the plan’s 20', () => expect(DAILY_CAP).toBe(20))
})
