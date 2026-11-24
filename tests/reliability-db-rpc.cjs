const {execFileSync}=require('node:child_process');
const container=process.env.SAHAY_TEST_CONTAINER;
if(container!=='sahay-reliability-p5')throw Error('Use the isolated named Phase 5 database.');
function raw(sql){return execFileSync('docker',['exec','-i',container,'psql','-U','postgres','-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8',maxBuffer:16*1024*1024,stdio:['pipe','pipe','pipe']}).trim();}
function literal(value){if(value===null)return'NULL';if(typeof value==='number'){if(!Number.isFinite(value))throw Error('Invalid number');return String(value);}if(typeof value==='boolean')return String(value);if(typeof value==='object')return"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";return"'"+String(value).replaceAll("'","''")+"'";}
function rpc(user,name,args={}){if(!/^[a-f0-9-]{36}$/.test(user)||!/^sahay_[a-z_]+$/.test(name)||Object.keys(args).some(k=>!/^p_[a-z_]+$/.test(k)))throw Error('Invalid test RPC');
 const named=Object.entries(args).filter(([,v])=>v!==undefined).map(([k,v])=>k+'=>'+literal(v)).join(',');
 const text=raw("begin;set local role authenticated;set local request.jwt.claim.sub="+literal(user)+";select to_jsonb(public."+name+'('+named+'));commit;');return text?JSON.parse(text.split('\n').at(-1)):null;
}
module.exports={raw,rpc,literal};
