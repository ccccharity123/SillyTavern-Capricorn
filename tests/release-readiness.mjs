import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {managementSections} from '../ui-memory-dock.js';
import {speakingCharacter} from '../viewpoint.js';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
test('release version, manifest entrypoints and test targets agree',()=>{
  const manifest=JSON.parse(read('manifest.json')), pkg=JSON.parse(read('package.json'));
  assert.equal(manifest.version,pkg.version);
  assert.ok(read('index.js').includes('摩羯座 '+manifest.version));
  for(const path of [manifest.js,manifest.css])assert.ok(existsSync(new URL(path,root)),path);
  for(const command of Object.values(pkg.scripts))
    for(const path of command.match(/tests\/[\w.-]+\.mjs/g)||[])assert.ok(existsSync(new URL(path,root)),path);
});
test('every static local module dependency has a packaged file',()=>{
  for(const name of readdirSync(root).filter(name=>name.endsWith('.js'))){
    for(const match of read(name).matchAll(/(?:from\s*|import\s*\(\s*|new URL\(\s*)['"](\.\/[^'"?]+)(?:\?[^'"]*)?['"]/g)){
      assert.ok(existsSync(new URL(match[1],root)),name+': '+match[1]);
    }
  }
});
test('memory and playback module graphs link without a browser',async()=>{
  const [memory,music,lifecycle]=await Promise.all([import('../memory.js'),import('../music.js'),import('../generation-lifecycle.js')]);
  assert.equal(typeof memory.startMemory,'function');
  assert.equal(typeof music.startMusic,'function');
  assert.ok(Object.keys(lifecycle).length);
});
test('new memory analysis routes are registered in all three entry points',()=>{
  const ids=managementSections.flatMap(section=>section.entries.map(([id])=>id));
  const memory=read('memory.js'),index=read('index.js');
  for(const id of ['stages','cast','continuity']){
    assert.ok(ids.includes(id));
    assert.ok(memory.includes("'shiyi-"+id+"'"));
    assert.ok(index.includes('data-mem-action="'+id+'"'));
    assert.ok(index.includes("triggerMemoryAction('"+id+"')"));
  }
});
test('viewpoint does not use a string unselected-card sentinel',()=>{
  assert.equal(speakingCharacter({characterId:'-1',name2:'过期角色'}),'');
  assert.equal(speakingCharacter({groupId:'-1',characterId:0,characters:[{name:'当前角色'}]}),'当前角色');
});
test('published version is consistent in documentation, displayed labels and retrieval import chain',()=>{
 const {version}=JSON.parse(read('manifest.json'));
 assert.ok(read('README.md').includes('当前版本 **'+version+'（'));
 assert.ok(read('CHANGELOG.md').includes('## v'+version+' —'));
 assert.equal(read('index.js').split('摩羯座 '+version).length-1,2);
 for(const [owner,dependency] of [
  ['index.js','memory.js'],['memory.js','retrieval-client.js'],
  ['retrieval-client.js','retrieval-worker.js'],['retrieval-client.js','retrieval-blocks.js'],
  ['retrieval-worker.js','retrieval-blocks.js'],['retrieval-worker.js','shard-store.js'],
  ['retrieval-client.js','index-store.js'],['index-store.js','shard-store.js'],
  ['shard-store.js','retrieval-blocks.js'],
 ]) assert.ok(read(owner).includes(dependency+'?v='+version+"'"),owner+' → '+dependency);
});
