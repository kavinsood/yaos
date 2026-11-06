// Independent reference for the harness's EOF typing followed by an outside overwrite.
// No production merge/diff imports. A rolling LCS table describes all minimum
// line-edit alignments. Only the final overlapping hunk keeps the editor side;
// the preceding disk hunks remain intact (DESIGN f.3). Matching alternatives
// stay as offsets, so repeated blank lines never expand into copies of a big note.
import assert from 'node:assert/strict';
const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const ends = rows => { let n = 0; return rows.map(s => n += s.length); };
function boundedWholeEditor(b, d, editor, minimumEditDistance) {
 if (minimumEditDistance <= 2000) return null;
 // Recorded bounded-diff contract: after a 2,000-line distance overflow,
 // only lines unique on both sides can anchor a finer partition. With no
 // such anchors or shared end lines the entire replacement is one conflict.
 const counts = rows => { const out = new Map(); for (const line of rows) out.set(line,(out.get(line)??0)+1); return out; };
 const bc=counts(b),dc=counts(d);
 assert.ok(b[0]!==d[0] && b.at(-1)!==d.at(-1), 'bounded outside merge with shared end lines needs a separate reference');
 assert.ok(![...bc].some(([line,n])=>n===1&&dc.get(line)===1), 'bounded outside merge with unique anchors needs a separate reference');
 return { conflict:true, exact:editor, boundedDiff:{minimumEditDistance,lineDistanceBudget:2000,uniqueAnchors:0} };
}
export function outsideMergeModel(base, disk, editor) {
 assert.ok(editor.startsWith(base) && editor.length > base.length, 'outside-overlap model requires known EOF typing over the pre-write disk');
 assert.ok(!editor.slice(base.length).includes('\n'), 'outside-overlap model requires a single-line typing token');
 if (disk === editor || disk === base) return { conflict: false, exact: editor };
 if (disk.startsWith(base) || Math.max(base.length,disk.length,editor.length) > 2*1024*1024) return { conflict: true, exact: editor };
 const b = lines(base), d = lines(disk), be = ends(b), de = ends(d);
 const coarse=boundedWholeEditor(b,d,editor,Math.abs(b.length-d.length));
 if(coarse)return coarse;
 // An unterminated last line is the editor's changed line. Generated blob
 // replacements never contain its unique typing token. Refuse an unsupported
 // shape rather than guessing how additional interior conflicts resolve.
 assert.ok(base.endsWith('\n') || !d.includes(b.at(-1)), 'outside-overlap replacement must change the terminal editor line');
 assert.ok(b.length*d.length <= 10_000_000, 'independent outside-overlap reference exceeds its bounded LCS budget');
 let prev = new Uint32Array(d.length+1), longest = 0, anchors = [];
 for (let i=0;i<b.length;i++) {
  const next = new Uint32Array(d.length+1);
  for (let j=0;j<d.length;j++) {
   if (b[i] === d[j]) {
    const score = prev[j]+1; next[j+1]=score;
    if (score>longest) { longest=score; anchors=[]; }
    if (score===longest) anchors.push([be[i],de[j]]);
   } else next[j+1]=Math.max(prev[j+1],next[j]);
  }
  prev=next;
 }
 const bounded=boundedWholeEditor(b,d,editor,b.length+d.length-2*longest);
 if(bounded)return bounded;
 if (!longest) return { conflict: true, exact: editor };
 return { conflict: true, base, disk, editor, anchors };
}
export function matchesOutsideMerge(model, text) {
 if (typeof model.exact === 'string') return text===model.exact;
 return model.anchors.some(([b,d]) => text.length===d+model.editor.length-b &&
  text.startsWith(model.disk.slice(0,d)) && text.endsWith(model.editor.slice(b)));
}
