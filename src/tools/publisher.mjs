/* Offline maintainer command. No publishing or private key file. GPL-3.0-only */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function cng(...args) {
  const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=fileURLToPath(new URL('publisher-key.ps1',import.meta.url));
  return execFileSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-File',script,...args],
    {encoding:'utf8',windowsHide:true,timeout:15000}).trim();
}

if (process.argv[2]==='init') {
  const blob=Buffer.from(cng('init'),'base64');
  if(blob.length!==72 || blob.toString('ascii',0,4)!=='ECS1' || blob.readUInt32LE(4)!==32) throw Error('Unexpected key type');
  const jwk={kty:'EC',crv:'P-256',x:blob.subarray(8,40).toString('base64url'),y:blob.subarray(40).toString('base64url')};
  const publicKey=crypto.createPublicKey({key:jwk,format:'jwk'}).export({format:'pem',type:'spki'});
  const dest=new URL('../updates/publisher.pub',import.meta.url);
  if(!fs.existsSync(dest)) fs.writeFileSync(dest,publicKey,{flag:'wx'});
  if(fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n')!==publicKey) throw Error('Refusing to replace an existing publisher');
  console.log('Publisher public key verified',crypto.createHash('sha256').update(publicKey).digest('hex').slice(0,16));
} else if (process.argv[2]==='pack') {
  const {pack}=await import('./pack-update.mjs');
  pack(process.argv[3],data=>cng('sign',crypto.createHash('sha256').update(data).digest('base64')));
} else throw Error('Expected init or pack');
