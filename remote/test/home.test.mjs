import test from 'node:test';
import assert from 'node:assert/strict';
import {command} from '../protocol.js';
import {inWindow,homeService} from '../service/home.js';
const args={root:'/data',parts:[],offset:0};
test('home boundaries',()=>{
 for(const change of [{root:'/'},{parts:['..']},{parts:['a/b']},{parts:['.hidden']},{parts:['x\0']},{parts:['x\\a']},{offset:-1}]){
  assert.throws(()=>command({method:'home.list',args:{...args,...change}}));
 }
 assert.throws(()=>command({method:'home.delete',args}));
 assert.throws(()=>command({method:'home.plan',args:{start:0,end:1440,limit:1,zone:0}}));
});
test('midnight crossing',()=>{
 const p={start:1320,end:180,zone:-300};
 for(const [utc,open] of [[2,false],[3,true],[7,true],[8,false]])assert.equal(inWindow(p,utc*3600000),open);
});
test('stale, linked and busy files refused before unlink',async()=>{
 let busy=false,removed='',file={device:'1',inode:'2',isFile:true,size:20,modified:15};
 const fs={linkStat:p=>p.endsWith('/a')?file:p.endsWith('link')?{}:{isDirectory:true},readDir:()=>[{name:'a'},{name:'link'}],remove:p=>{removed=p}};
 const s=homeService({fs,store:{get:()=>null},busy:()=>busy,roots:()=>['/data']});
 const {entries}=await s.execute('home.list',args);
 assert.equal(entries.length,1);
 const del={...args,parts:['a'],stamp:entries[0].stamp};
 await assert.rejects(s.execute('home.delete',{...del,parts:['link','a']}));
 busy=true;await assert.rejects(s.execute('home.delete',del));busy=false;
 file.size++;await assert.rejects(s.execute('home.delete',del));file.size--;
 assert.equal(removed,'');await s.execute('home.delete',del);assert.equal(removed,'/data/downloads/a');
});
