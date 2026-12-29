/** Evidence from local entry points. No network request or execution of the site's JavaScript. */
export type ReadinessSources = { llms: boolean; robots: string | null; sitemap: boolean; pages: string[] };
export type Audit = {
  score: number;
  status: "ready" | "needs-work" | "not-ready";
  checks: { id: string; label: string; passed: boolean; fix: string }[];
};

const crawlers = ["gptbot", "claudebot", "perplexitybot"];

function allowsCrawlers(text: string | null): boolean {
  if (!text) return false;
  // Consecutive user-agent lines share rules. Explicit bot groups override the wildcard.
  const groups: { agents: string[]; rules: string[] }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.split("#")[0].match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i);
    if (!match) continue;
    const [, directive, value] = match;
    const last = groups[groups.length - 1];
    if (directive.toLowerCase() === "user-agent") {
      if (!value) continue;
      if (!last || last.rules.length) groups.push({ agents: [value.toLowerCase()], rules: [] });
      else last.agents.push(value.toLowerCase());
    } else if (last) {
      last.rules.push(directive.toLowerCase() + ":" + value);
    }
  }
  return groups.length > 0 && crawlers.every((bot) => {
    const specific = groups.filter((g) => g.agents.includes(bot));
    const applicable = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
    const rules = applicable.flatMap((g) => g.rules);
    return !rules.some((r) => /^disallow:(?:\/\**|\*+)\$?$/.test(r)) || rules.includes("allow:/");
  });
}

function hasMetadata(source: string): boolean {
  const tags = source.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (key: RegExp) => tags.some((tag) => key.test(tag) && /\bcontent\s*=\s*["'][^"'\s]/i.test(tag));
  const title = /<title\b[^>]*>\s*[^<\s]/i.test(source);
  const description = meta(/\bname\s*=\s*["']description["']/i);
  const graph = meta(/\b(?:property|name)\s*=\s*["']og:[^"']+/i);
  // Next's exported metadata is rendered into the document head on the server.
  const metadata = source.match(/export\s+const\s+metadata\b[^=]*=\s*\{(?:[^{}]|\{[^{}]*\})*\}/i)?.[0] ?? "";
  return (title || /\btitle\s*:\s*[^\s,}]/.test(metadata))
    && (description || /\bdescription\s*:\s*[^\s,}]/.test(metadata))
    && (graph || /\bopenGraph\s*:/.test(metadata));
}

function hasContent(source: string): boolean {
  const visible = source.replace(/<(head|title|script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  const body = visible.match(/<body\b[^>]*>([\s\S]*)/i)?.[1] ?? visible;
  // Only count text inside markup, not function declarations or an empty React mount point.
  return [...body.matchAll(/>([^<>{}]+)</g)].some(([, text]) =>
    /[\p{L}\p{N}]/u.test(text) && !/^(?:loading\b|(?:please )?(?:enable|turn on) javascript|you need to enable javascript)/i.test(text.trim()));
}

export function auditAgentReadiness(input: ReadinessSources): Audit {
  const pages = input.pages.map((p) => p.replace(/<!--[\s\S]*?-->/g, ""));
  const source = pages.join("\n");
  const check = (id: string, label: string, passed: boolean, fix: string) => ({ id, label, passed, fix: passed ? "" : fix });
  const checks = [
    check("llms", "llms.txt", input.llms, "Add /llms.txt with a short site summary and links to key pages."),
    check("robots", "AI crawler access", allowsCrawlers(input.robots), "Allow GPTBot, ClaudeBot and PerplexityBot on public pages in /robots.txt."),
    check("sitemap", "Sitemap", input.sitemap, "Create /sitemap.xml listing the canonical URLs of public pages."),
    check("schema", "Structured data", /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["']/i.test(source),
      "Add a JSON-LD script to the main page or layout using verified business details."),
    check("metadata", "Page metadata", hasMetadata(source), "Set a page title, meta description and Open Graph tags in the main layout."),
    check("content", "Readable content", pages.some(hasContent), "Render the main page copy as static or server-rendered HTML so it works without JavaScript."),
  ];
  const score = Math.round(100 * checks.filter((c) => c.passed).length / checks.length);
  return { score, status: score >= 80 ? "ready" : score >= 50 ? "needs-work" : "not-ready", checks };
}

export function auditPrompt(audit: Audit): string {
  return ["Fix the Agent-Ready checks for this site.", ...audit.checks.filter((c) => !c.passed).map((c) => "- " + c.fix),
    "Check existing generated routes first. Keep private pages private, verify the result locally and do not publish."].join("\n");
}
