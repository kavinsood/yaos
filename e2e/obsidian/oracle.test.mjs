import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptable, finalOk, transientCheck, World } from "./fileops.mjs";
import {checkModelFiles,writeExpectedText} from './stopped-oracle.mjs';
import {readFileSync} from 'node:fs';
import {nativePendingLoad,isPreviousTextDuringNativeLoad} from './switch-sample.mjs';

test('recorded native transition permits only the previous exact note before setViewData',()=>{
 const leaf='7c5402af2efb46f8',events=[
  {t:1055021,kind:'onUnloadFile',leaf,file:'old.md'},
  {t:1055022,kind:'onLoadFile',leaf,file:'large.md'},
 ];
 const expected=new Map([['old.md','old exact text'],['large.md','new exact text']]);
 const sample={path:'large.md',editor:'old exact text',nativePending:nativePendingLoad(events,leaf)};
 assert.equal(isPreviousTextDuringNativeLoad(sample,expected),true);
 for(const editor of ['','unrelated text','old truncated'])assert.equal(isPreviousTextDuringNativeLoad({...sample,editor},expected),false);
 assert.equal(isPreviousTextDuringNativeLoad({...sample,path:'another.md'},expected),false);
 assert.equal(isPreviousTextDuringNativeLoad({...sample,nativePending:null},expected),false);
 assert.equal(nativePendingLoad(events,'another-leaf'),null);
 events.push({t:1055086,kind:'setViewData',leaf,file:'large.md',clear:true});
 assert.equal(isPreviousTextDuringNativeLoad({...sample,nativePending:nativePendingLoad(events,leaf)},expected),false,'the same old text after loading remains a violation');
 assert.equal(isPreviousTextDuringNativeLoad({...sample,nativePending:{path:'large.md',previousPath:'unknown.md'}},expected),false);
});

test('stopped oracle rejects shutdown edits, extra files, missing files and raw-byte changes',()=>{
 const root=mkdtempSync(join(tmpdir(),'yaos-stopped-oracle-')),modelFile=join(tmpdir(),'yaos-stopped-model-'+process.pid+'.json');
 try{
  writeExpectedText(modelFile,new Map([['note.md','full input\n']]));const rows=JSON.parse(readFileSync(modelFile,'utf8'));
  writeFileSync(join(root,'note.md'),'full input\n');assert.deepEqual(checkModelFiles(root,rows),{files:1,matchesModel:true});
  writeFileSync(join(root,'note.md'),'full inpu\n');assert.throws(()=>checkModelFiles(root,rows),/shutdown changed note.md/);
  writeFileSync(join(root,'note.md'),'full input\n');writeFileSync(join(root,'extra.md'),'extra');assert.throws(()=>checkModelFiles(root,rows),/complete file list/);rmSync(join(root,'extra.md'));
  rmSync(join(root,'note.md'));assert.throws(()=>checkModelFiles(root,rows),/complete file list/);assert.deepEqual(checkModelFiles(root,[]),{files:0,matchesModel:true});
  const bytes=Buffer.from([0xff,0x00,0x80]);writeFileSync(join(root,'note.md'),bytes);
  const raw=[{path:'note.md',sha256:'ef192b7af54e943f206ab27075ec1805384c972c9959fc5820f1fa7d5268fcef'}];
  assert.deepEqual(checkModelFiles(root,raw),{files:1,matchesModel:true});
  // Both invalid UTF-8 bytes decode to the same replacement character; the raw hash must still differ.
  writeFileSync(join(root,'note.md'),Buffer.from([0xfe,0x00,0x80]));assert.throws(()=>checkModelFiles(root,raw),/shutdown changed note.md/);
 }finally{rmSync(root,{recursive:true,force:true});rmSync(modelFile,{force:true})}
});

const model = () => new World({ devs: {}, orig: new Map([["note.md", "original\n"]]), rng: () => 0, out: "", traceSrc: null, label: "oracle" });

test("reconnecting concurrent prefixes can precede complete local input, but never satisfy convergence", () => {
	const w = model(), remote = " zq147x589707", local = " zq146x651279";
	w.typed("note.md", local, "par"); w.typed("note.md", remote, "par");
	const lin = w.lineage.get("note.md"), e = w.model.get("note.md");
	for (let n = 1; n < remote.length; n++) {
		const text = "original\n" + remote.slice(0, n) + local;
		assert.equal(acceptable(text, lin), true);
		assert.equal(finalOk(e, text), false, "partial remote input cannot pass the final oracle");
	}
	for (const suffix of [remote + local, local + remote]) assert.equal(finalOk(e, "original\n" + suffix), true);
	for (const text of ["", "another note\n" + remote + local, "original\n zq147ALIEN" + local,
		"original\n zq147" + local + remote, "original\n zq147" + local + "x589707",
		"original\n" + local + local, "original\n zq147" + local.slice(1)]) assert.equal(acceptable(text, lin), false);
	const sequential = model(); sequential.typed("note.md", remote); sequential.typed("note.md", local);
	assert.equal(acceptable("original\n zq147" + local, sequential.lineage.get("note.md")), false);
});

test("native link rewrites of an offline peer's earlier version are transient, never final", () => {
	const w = new World({ devs: {}, orig: new Map([["system.md", "[[system]] [[system|alias]] [[system#heading]]\n"]]), out: "", traceSrc: null });
	w.typed("system.md", " mandatory", "must");
	w.rename("system.md", "renamed.md");
	const rewritten = "[[renamed]] [[renamed|alias]] [[renamed#heading]]\n";
	assert.equal(acceptable(rewritten, w.lineage.get("renamed.md")), true);
	assert.equal(acceptable(rewritten + " mandatory", w.lineage.get("renamed.md")), true);
	assert.equal(finalOk(w.model.get("renamed.md"), rewritten), false, "the offline edit must converge");
	assert.equal(finalOk(w.model.get("renamed.md"), rewritten + " mandatory"), true);
	for (const text of ["", rewritten.slice(1), rewritten + " alien", rewritten.replace("alias", "wrong")]) {
		assert.equal(acceptable(text, w.lineage.get("renamed.md")), false);
	}
	w.rename("renamed.md", "again.md");
	const again = rewritten.replaceAll("[[renamed", "[[again");
	assert.equal(acceptable(again, w.lineage.get("again.md")), true);
	assert.equal(finalOk(w.model.get("again.md"), again), false);
});

test("compact link history matches exhaustive whole-note rewrite choices", () => {
	const original = "[[a]] [[a|alias]] [[a#heading]] [[b]] [[c]]\n";
	const w = new World({ devs: {}, orig: new Map([["note.md", original]]), out: "", traceSrc: null });
	w.typed("note.md", " mandatory");
	let variants = new Set([original, original + " mandatory"]);
	for (const [from, to] of [["a", "b"], ["b", "c"], ["c", "a"], ["a", "d"], ["b", "d"]]) {
		w.updateLinks(from, to);
		for (const text of [...variants]) {
			let rewritten = text;
			for (const end of ["]]", "|", "#"]) rewritten = rewritten.split(`[[${from}${end}`).join(`[[${to}${end}`);
			variants.add(rewritten);
		}
		// Exhaust all target assignments, including inconsistent repeated links
		// and independently plausible but mutually incompatible rewrite choices.
		for (const a of ["a", "b", "c", "d", "alien"]) for (const b of ["a", "b", "c", "d"]) for (const c of ["a", "b", "c", "d"]) {
			for (const suffix of ["", " mandatory", " mandat", " alien"]) {
				const text = `[[${a}]] [[${a}|alias]] [[${a}#heading]] [[${b}]] [[${c}]]\n${suffix}`;
				const expected = [...variants].some(v => text === v || (v.endsWith(" mandatory") && v.startsWith(text) && text.length >= v.length - 10));
				assert.equal(acceptable(text, w.lineage.get("note.md")), expected, `${from}->${to}: ${text}`);
			}
		}
		assert.equal(acceptable("[[a]] [[b|alias]] [[a#heading]] [[b]] [[c]]\n", w.lineage.get("note.md")), false);
	}
	assert.equal(finalOk(w.model.get("note.md"), w.model.get("note.md").text), true);
	assert.equal(finalOk(w.model.get("note.md"), original), false);
});

test("large-note link history stays compact and new typing has one current branch", () => {
	const original = "large unchanged body\n".repeat(24000) + Array.from({ length: 32 }, (_, i) => `[[n${i}]]`).join(" ");
	const w = new World({ devs: {}, orig: new Map([["note.md", original]]), out: "", traceSrc: null });
	for (let i = 0; i < 32; i++) w.updateLinks(`n${i}`, `renamed${i}`);
	assert.equal(w.lineage.get("note.md").length, 33, "2^32 alternatives must not be materialized");
	assert.equal(acceptable(original, w.lineage.get("note.md")), true);
	const current = w.model.get("note.md").text;
	assert.equal(acceptable(current, w.lineage.get("note.md")), true);
	assert.equal(acceptable(current.replace("body", "wrong"), w.lineage.get("note.md")), false);
	w.rebase("note.md", "replacement");
	w.updateLinks("renamed0", "again"); // historical versions change; current text does not
	w.typed("note.md", " next");
	assert.equal(acceptable("replacement next", w.lineage.get("note.md")), true);
	assert.equal(acceptable(original + " next", w.lineage.get("note.md")), false);
	assert.equal(finalOk(w.model.get("note.md"), "replacement next"), true);
});

test("mandatory typing after concurrent typing cannot disappear", () => {
	const w = model();
	w.typed("note.md", " concurrent", "par");
	w.typed("note.md", " mandatory", "must");
	const e = w.model.get("note.md");
	assert.equal(finalOk(e, "original\n concurrent"), false);
	assert.equal(finalOk(e, "original\n concurrent mandatory"), true);
	assert.equal(finalOk(e, "original\n mandatory concurrent"), true);
});

test("mandatory typing after crash uncertainty survives every allowed crash prefix", () => {
	const w = model();
	w.typed("note.md", " uncertain", "may");
	w.typed("note.md", " mandatory", "must");
	const e = w.model.get("note.md");
	for (let n = 0; n <= " uncertain".length; n++) {
		const prefix = " uncertain".slice(0, n);
		assert.equal(finalOk(e, `original\n${prefix}`), false);
		assert.equal(finalOk(e, `original\n${prefix} mandatory`), true);
	}
	assert.equal(finalOk(e, "original\n mandatory mandatory"), false);
});

test("an explicit external overlap requires the full editor branch and only its exact disk copy", () => {
	const w = model();
	w.typed("note.md", " editor", "must");
	w.expectExternalOverlap("note.md", "original\n outside");
	const path = "note (conflict bench 2026-11-05 1200).md";
	w.adoptExpectedCopies(new Map([[path, "original\n outsid"]]));
	assert.equal(w.model.has(path), false, "a truncated copy never becomes expected");
	w.adoptExpectedCopies(new Map([[path, "original\n outside"]]));
	assert.equal(w.model.get(path).text, "original\n outside");
	assert.equal(finalOk(w.model.get("note.md"), "original\n editor"), true);
	assert.equal(finalOk(w.model.get("note.md"), "original\n outside"), false, "the editor branch cannot disappear");
	assert.equal(w.expectedCopies[0].copyPath, path);
	w.typed("note.md", " next", "must");
	assert.equal(acceptable("original\n editor next", w.lineage.get("note.md")), true, "continued typing belongs to C, not D");
	assert.equal(finalOk(w.model.get("note.md"), "original\n editor next"), true);
	assert.equal(finalOk(w.model.get("note.md"), "original\n outside next"), false);
	const duplicate = "note (conflict bench 2026-11-05 1200 2).md";
	w.adoptExpectedCopies(new Map([[duplicate, "original\n outside"]]));
	assert.equal(w.model.has(duplicate), false, "duplicate copies remain violations");
});

test("expected outside conflicts never authorize another note's copy or an ordinary spurious conflict", () => {
	const w = model();
	const copy = "note (conflict bench 2026-11-05 1200).md";
	w.adoptExpectedCopies(new Map([[copy, "original\n"]]));
	assert.equal(w.model.has(copy), false);
	w.expectExternalOverlap("note.md", "outside");
	for (const p of ["other (conflict bench 2026-11-05 1200).md", "folder/note (conflict bench 2026-11-05 1200).md"]) {
		w.adoptExpectedCopies(new Map([[p, "outside"]]));
		assert.equal(w.model.has(p), false);
	}
	assert.equal(w.expectedCopies[0].copyPath, null, "a missing required copy cannot be silently accepted");
});

for (const [name, expected, actual, violations] of [
	["a partial first sample followed by the exact expected copy", true, "outside", 0],
	["a persistently truncated expected copy", true, "outsid", 1],
	["an unsolicited full copy", false, "outside", 1],
]) test(`transient confirmation checks ${name}`, async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const vault = mkdtempSync(join(tmpdir(), "yaos-oracle-"));
	t.after(() => rmSync(vault, { recursive: true, force: true }));
	const w = model();
	w.devs.a = { vault };
	if (expected) w.expectExternalOverlap("note.md", "outside");
	const copy = "note (conflict bench 2026-11-05 1200).md";
	writeFileSync(join(vault, copy), actual);
	const check = transientCheck(w, "a", { disk: new Map([[copy, ""]]), leaves: [] });
	t.mock.timers.tick(150);
	await check;
	assert.equal(w.violations.length, violations);
	assert.equal(w.model.has(copy), violations === 0);
});
