const {execFileSync}=require('node:child_process'),fs=require('node:fs');
const container=process.env.SAHAY_TEST_CONTAINER;if(container!=='sahay-reliability-p5')throw Error('Use the named disposable Phase 5 database only.');
const sql=text=>execFileSync('docker',['exec','-i',container,'psql','-U','postgres','-X','-q','-v','ON_ERROR_STOP=1'],{input:text,encoding:'utf8',stdio:['pipe','pipe','pipe']});
(async()=>{for(let i=0;i<20;i++){try{execFileSync('docker',['exec',container,'pg_isready','-U','postgres'],{stdio:'ignore'});break;}catch{if(i===19)throw Error('Disposable database not ready');await new Promise(r=>setTimeout(r,500));}}
 sql(fs.readFileSync('tests/database-bootstrap.sql','utf8'));
 const paths=execFileSync('git',['ls-tree','-r','--name-only','HEAD','supabase'],{encoding:'utf8'}).trim().split('\n').filter(p=>/\/Query \d+(?:\.\d+)?\.sql$/.test(p)).sort((a,b)=>parseFloat(a.match(/Query ([\d.]+)/)[1])-parseFloat(b.match(/Query ([\d.]+)/)[1]));
 for(const file of paths){try{sql(execFileSync('git',['show','HEAD:'+file],{encoding:'utf8'}));console.log('Applied '+file);}catch(e){console.error('Migration failed: '+file+'\n'+e.stderr);throw e;}}
 console.log('Disposable authenticated schema through Query 29 ready. Working-tree SQL files were not used.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
