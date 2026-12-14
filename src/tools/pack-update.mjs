/* Create one signed release asset locally. No Git operations. GPL-3.0-only */
import fs from 'node:fs';
import {UI_PARTS,BASE_VERSION,compileRuntimeBundle} from '../runtime/bundle-compiler.mjs';
import {ASSET,compare,digest,payloadFor,verifyPackage} from '../updates/release.mjs';
import {runPrivacyAndLicenseGate} from './privacy-gate.mjs';

export function pack(version=BASE_VERSION,sign){
  if(compare(version,BASE_VERSION)<0) throw Error('Expected version >= '+BASE_VERSION);
  const gate=runPrivacyAndLicenseGate();
  if(!gate.ok) throw Error(gate.errors.join('\n'));
  const files=Object.fromEntries(UI_PARTS.map(name=>[name,fs.readFileSync(new URL('../runtime/'+name,import.meta.url),'utf8')]));
  const payload=payloadFor(version,files);
  const raw=JSON.stringify({payload,signature:sign(Buffer.from(payload))});
  const verified=verifyPackage(raw,version);
  compileRuntimeBundle(undefined,verified);
  const dest=new URL('../../dist/v'+version+'/',import.meta.url);
  fs.mkdirSync(dest,{recursive:true});
  fs.writeFileSync(new URL(ASSET,dest),raw,{flag:'wx'});
  console.log('Verified locally',version,ASSET,digest(raw));
}
