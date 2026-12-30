// Private relay features. No generic shell, arbitrary reads, recursive removal or absolute paths.
export function homeArgs(method,a){
  if(method==='home.info'||method==='home.cloud')return {};
  if(method==='home.order'&&typeof a.id==='string'&&a.id.length<=256&&[-1,1].includes(a.step))return {id:a.id,step:a.step};
  if(method==='home.plan'&&Number.isInteger(a.limit)&&a.limit>=-1&&a.limit<=500&&
    [a.start,a.end].every(n=>Number.isInteger(n)&&n>=0&&n<1440)&&Number.isInteger(a.zone)&&Math.abs(a.zone)<=840)
    return {start:a.start,end:a.end,limit:a.limit,zone:a.zone};
  if(['home.list','home.delete'].includes(method)&&typeof a.root==='string'&&/^\/(data|mnt\/(usb|ext)\d+)$/.test(a.root)
    &&Array.isArray(a.parts)&&a.parts.length<=24&&a.parts.every(n=>typeof n==='string'&&n.length>0&&n.length<=255&&!/^[.]|[\/\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(n))
    &&Number.isSafeInteger(a.offset)&&a.offset>=0){
    const args={root:a.root,parts:a.parts,offset:a.offset};
    if(method==='home.list')return args;
    if(a.parts.length&&typeof a.stamp==='string'&&a.stamp.length<=160)return {...args,stamp:a.stamp};
  }
  throw Error('Invalid home command');
}
export function inWindow(plan,time){
  const minute=((Math.floor(time/60000)+plan.zone)%1440+1440)%1440;
  const {start,end}=plan;
  return start===end || (start<end?minute>=start&&minute<end:minute>=start||minute<end);
}
export function homeService({fs,roots,queue,store,cloud,linked,busy,now=Date.now}){
  let plan=store.get('plan')||{start:0,end:0,limit:-1,zone:0};
  let last;
  function tick(){
    const open=inWindow(plan,now());
    if(open!==last){queue.window(open);last=open;}
  }
  const stamp=e=>[e.device,e.inode,e.size,e.modified].join(':');
  const removable=(name,e)=>e.isFile&&!/\.(part|resume|complete|tmp|lock|json)$/i.test(name)&&!busy();
  function files(method,a){
    if(!roots().includes(a.root))throw Error('Drive disconnected');
    let path=a.root;
    for(const part of ['downloads',...a.parts]){
      if(!fs.linkStat(path)?.isDirectory)throw Error('Invalid parent');
      path+='/'+part;
    }
    const stat=fs.linkStat(path);
    if(method==='home.delete'){
      if(!stat||!removable(a.parts.at(-1),stat)||stamp(stat)!==a.stamp)throw Error('File changed or drive busy');
      fs.remove(path);
      return {removed:true};
    }
    if(!stat&&!a.parts.length)return {entries:[],total:0};
    if(!stat?.isDirectory)throw Error('Invalid folder');
    const names=fs.readDir(path).map(e=>e.name).filter(name=>{
      try{homeArgs('home.list',{...a,parts:[...a.parts,name]});return true;}catch{return false;}
    }).sort();
    const entries=[];
    for(const name of names.slice(a.offset,a.offset+40)){
      const e=fs.linkStat(path+'/'+name);
      if(e&&(e.isDirectory||e.isFile))entries.push({name,folder:e.isDirectory,size:e.size,modified:e.modified,stamp:stamp(e),canDelete:removable(name,e)});
    }
    return {entries,total:names.length};
  }
  return {tick,limit:()=>plan.limit,async execute(method,a){
    if(method==='home.order'){queue.move(a.id,a.step);return {ok:true};}
    if(method==='home.cloud')return {items:(await cloud()).slice(0,100).map(x=>({name:x.name.slice(0,255),size:x.sizeBytes}))};
    if(method==='home.plan'){store.set('plan',a);plan=a;tick();}
    if(method==='home.info'||method==='home.plan')return {plan,open:inWindow(plan,now()),linked:linked()};
    return files(method,a);
  }};
}
