/* Codex Prism · GPL-3.0-only · Only reached by a manual Dock action. */
import {ASSET,PROJECT,LIMIT,digest,validVersion} from './release.mjs';

const api='https://api.github.com/repos/'+PROJECT+'/releases/';
const storage=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com']);
const headers={'User-Agent':'Codex-Prism-Updater','X-GitHub-Api-Version':'2022-11-28'};

async function read(url,binary,limit,request) {
  const signal=AbortSignal.timeout(binary?20000:10000);
  const init={redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',signal,
    headers:{...headers,Accept:binary?'application/octet-stream':'application/vnd.github+json'}};
  let response=await request(url,init);
  if(binary && [301,302,303,307,308].includes(response.status)){
    await response.body?.cancel();
    const dest=new URL(response.headers.get('location'));
    if(dest.protocol!=='https:'||dest.port||dest.username||dest.password||!storage.has(dest.hostname)) throw Error('redirect');
    response=await request(dest.href,{...init,headers:{Accept:'application/octet-stream'}});
  }
  if(!response.ok || !response.body || Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel();
    if(!binary && response.status===404) throw Error('unpublished');
    if([403,429].includes(response.status)) throw Error('rate');
    throw Error('download');
  }
  let size=0;
  const chunks=[];
  for await(const bytes of response.body){
    size+=bytes.byteLength;
    if(size>limit) throw Error('limit');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

export async function latest(request=fetch){
  const raw=await read(api+'latest',false,512*1024,request);
  const release=JSON.parse(raw.toString('utf8'));
  const version=typeof release.tag_name==='string'?release.tag_name.replace(/^v/,''):'';
  if(!validVersion(version)||release.draft!==false||release.prerelease!==false) throw Error('incompatible');
  const asset=Array.isArray(release.assets)&&release.assets.find(x=>x?.name===ASSET && x.state==='uploaded');
  if(!asset || !Number.isSafeInteger(asset.id)||asset.id<1 || !Number.isSafeInteger(asset.size)||
      asset.size<1 || asset.size>LIMIT || (asset.digest!=null && !/^sha256:[a-f0-9]{64}$/.test(asset.digest))) {
    return {version,manual:true};
  }
  // Never follow URLs supplied by a renderer or by release text.
  return {version,id:asset.id,size:asset.size,digest:asset.digest};
}
export async function download(asset,request=fetch){
  const bytes=await read(api+'assets/'+asset.id,true,asset.size,request);
  if(bytes.length!==asset.size || (asset.digest && asset.digest!==digest(bytes))) throw Error('integrity');
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
