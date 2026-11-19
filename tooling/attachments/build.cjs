const path=require('node:path'),fs=require('node:fs'),esbuild=require('esbuild');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'vendor');
fs.mkdirSync(out,{recursive:true});
esbuild.buildSync({entryPoints:[path.join(__dirname,'reader-entry.mjs')],outfile:path.join(out,'sahay-file-worker.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
fs.copyFileSync(require.resolve('pdfjs-dist/build/pdf.worker.min.mjs'),path.join(out,'pdf.worker.min.js'));
const lock=require('./package-lock.json');let notices='Sahay Finance attachment reader — third-party notices\n\n';
for(const [name,info] of Object.entries(lock.packages)){if(!name||name.includes('@esbuild/')||name.includes('@napi-rs/')||name==='node_modules/esbuild')continue;const dir=path.join(__dirname,name);notices+=name+' '+info.version+' · '+info.license+'\n';if(fs.existsSync(dir)){for(const file of fs.readdirSync(dir).filter(f=>/^(licen[sc]e|copying|notice)(\.|$)/i.test(f))){const p=path.join(dir,file);if(fs.statSync(p).isFile())notices+=fs.readFileSync(p,'utf8')+'\n';}}notices+='\n';}
fs.writeFileSync(path.join(out,'attachment-reader-NOTICES.txt'),notices);
