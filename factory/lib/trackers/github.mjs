// GitHub Issues tracker adapter backed by the `gh` CLI.

export function createGitHubTracker({ run, marker }) {
  function gh(...args) {
    return run(["gh", ...args]).stdout;
  }

  function ghJson(...args) {
    return JSON.parse(gh(...args));
  }

  let cachedOperator = null;

  return {
    type: "github",

    async operator() {
      if (cachedOperator === null) {
        cachedOperator = gh("api", "user", "--jq", ".login").trim();
      }
      return cachedOperator;
    },

    async listQueued(queueLabel) {
      const issues = ghJson(
        "issue",
        "list",
        "--label",
        queueLabel,
        "--state",
        "open",
        "--limit",
        "200",
        "--json",
        "number,title",
      );
      issues.sort((a, b) => a.number - b.number);
      return issues.map((i) => ({ id: String(i.number), title: i.title }));
    },

    async getIssue(id) {
      const issue = ghJson(
        "issue",
        "view",
        String(id),
        "--json",
        "number,title,body,author,labels,state,url,comments",
      );
      return {
        id: String(issue.number),
        title: issue.title,
        body: issue.body || "",
        author: issue.author?.login || "unknown",
        labels: (issue.labels || []).map((l) => l.name),
        state: issue.state,
        url: issue.url,
        comments: (issue.comments || []).map((c) => ({
          author: c.author?.login || "unknown",
          body: c.body || "",
          createdAt: c.createdAt,
        })),
      };
    },

    async comment(id, body) {
      gh("issue", "comment", String(id), "--body", `${marker}\n${body}`);
    },

    async editLabels(id, { add = null, remove = null } = {}) {
      const args = ["issue", "edit", String(id)];
      if (add) args.push("--add-label", add);
      if (remove) args.push("--remove-label", remove);
      gh(...args);
    },

    async createIssue({ title, body, label }) {
      const args = ["issue", "create", "--title", title, "--body", body];
      if (label) args.push("--label", label);
      const url = gh(...args).trim();
      const match = url.match(/\/issues\/(\d+)$/);
      return { id: match ? match[1] : url, url };
    },

    async closeOrComplete() {
      // GitHub PRs with "Closes #<n>" close the issue automatically on merge.
    },
  };
}
