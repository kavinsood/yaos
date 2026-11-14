import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,mkdirSync,rmSync,symlinkSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deviceRuntimeDirectory} from './bench-runtime.mjs';

test('long descriptive names get stable distinct socket addresses below the budget',t=>{
 const root=mkdtempSync(join(tmpdir(),'yb-runtime-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const options={benchRoot:'/synthetic/bench',runtimeRoot:join(root,'r')};
 const name='finite-'+('long-regression-name-'.repeat(12))+'a';
 const a=deviceRuntimeDirectory(name,options),b=deviceRuntimeDirectory(name+'b',options);
 assert.equal(deviceRuntimeDirectory(name,options),a);assert.notEqual(a,b);
 assert.ok(Buffer.byteLength(join(a,'.obsidian-cli.sock'))<100);
});

test('symlink or nonprivate runtime roots are rejected',t=>{
 const root=mkdtempSync(join(tmpdir(),'yb-runtime-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'real'),{mode:0o700});symlinkSync(join(root,'real'),join(root,'link'));
 assert.throws(()=>deviceRuntimeDirectory('case-a',{benchRoot:'/bench',runtimeRoot:join(root,'link')}),/private directory/);
 chmodSync(join(root,'real'),0o755);
 assert.throws(()=>deviceRuntimeDirectory('case-a',{benchRoot:'/bench',runtimeRoot:join(root,'real')}),/private directory/);
});
