import test from 'node:test';
import assert from 'node:assert/strict';
import {InitialDownloadOracle} from './initial-download-oracle.mjs';

const expected = new Map([['note.md', 'known original text\n']]);
const make = (seeded = []) => new InitialDownloadOracle(expected, seeded, (p, t) => assert.equal(t, expected.get(p)));
test('initial native creation may expose only a prefix before its first complete download', () => {
	const oracle = make();
	assert.equal(oracle.observe(new Map()), false);
	assert.equal(oracle.observe(new Map([['note.md', '']])), false);
	assert.equal(oracle.observe(new Map([['note.md', 'known original']])), false);
	assert.equal(oracle.observe(expected), true);
	assert.throws(() => oracle.observe(new Map([['note.md', '']])));
	assert.throws(() => oracle.observe(new Map()));
});
test('seeded notes never get the initial-download exception', () => {
	for (const text of ['', 'known', 'other note']) assert.throws(() => make(['note.md']).observe(new Map([['note.md', text]])));
	assert.throws(() => make(['note.md']).observe(new Map()));
	assert.equal(make(['note.md']).observe(expected), true);
});
test('wrong text and unexplained files fail even during initial download', () => {
	for (const text of ['other note', 'known original text\nextra']) assert.throws(() => make().observe(new Map([['note.md', text]])));
	assert.throws(() => make().observe(new Map([['unexplained.md', '']])));
});
