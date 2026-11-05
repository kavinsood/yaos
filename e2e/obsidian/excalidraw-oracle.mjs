// Filesystem-only scene decoding. No Obsidian/Excalidraw APIs participate.
import assert from 'node:assert/strict';
import LZString from 'lz-string';
export function readDrawingScene(text){
 assert.ok(/^---\n[\s\S]*?excalidraw-plugin: parsed\n/.test(text),'drawing retains its native frontmatter');
 const matches=[...text.matchAll(/```(json|compressed-json)\r?\n([\s\S]*?)\r?\n```/g)];
 assert.equal(matches.length,1,'exactly one independently parsed scene');
 const [,format,body]=matches[0];
 const decoded=format==='json'?body:LZString.decompressFromBase64(body.replace(/\s+/g,''));
 assert.ok(typeof decoded==='string'&&decoded.length>0,'compressed drawing decodes independently');
 const scene=JSON.parse(decoded);assert.equal(scene.type,'excalidraw');assert.equal(scene.version,2);
 assert.ok(Array.isArray(scene.elements));
 assert.ok(!scene.elements.some(e=>e.type==='image'),'no unexplained image element was introduced');
 // Native "Convert markdown note" omits the file map when no attachments exist.
 if(scene.files!==undefined)assert.deepEqual(scene.files,{},'no unexplained attachment was introduced');
 return scene;
}
export function checkDrawingText(text,{initial,token,final=false}){
 if(text===initial&&!final)return null;
 const scene=readDrawingScene(text);
 if(scene.elements.length===0&&!final)return null; // native formatting of the known empty fixture
 assert.equal(scene.elements.length,1,'only the intended text element exists');
 const element=scene.elements[0];assert.equal(element.type,'text');assert.equal(element.isDeleted,false);
 assert.ok(typeof element.id==='string'&&element.id.length>0,'native-generated element identity');
 assert.ok(typeof element.text==='string'&&token.startsWith(element.text),'only declared typing is allowed');
 assert.equal(element.originalText,element.text);
 if(final)assert.equal(element.text,token,'every declared drawing character survives');
 return{id:element.id,text:element.text};
}
