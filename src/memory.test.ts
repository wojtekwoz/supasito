import assert from "node:assert/strict";
import { readMemory, writeMemory } from "./memory.ts";

const original = "# Project\n\n## Conventions\nNo new packages.\n\n~~~md\n## Business & Offer\nExample\n~~~\n";
const values = ["Bakery\n- Loaf $5", "Warm", "Use serif type", "Update the sitemap"];
const saved = writeMemory(original, values);
assert.ok(saved.startsWith(original));
assert.deepEqual(readMemory(saved), values);
assert.equal(writeMemory(saved, readMemory(saved)), saved);
const raw = saved + "\n## Custom notes\nDo not change.\n";
const edit = writeMemory(raw, ["Coffee", "", values[2], values[3]]);
assert.ok(edit.startsWith(original) && edit.endsWith("## Custom notes\nDo not change.\n"));
assert.deepEqual(readMemory(edit), ["Coffee", "", values[2], values[3]]);
assert.equal(writeMemory("", ["", "", "", ""]), "");
console.log("Site Memory round trips passed");
