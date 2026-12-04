// =============================================================================
// FILE: src/lib/sites/__tests__/repository-dispatch-fixture.ts — ONE `repository_dispatch` DELIVERY FROM VERCEL FOR GITHUB,
// AS DOCUMENTED (V2a 1·8b, 2026-12-04).
//
// RECORDED FROM THE DOCUMENTATION, NOT FROM A DELIVERY: the envelope from docs.github.com webhook-events-and-payloads
// § repository_dispatch (`action` = the event type, `branch`, `client_payload`, plus the common `repository`,
// `installation`, `organization`, `sender`); the client_payload from vercel/repository-dispatch (`data/common.ts`:
// project {id, name}, environment, git {ref, sha, shortSha}; `data/deployment.ts`: a status event adds url, id, alias,
// state; an error event adds error and state, with NO id and NO url), read 2026-12-04. The values are the stuck pilot row
// of 2026-12-04 (dpl_6EoUqhN7CBvY3mYG2pfpScCaJ6iU). REPLACE with the Fleet App's first real dispatch from Recent
// deliveries: `sender.login` (`vercel[bot]`), the environment's exact value and the URL's form are confirmed only then.
// =============================================================================

export const DISPATCH_REPOSITORY_ID = 1002
export const DISPATCH_SHA = 'd8af30eadd33f675528401e65c888f016effccc2'
export const DISPATCH_PROJECT = 'prj_pENDEpHx6NfR9themnOddCP5lfRq'
export const DISPATCH_DEPLOYMENT = 'dpl_6EoUqhN7CBvY3mYG2pfpScCaJ6iU'
export const DISPATCH_REF = 'studio/9969618a-5a96-4670-95b3-bb6e17663d24'

export type DispatchOptions = { type?: string; repositoryId?: number; installationId?: number; sender?: string; environment?: string;
  sha?: string; ref?: string; owner?: string; projectId?: string; deploymentId?: string | null; url?: string | null }

/** A `repository_dispatch` delivery Vercel's GitHub App sent to a FrrataGit site repository. */
export function repositoryDispatchFixture(o: DispatchOptions = {}) {
  const type = o.type ?? 'vercel.deployment.success', owner = o.owner ?? 'FrrataGit', name = 'site-d70576bf'
  const sha = o.sha ?? DISPATCH_SHA
  const failure = type === 'vercel.deployment.error' || type === 'vercel.deployment.failed'
  const state = type.replace('vercel.deployment.', '')
  const deploymentId = o.deploymentId === undefined ? (failure ? null : DISPATCH_DEPLOYMENT) : o.deploymentId
  const url = o.url === undefined ? (failure ? null : 'https://site-d70576bf-q4ryv4bws-frrata-sites.vercel.app') : o.url
  return {
    action: type,
    branch: 'main',
    client_payload: {
      project: { id: o.projectId ?? DISPATCH_PROJECT, name },
      environment: o.environment ?? 'preview',
      git: { ref: o.ref ?? DISPATCH_REF, sha, shortSha: sha.slice(0, 7) },
      ...(deploymentId === null ? {} : { id: deploymentId }),
      ...(url === null ? {} : { url }),
      ...(failure ? { error: 'Command "npm run build" exited with 1', state: { type: state, ...(state === 'failed' ? { detail: 'deployment_failed' } : {}) } }
        : { alias: ['site-d70576bf-git-studio-9969618a-5a96-4670-7dfc49-frrata-sites.vercel.app'], state: { type: state } }),
    },
    repository: { id: o.repositoryId ?? DISPATCH_REPOSITORY_ID, name, full_name: `${owner}/${name}`, private: true,
      owner: { login: owner, id: 250000001, type: 'Organization' } },
    organization: { login: owner, id: 250000001 },
    enterprise: null,
    sender: { login: o.sender ?? 'vercel[bot]', id: 35613825, type: 'Bot', avatar_url: 'https://avatars.githubusercontent.com/in/8329?v=4' },
    installation: { id: o.installationId ?? 185265402, node_id: 'MDIzOkludGVncmF0aW9uSW5zdGFsbGF0aW9uMQ==' },
  }
}
