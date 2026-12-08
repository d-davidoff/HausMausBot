// Linear tracker adapter using Linear's GraphQL API via Node's built-in fetch (zero deps).

const ENDPOINT = "https://api.linear.app/graphql";

export function createLinearTracker({ config, marker }) {
  const linearCfg = config.tracker?.linear || {};
  const apiKeyEnv = linearCfg.api_key_env || "LINEAR_API_KEY";
  const teamKey = linearCfg.team || "";

  async function gql(query, variables = {}) {
    const apiKey = process.env[apiKeyEnv];
    if (!apiKey) {
      throw new Error(`Linear API key missing: set ${apiKeyEnv} in your environment`);
    }
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: apiKey,
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Linear API HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const json = await res.json();
    if (json.errors && json.errors.length > 0) {
      throw new Error(`Linear API error: ${json.errors.map((e) => e.message).join("; ")}`);
    }
    return json.data;
  }

  let cachedOperator = null;

  async function resolveTeam(key) {
    const data = await gql(`query { teams { nodes { id key name } } }`);
    const teams = data.teams?.nodes || [];
    if (teams.length === 0) {
      throw new Error("No Linear teams accessible with this API key");
    }
    if (!key) return teams[0];
    const found = teams.find((t) => t.key.toLowerCase() === key.toLowerCase());
    if (!found) {
      throw new Error(
        `Linear team ${JSON.stringify(key)} not found (available: ${teams.map((t) => t.key).join(", ")})`,
      );
    }
    return found;
  }

  async function resolveLabelIds(names, teamId) {
    const wanted = names.filter(Boolean);
    if (wanted.length === 0) return new Map();
    const data = await gql(
      `query ($teamId: String!) {
        issueLabels(first: 250) { nodes { id name team { id } } }
        team(id: $teamId) { labels(first: 250) { nodes { id name } } }
      }`,
      { teamId },
    );
    const byName = new Map();
    for (const l of data.issueLabels?.nodes || []) {
      if (!l.team || l.team.id === teamId) {
        byName.set(l.name.toLowerCase(), l.id);
      }
    }
    for (const l of data.team?.labels?.nodes || []) {
      byName.set(l.name.toLowerCase(), l.id);
    }
    const result = new Map();
    for (const name of wanted) {
      const id = byName.get(name.toLowerCase());
      if (id) result.set(name, id);
    }
    return result;
  }

  async function fetchRawIssue(id) {
    const data = await gql(
      `query ($id: String!) {
        issue(id: $id) {
          id
          identifier
          title
          description
          url
          state { name type }
          team { id key }
          creator { name displayName email }
          labels { nodes { id name } }
          comments(first: 100) {
            nodes {
              body
              createdAt
              user { name displayName email }
            }
          }
        }
      }`,
      { id: String(id) },
    );
    if (!data.issue) {
      throw new Error(`Linear issue ${id} not found`);
    }
    return data.issue;
  }

  function userHandle(u) {
    return u?.displayName || u?.name || u?.email || "unknown";
  }

  return {
    type: "linear",

    async operator() {
      if (cachedOperator === null) {
        const data = await gql(`query { viewer { name displayName email } }`);
        cachedOperator = userHandle(data.viewer);
      }
      return cachedOperator;
    },

    async listQueued(queueLabel) {
      const filter = {
        labels: { name: { eq: queueLabel } },
        state: { type: { nin: ["completed", "canceled"] } },
      };
      if (teamKey) {
        filter.team = { key: { eq: teamKey } };
      }
      const data = await gql(
        `query ($filter: IssueFilter) {
          issues(filter: $filter, first: 200) {
            nodes { identifier number title }
          }
        }`,
        { filter },
      );
      const nodes = data.issues?.nodes || [];
      nodes.sort((a, b) => a.number - b.number);
      return nodes.map((i) => ({ id: i.identifier, title: i.title }));
    },

    async getIssue(id) {
      const issue = await fetchRawIssue(id);
      const stateType = issue.state?.type || "unstarted";
      const closed = stateType === "completed" || stateType === "canceled";
      return {
        id: issue.identifier,
        title: issue.title,
        body: issue.description || "",
        author: userHandle(issue.creator),
        labels: (issue.labels?.nodes || []).map((l) => l.name),
        state: closed ? "CLOSED" : "OPEN",
        url: issue.url,
        comments: (issue.comments?.nodes || []).map((c) => ({
          author: userHandle(c.user),
          body: c.body || "",
          createdAt: c.createdAt,
        })),
      };
    },

    async comment(id, body) {
      const issue = await fetchRawIssue(id);
      await gql(
        `mutation ($issueId: String!, $body: String!) {
          commentCreate(input: { issueId: $issueId, body: $body }) { success }
        }`,
        { issueId: issue.id, body: `${marker}\n${body}` },
      );
    },

    async editLabels(id, { add = null, remove = null } = {}) {
      const issue = await fetchRawIssue(id);
      const addNames = add ? add.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const removeSet = new Set(
        remove ? remove.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [],
      );
      const resolved = await resolveLabelIds(addNames, issue.team.id);
      const nextIds = new Set(
        (issue.labels?.nodes || [])
          .filter((l) => !removeSet.has(l.name.toLowerCase()))
          .map((l) => l.id),
      );
      for (const name of addNames) {
        const lid = resolved.get(name);
        if (lid) nextIds.add(lid);
      }
      await gql(
        `mutation ($id: String!, $labelIds: [String!]!) {
          issueUpdate(id: $id, input: { labelIds: $labelIds }) { success }
        }`,
        { id: issue.id, labelIds: [...nextIds] },
      );
    },

    async createIssue({ title, body, label }) {
      const team = await resolveTeam(teamKey);
      const labelMap = label ? await resolveLabelIds([label], team.id) : new Map();
      const labelIds = label && labelMap.has(label) ? [labelMap.get(label)] : undefined;
      const data = await gql(
        `mutation ($input: IssueCreateInput!) {
          issueCreate(input: $input) {
            issue { identifier url }
          }
        }`,
        { input: { teamId: team.id, title, description: body, ...(labelIds ? { labelIds } : {}) } },
      );
      const created = data.issueCreate.issue;
      return { id: created.identifier, url: created.url };
    },

    async closeOrComplete(id) {
      const issue = await fetchRawIssue(id);
      const data = await gql(
        `query ($teamId: String!) {
          team(id: $teamId) { states { nodes { id type } } }
        }`,
        { teamId: issue.team.id },
      );
      const done = (data.team?.states?.nodes || []).find((s) => s.type === "completed");
      if (!done) return;
      await gql(
        `mutation ($id: String!, $stateId: String!) {
          issueUpdate(id: $id, input: { stateId: $stateId }) { success }
        }`,
        { id: issue.id, stateId: done.id },
      );
    },
  };
}
