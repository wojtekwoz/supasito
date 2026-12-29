/** Evidence from local entry points. No network request or execution of the site's JavaScript. */
export type ReadinessSources = { robotsRoute?: string | null; sampleDetails?: boolean; llms: boolean; robots: string | null; sitemap: boolean; pages: string[] };
export type Audit = {
  sampleDetails?: boolean;
  score: number;
  status: "ready" | "needs-work" | "not-ready";
  checks: { id: string; label: string; explanation: string; passed: boolean; fix: string }[];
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
    return !rules.some((r) => /^disallow:(?:\/\**|\*+)\$?$/.test(r));
  });
}

// Recognize literal Next.js MetadataRoute.Robots rules without executing site code.
// Dynamic expressions are unknown and must never count as confirmed access.
function nextRobots(source?: string | null): string | null {
  if (!source) return null;
  const lines: string[] = [];
  for (const group of source.match(/\{[^{}]*\buserAgent\s*:[^{}]*\}/g) ?? []) {
    const properties = [...group.matchAll(/\b(userAgent|allow|disallow)\s*:\s*(\[[^\]]*\]|"[^"]*"|'[^']*')/g)];
    if (properties.length !== (group.match(/\b(?:userAgent|allow|disallow)\s*:/g) ?? []).length) return null;
    for (const key of ["userAgent", "allow", "disallow"]) {
      const value = properties.find((m) => m[1] === key)?.[2];
      if (!value) continue;
      for (const [, v] of value.matchAll(/["']([^"']*)["']/g)) lines.push((key === "userAgent" ? "User-agent" : key) + ": " + v);
    }
  }
  return lines.length ? lines.join("\n") : null;
}

function hasMetadata(source: string): boolean {
  const tags = source.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (key: RegExp) => tags.some((tag) => key.test(tag) && /\bcontent\s*=\s*["'][^"'\s]/i.test(tag));
  const title = /<title\b[^>]*>\s*[^<\s]/i.test(source);
  const description = meta(/\bname\s*=\s*["']description["']/i);
  const graph = meta(/\b(?:property|name)\s*=\s*["']og:[^"']+/i);
  // Next's exported metadata is rendered into the document head on the server.
  // Ignore braces in string templates such as the starter’s title template.
  const literals = source.replace(/(["'`])(?:\\[\s\S]|(?!\1)[^\\])*\1/g, '""');
  const metadata = literals.match(/export\s+const\s+metadata\b[^=]*=\s*\{(?:[^{}]|\{[^{}]*\})*\}/i)?.[0] ?? "";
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
  const robots = input.robots ?? nextRobots(input.robotsRoute);
  const check = (id: string, label: string, explanation: string, passed: boolean, fix: string) => ({ id, label, explanation, passed, fix: passed ? "" : fix });
  const checks = [
    check("llms", "Guide for AI assistants (llms.txt)", "Helps ChatGPT, Claude and Perplexity understand what you offer.", input.llms, "Add /llms.txt with a short site summary and links to key pages."),
    check("robots", "AI crawler access (robots.txt)", "Lets AI assistants read your public pages. Keep restrictions you intended.", allowsCrawlers(robots), "Allow GPTBot, ClaudeBot and PerplexityBot on public pages in /robots.txt."),
    check("sitemap", "List of public pages (sitemap)", "Helps search services find your pages.", input.sitemap, "Create /sitemap.xml listing the canonical URLs of public pages."),
    check("schema", "Structured business info (JSON-LD)", "Helps search and AI read your services and pricing.", /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["']/i.test(source),
      "Add a JSON-LD script to the main page or layout using verified business details."),
    check("metadata", "Link previews", "Shows a title and description when someone shares a page.", hasMetadata(source), "Set a page title, meta description and Open Graph tags in the main layout."),
    check("content", "Readable page text", "Helps services read your page without running scripts.", pages.some(hasContent), "Render the main page copy as static or server-rendered HTML so it works without JavaScript."),
  ];
  const score = Math.round(100 * checks.filter((c) => c.passed).length / checks.length);
  return { score, sampleDetails: input.sampleDetails, status: score >= 80 && checks[1].passed ? "ready" : score >= 50 ? "needs-work" : "not-ready", checks };
}

export function auditPrompt(audit: Audit): string {
  return ["Improve AI visibility for this site. Ask me before changing crawler access.", ...audit.checks.filter((c) => !c.passed && c.id !== "robots").map((c) => "- " + c.fix),
    "Check existing generated routes first. Keep private pages private, verify the result locally and do not publish."].join("\n");
}
