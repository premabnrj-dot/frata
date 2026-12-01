// =============================================================================
// FILE: src/lib/sites/__tests__/deployment-status-fixture.ts — ONE `deployment_status` DELIVERY, AS GITHUB DOCUMENTS IT
// (V2a 1·8; plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut).
//
// RECORDED FROM THE DOCUMENTATION, NOT FROM A DELIVERY: shaped 2026-12-01 from GitHub's REST description
// (`github/rest-api-description` main, info 1.1.4, `x-webhooks.deployment-status-created` →
// `components.schemas.webhook-deployment-status-created`, its `simple-installation`, `repository-webhooks` and
// `simple-user`) and github/docs `webhook-events-and-payloads.md` (frata-integrations reference/platform.md § GitHub,
// the deployment_status rows). Every field the schema marks required is here; URLs and node ids are placeholders.
// REPLACE AT SPIKE 1·0 with the Fleet App's first real delivery from Recent deliveries (the body and its headers, ids
// kept, nothing secret in it), then re-run the tests: the pins (installation 185265402, `deployment.creator.login`
// `vercel[bot]`, the environment "Preview" or "Preview – <project>") and the body cap are confirmed only then.
// =============================================================================

export const FIXTURE_REPOSITORY_ID = 1001
export const FIXTURE_SHA = 'c'.repeat(40)

const user = (login: string, id: number, type: 'User' | 'Bot' | 'Organization') => ({
  login, id, node_id: 'MDQ6VXNlcjE=', avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`, gravatar_id: '',
  url: `https://api.github.com/users/${login}`, html_url: `https://github.com/${login}`,
  followers_url: `https://api.github.com/users/${login}/followers`, following_url: `https://api.github.com/users/${login}/following{/other_user}`,
  gists_url: `https://api.github.com/users/${login}/gists{/gist_id}`, starred_url: `https://api.github.com/users/${login}/starred{/owner}{/repo}`,
  subscriptions_url: `https://api.github.com/users/${login}/subscriptions`, organizations_url: `https://api.github.com/users/${login}/orgs`,
  repos_url: `https://api.github.com/users/${login}/repos`, events_url: `https://api.github.com/users/${login}/events{/privacy}`,
  received_events_url: `https://api.github.com/users/${login}/received_events`, type, user_view_type: 'public', site_admin: false,
})

const vercelApp = {
  id: 8329, slug: 'vercel', node_id: 'MDM6QXBwODMyOQ==', owner: user('vercel', 14985020, 'Organization'), name: 'Vercel',
  description: 'Vercel for GitHub', external_url: 'https://vercel.com', html_url: 'https://github.com/apps/vercel',
  created_at: '2018-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', permissions: { deployments: 'write', contents: 'read', metadata: 'read' }, events: ['push'],
}

const repo = (name: string, id: number) => {
  const full = `FrrataGit/${name}`, api = `https://api.github.com/repos/${full}`
  return {
    id, node_id: 'R_kgDOAAAAAA', name, full_name: full, private: true, owner: user('FrrataGit', 250000001, 'Organization'),
    html_url: `https://github.com/${full}`, description: null, fork: false, url: api,
    forks_url: `${api}/forks`, keys_url: `${api}/keys{/key_id}`, collaborators_url: `${api}/collaborators{/collaborator}`, teams_url: `${api}/teams`,
    hooks_url: `${api}/hooks`, issue_events_url: `${api}/issues/events{/number}`, events_url: `${api}/events`, assignees_url: `${api}/assignees{/user}`,
    branches_url: `${api}/branches{/branch}`, tags_url: `${api}/tags`, blobs_url: `${api}/git/blobs{/sha}`, git_tags_url: `${api}/git/tags{/sha}`,
    git_refs_url: `${api}/git/refs{/sha}`, trees_url: `${api}/git/trees{/sha}`, statuses_url: `${api}/statuses/{sha}`, languages_url: `${api}/languages`,
    stargazers_url: `${api}/stargazers`, contributors_url: `${api}/contributors`, subscribers_url: `${api}/subscribers`, subscription_url: `${api}/subscription`,
    commits_url: `${api}/commits{/sha}`, git_commits_url: `${api}/git/commits{/sha}`, comments_url: `${api}/comments{/number}`,
    issue_comment_url: `${api}/issues/comments{/number}`, contents_url: `${api}/contents/{+path}`, compare_url: `${api}/compare/{base}...{head}`,
    merges_url: `${api}/merges`, archive_url: `${api}/{archive_format}{/ref}`, downloads_url: `${api}/downloads`, issues_url: `${api}/issues{/number}`,
    pulls_url: `${api}/pulls{/number}`, milestones_url: `${api}/milestones{/number}`, notifications_url: `${api}/notifications{?since,all,participating}`,
    labels_url: `${api}/labels{/name}`, releases_url: `${api}/releases{/id}`, deployments_url: `${api}/deployments`,
    created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z', pushed_at: '2026-12-01T10:00:00Z',
    git_url: `git://github.com/${full}.git`, ssh_url: `git@github.com:${full}.git`, clone_url: `https://github.com/${full}.git`, svn_url: `https://github.com/${full}`,
    homepage: null, size: 120, stargazers_count: 0, watchers_count: 0, language: 'TypeScript', has_issues: false, has_projects: false,
    has_downloads: true, has_wiki: false, has_pages: false, has_discussions: false, forks_count: 0, mirror_url: null, archived: false,
    disabled: false, open_issues_count: 0, license: null, allow_forking: false, is_template: false, web_commit_signoff_required: false,
    topics: [], visibility: 'private', forks: 0, open_issues: 0, watchers: 0, default_branch: 'main',
  }
}

export type FixtureOptions = { statusId?: number; deploymentId?: number; state?: string; repositoryId?: number; installationId?: number;
  creator?: string; environment?: string; sha?: string; ref?: string; owner?: string; environmentUrl?: string | null }

/** A `deployment_status` delivery (action `created`) for a Preview build Vercel made of a `studio/*` branch. */
export function deploymentStatusFixture(o: FixtureOptions = {}) {
  const statusId = o.statusId ?? 31000000001, deploymentId = o.deploymentId ?? 3100000001, state = o.state ?? 'success'
  const environment = o.environment ?? 'Preview', sha = o.sha ?? FIXTURE_SHA, ref = o.ref ?? 'studio/c9000000-0000-0000-0000-0000000000b1'
  const r = repo('site-c9000000', o.repositoryId ?? FIXTURE_REPOSITORY_ID)
  if (o.owner) { r.owner = user(o.owner, 1, 'Organization'); r.full_name = `${o.owner}/${r.name}` }
  const creator = user(o.creator ?? 'vercel[bot]', 35613825, 'Bot')
  const depUrl = `${r.url}/deployments/${deploymentId}`
  const envUrl = o.environmentUrl === undefined ? 'https://site-c9000000-git-studio-c9000000-team.vercel.app' : o.environmentUrl
  return {
    action: 'created',
    deployment_status: {
      url: `${depUrl}/statuses/${statusId}`, id: statusId, node_id: 'DES_kwDOAAAAAA', state, creator,
      description: state === 'success' ? 'Deployment has completed' : '', environment,
      target_url: 'https://vercel.com/frrata-sites/site-c9000000/AbCdEfGhIjKlMnOpQrStUvWxYz12',
      created_at: '2026-12-01T10:01:00Z', updated_at: '2026-12-01T10:01:00Z', deployment_url: depUrl, repository_url: r.url,
      ...(envUrl === null ? {} : { environment_url: envUrl }),
      log_url: 'https://vercel.com/frrata-sites/site-c9000000/AbCdEfGhIjKlMnOpQrStUvWxYz12', performed_via_github_app: vercelApp,
    },
    deployment: {
      url: depUrl, id: deploymentId, node_id: 'DE_kwDOAAAAAA', task: 'deploy', original_environment: environment,
      environment, description: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:01:00Z',
      statuses_url: `${depUrl}/statuses`, repository_url: r.url, creator, sha, ref, payload: {},
      transient_environment: false, production_environment: false, performed_via_github_app: vercelApp,
    },
    check_run: null,
    workflow: null,
    workflow_run: null,
    repository: r,
    organization: { login: r.owner.login, id: r.owner.id, node_id: r.owner.node_id, url: `https://api.github.com/orgs/${r.owner.login}`,
      repos_url: `https://api.github.com/orgs/${r.owner.login}/repos`, events_url: `https://api.github.com/orgs/${r.owner.login}/events`,
      hooks_url: `https://api.github.com/orgs/${r.owner.login}/hooks`, issues_url: `https://api.github.com/orgs/${r.owner.login}/issues`,
      members_url: `https://api.github.com/orgs/${r.owner.login}/members{/member}`, public_members_url: `https://api.github.com/orgs/${r.owner.login}/public_members{/member}`,
      avatar_url: r.owner.avatar_url, description: null },
    sender: creator,
    installation: { id: o.installationId ?? 185265402, node_id: 'MDIzOkludGVncmF0aW9uSW5zdGFsbGF0aW9uMQ==' },
  }
}
