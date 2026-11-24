const {raw}=require('./reliability-db-rpc.cjs'),fs=require('node:fs');
const suites=['accounting','money','inventory','ai-sales','ai-purchases','assistant','assistant-phase1','assistant-documents','assistant-corrections','assistant-attachments','conversation','business-reports','structured-trade'];
for(const name of suites){try{raw(fs.readFileSync('tests/'+name+'.sql','utf8'));console.log('SQL passed: '+name);}catch(e){console.error('SQL failed: '+name+'\n'+e.stderr);process.exit(1);}}
console.log(suites.length+' real PostgreSQL regression suites passed.');
