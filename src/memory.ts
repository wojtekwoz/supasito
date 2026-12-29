export const memoryFields = [
  ["Business & Offer", "What do you sell, to whom, and at what price?"],
  ["Brand Voice & Tone", "Plain, warm, no jargon."],
  ["Design & Layout Guardrails", "Keep our typefaces, colors and navigation intact."],
  ["Agent-Ready Rules", "Keep llms.txt and JSON-LD in sync when pricing or services change."],
] as const;

// Edit only the named sections. Leave preambles, unrelated rules and fenced examples alone.
function sections(markdown: string) {
  const headings: { heading: string; start: number; end: number }[] = [];
  let fence = "";
  for (const match of markdown.matchAll(/^.*$/gm)) {
    const line = match[0];
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker?.startsWith(fence) && fence) fence = "";
    else if (!fence && /^#{1,2}\s/.test(line)) {
      if (headings.length) headings[headings.length - 1].end = match.index;
      headings.push({ heading: line.trim(), start: match.index + line.length, end: markdown.length });
    }
  }
  return memoryFields.map(([name]) => headings.find((h) => h.heading === "## " + name));
}

export function readMemory(markdown: string): string[] {
  return sections(markdown).map((s) => s ? markdown.slice(s.start, s.end).trim() : "");
}

export function writeMemory(markdown: string, values: string[]): string {
  const nl = markdown.includes("\r\n") ? "\r\n" : "\n";
  const found = sections(markdown);
  const edits = found.flatMap((s, i) => s && values[i].trim() !== markdown.slice(s.start, s.end).trim()
    ? [{ ...s, value: values[i].trim() }] : []);
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    markdown = markdown.slice(0, start) + nl + value + nl + (end < markdown.length ? nl : "") + markdown.slice(end);
  }
  memoryFields.forEach(([name], i) => {
    if (!found[i] && values[i].trim()) {
      if (markdown) markdown += markdown.endsWith(nl) ? nl : nl + nl;
      markdown += "## " + name + nl + values[i].trim() + nl;
    }
  });
  return markdown;
}
