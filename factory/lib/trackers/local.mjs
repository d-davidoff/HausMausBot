// Local Markdown tracker adapter: reads/writes plain .md task files in factory/local-issues/.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const COMMENTS_HEADING = "## Factory Comments";

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, rest: raw, hasFrontmatter: false };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      meta[key] = val
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    } else {
      meta[key] = val.replace(/^["']|["']$/g, "");
    }
  }
  return { meta, rest: m[2], hasFrontmatter: true };
}

function serializeFrontmatter(meta) {
  const lines = ["---"];
  for (const [k, v] of Object.entries(meta)) {
    if (Array.isArray(v)) {
      lines.push(`${k}: [${v.join(", ")}]`);
    } else if (v !== undefined && v !== null && v !== "") {
      lines.push(`${k}: ${v}`);
    }
  }
  lines.push("---", "");
  return lines.join("\n");
}

function splitComments(rest) {
  const re = new RegExp(`^${COMMENTS_HEADING}\\r?\\n([\\s\\S]*)$`, "m");
  const m = rest.match(re);
  if (!m) return { bodyPart: rest.trim(), comments: [] };
  const bodyPart = rest.slice(0, m.index).trim();
  const block = m[1];
  const comments = [];
  const headerRe = /^### ([^,\n]+),\s*([^\n]+)\r?\n([\s\S]*?)(?=^### |$)/gm;
  let match;
  while ((match = headerRe.exec(block)) !== null) {
    comments.push({
      author: match[1].trim().replace(/^@/, ""),
      createdAt: match[2].trim(),
      body: match[3].trim(),
    });
  }
  return { bodyPart, comments };
}

function slugify(title) {
  const words = (title.toLowerCase().match(/[a-z0-9]+/g) || []).slice(0, 4);
  return words.join("-") || "task";
}

export function createLocalTracker({ repo, config, run, marker }) {
  const inboxDir = path.resolve(repo, config.tracker?.local?.dir || "factory/local-issues");
  const queueLabel = config.labels?.queue || "factory";

  let cachedOperator = null;

  function resolveFile(id) {
    const str = String(id);
    if (str.endsWith(".md") && existsSync(str)) {
      return path.resolve(str);
    }
    const direct = path.join(inboxDir, `${str}.md`);
    if (existsSync(direct)) return direct;
    if (existsSync(inboxDir)) {
      const lower = `${str.toLowerCase()}.md`;
      const hit = readdirSync(inboxDir).find((f) => f.toLowerCase() === lower);
      if (hit) return path.join(inboxDir, hit);
    }
    return direct;
  }

  function parseFile(filePath, defaultAuthor) {
    const raw = readFileSync(filePath, "utf8");
    const id = path.basename(filePath, ".md");
    const { meta, rest } = parseFrontmatter(raw);
    const { bodyPart, comments } = splitComments(rest);

    const lines = bodyPart.split(/\r?\n/);
    let title = id;
    let bodyStart = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const h = lines[i].match(/^#\s+(.+)$/);
      if (h) {
        title = h[1].trim();
        const prefixRe = new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*`, "i");
        title = title.replace(prefixRe, "");
        bodyStart = i + 1;
        break;
      }
    }

    const bodyLines = lines.slice(bodyStart);
    const sourceLine = bodyLines.find((l) => /^Source:\s*https?:\/\//i.test(l.trim()));
    const url =
      meta.source ||
      (sourceLine ? sourceLine.trim().replace(/^Source:\s*/i, "") : `file://${filePath}`);

    const status = String(meta.status || "open").toUpperCase();
    // Plain .md files dropped into factory/local-issues/ without frontmatter default to queued.
    const labels = Array.isArray(meta.labels) ? meta.labels : [queueLabel];

    return {
      id,
      title,
      body: bodyLines.join("\n").trim(),
      author: meta.author || defaultAuthor,
      labels,
      state: status === "CLOSED" || status === "DONE" ? "CLOSED" : "OPEN",
      url,
      comments,
      meta,
      rest,
    };
  }

  return {
    type: "local",

    async operator() {
      if (cachedOperator === null) {
        const res = run(["git", "config", "user.name"], repo, false);
        cachedOperator =
          (res.returncode === 0 ? res.stdout.trim() : "") || process.env.USER || "local";
      }
      return cachedOperator;
    },

    async listQueued(label) {
      if (!existsSync(inboxDir)) return [];
      const op = await this.operator();
      const files = readdirSync(inboxDir)
        .filter((f) => f.endsWith(".md") && !f.startsWith("."))
        .sort();
      const queued = [];
      for (const f of files) {
        const parsed = parseFile(path.join(inboxDir, f), op);
        if (parsed.state === "OPEN" && parsed.labels.includes(label)) {
          queued.push({ id: parsed.id, title: parsed.title });
        }
      }
      return queued;
    },

    async getIssue(id) {
      const filePath = resolveFile(id);
      if (!existsSync(filePath)) {
        throw new Error(`local issue file not found: ${filePath}`);
      }
      const op = await this.operator();
      const parsed = parseFile(filePath, op);
      return {
        id: parsed.id,
        title: parsed.title,
        body: parsed.body,
        author: parsed.author,
        labels: parsed.labels,
        state: parsed.state,
        url: parsed.url,
        comments: parsed.comments,
      };
    },

    async comment(id, body) {
      const filePath = resolveFile(id);
      if (!existsSync(filePath)) {
        throw new Error(`local issue file not found: ${filePath}`);
      }
      const raw = readFileSync(filePath, "utf8");
      const ts = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
      const entry = `\n### factory, ${ts}\n\n${marker}\n${body.trim()}\n`;
      const hasSection = new RegExp(`^${COMMENTS_HEADING}$`, "m").test(raw);
      const next = hasSection
        ? `${raw.trimEnd()}\n${entry}`
        : `${raw.trimEnd()}\n\n${COMMENTS_HEADING}\n${entry}`;
      writeFileSync(filePath, next);
    },

    async editLabels(id, { add = null, remove = null } = {}) {
      const filePath = resolveFile(id);
      if (!existsSync(filePath)) return;
      const op = await this.operator();
      const parsed = parseFile(filePath, op);
      const labels = new Set(parsed.labels);
      for (const r of (remove || "").split(",").map((s) => s.trim()).filter(Boolean)) {
        labels.delete(r);
      }
      for (const a of (add || "").split(",").map((s) => s.trim()).filter(Boolean)) {
        labels.add(a);
      }
      const meta = {
        status: parsed.state === "CLOSED" ? "closed" : "open",
        ...parsed.meta,
        labels: [...labels],
      };
      writeFileSync(filePath, `${serializeFrontmatter(meta)}${parsed.rest.replace(/^\r?\n/, "")}`);
    },

    async createIssue({ title, body, label, fromFile = null }) {
      mkdirSync(inboxDir, { recursive: true });
      if (fromFile) {
        const src = path.resolve(fromFile);
        if (!existsSync(src)) {
          throw new Error(`markdown file not found: ${src}`);
        }
        const id = path.basename(src, ".md");
        const dest = path.join(inboxDir, `${id}.md`);
        if (path.resolve(src) !== path.resolve(dest)) {
          writeFileSync(dest, readFileSync(src, "utf8"));
        }
        return { id, url: `file://${dest}` };
      }
      const existing = readdirSync(inboxDir)
        .map((f) => f.match(/^L-(\d+)/))
        .filter(Boolean)
        .map((m) => Number(m[1]));
      const nextNum = (existing.length > 0 ? Math.max(...existing) : 0) + 1;
      const id = `L-${String(nextNum).padStart(3, "0")}-${slugify(title)}`;
      const dest = path.join(inboxDir, `${id}.md`);
      const labels = label ? [label] : [queueLabel];
      const content =
        `${serializeFrontmatter({ status: "open", labels })}` +
        `# ${title}\n\n${body.trim()}\n`;
      writeFileSync(dest, content);
      return { id, url: `file://${dest}` };
    },

    async closeOrComplete(id) {
      const filePath = resolveFile(id);
      if (!existsSync(filePath)) return;
      const op = await this.operator();
      const parsed = parseFile(filePath, op);
      const meta = { ...parsed.meta, status: "closed", labels: parsed.labels };
      writeFileSync(filePath, `${serializeFrontmatter(meta)}${parsed.rest.replace(/^\r?\n/, "")}`);
    },
  };
}
