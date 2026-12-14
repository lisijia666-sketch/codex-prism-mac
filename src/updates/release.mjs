/* Codex Prism · GPL-3.0-only · Data-only release envelope, verified before use. */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {UI_PARTS} from '../runtime/bundle-compiler.mjs';

export const PROJECT='XiGuaOhh/codex-prism';
export const ASSET='codex-prism-ui.json';
export const LIMIT=3*1024*1024;
let pinnedKey;
const publisher=()=>pinnedKey ||= createPublicKey(readFileSync(new URL('publisher.pub',import.meta.url)));
const protocol=1;
export const validVersion=v=>typeof v==='string' && /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v);
export function compare(a,b){
  if(!validVersion(a)||!validVersion(b)) throw Error('version');
  const x=a.split('.').map(Number),y=b.split('.').map(Number);
  return x[0]-y[0] || x[1]-y[1] || x[2]-y[2];
}
export const digest=data=>'sha256:'+createHash('sha256').update(data).digest('hex');
export function payloadFor(version,files){
  return JSON.stringify({project:PROJECT,protocol,version,files});
}
export function verifyPackage(raw,expectedVersion,publicKey=publisher()){
  if(typeof raw!=='string'||Buffer.byteLength(raw)>LIMIT) throw Error('limit');
  const {payload,signature}=JSON.parse(raw);
  if(typeof payload!=='string'||typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
     !verify('sha256',Buffer.from(payload),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64'))) throw Error('signature');
  const obj=JSON.parse(payload);
  if(obj.project!==PROJECT || !validVersion(obj.version) || (expectedVersion && obj.version!==expectedVersion)) throw Error('identity');
  const files=obj.files;
  if(obj.protocol!==protocol || !files || Object.keys(files).length!==UI_PARTS.length ||
     !UI_PARTS.every(name=>Object.hasOwn(files,name) && typeof files[name]==='string' && files[name].trim())) throw Error('incompatible');
  return Object.freeze({version:obj.version,files:Object.freeze(files)});
}
