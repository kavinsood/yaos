// Short, private Linux runtime directories. Descriptive labels belong in metadata,
// never in sockaddr_un.sun_path.
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';

function privateDirectory(path,uid){
 if(!existsSync(path))mkdirSync(path,{mode:0o700});
 const stat=lstatSync(path);
 if(stat.isSymbolicLink()||!stat.isDirectory()||stat.uid!==uid||(stat.mode&0o077))throw new Error('bench runtime directory must be an owned private directory: '+path);
}

export function deviceRuntimeDirectory(name,{benchRoot,uid=process.getuid(),runtimeRoot=`/tmp/yb-${uid}`}={}){
 if(!benchRoot||!/^[a-z0-9][a-z0-9-]*$/.test(name))throw new Error('invalid bench runtime identity');
 const identity={benchRoot:resolve(benchRoot),name};
 const id=createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0,24);
 const directory=join(runtimeRoot,id),socket=join(directory,'.obsidian-cli.sock');
 if(Buffer.byteLength(socket)>=100)throw new Error('bench CLI socket pathname must be below 100 bytes');
 privateDirectory(runtimeRoot,uid);privateDirectory(directory,uid);
 const identityFile=join(directory,'identity.json');
 if(existsSync(identityFile)){
  const stat=lstatSync(identityFile);
  if(stat.isSymbolicLink()||!stat.isFile()||stat.uid!==uid||(stat.mode&0o077))throw new Error('unsafe bench runtime identity file');
  if(readFileSync(identityFile,'utf8')!==JSON.stringify(identity)+'\n')throw new Error('bench runtime identity collision');
 }else writeFileSync(identityFile,JSON.stringify(identity)+'\n',{mode:0o600,flag:'wx'});
 return directory;
}
