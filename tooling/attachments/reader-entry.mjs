import {getDocument, GlobalWorkerOptions, PDFWorker} from 'pdfjs-dist/build/pdf.mjs';
import mammoth from 'mammoth/mammoth.browser.js';
import readExcelFile from 'read-excel-file/universal';
import {unzipSync} from 'fflate';
const MAX_TEXT=120000,MAX_SECTIONS=5000;
function validateZip(bytes, required) {
  let size=0,count=0;const names=new Set();
  unzipSync(bytes,{filter(entry){
    size+=entry.originalSize;count++;
    if(size>12*1024*1024||count>512||entry.originalSize>8*1024*1024||names.has(entry.name))throw new Error('Office file exceeds the expanded-content limits or contains duplicate entries.');
    names.add(entry.name);return false;
  }});
  if(!names.has(required))throw new Error('The file does not contain the expected Office document.');
}
async function readFile({name,bytes}) {
  const extension=name.split('.').pop().toLowerCase(),sections=[];let chars=0,partial=false,note='';
  function add(reference,text){text=String(text).replace(/\u0000/g,'').trim();if(!text)return;if(chars>=MAX_TEXT||sections.length>=MAX_SECTIONS){partial=true;return;}const remaining=MAX_TEXT-chars;if(text.length>remaining)partial=true;text=text.slice(0,remaining);chars+=text.length;sections.push({reference,text});}
  if(extension==='pdf'){
    if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw new Error('The selected file is not a readable PDF.');
    GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.js',self.location.href).href;
    const port=new Worker(GlobalWorkerOptions.workerSrc,{type:'module'}),worker=new PDFWorker({port});
    const task=getDocument({worker,data:bytes,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,stopAtErrors:true,useWorkerFetch:false,useWasm:false,verbosity:0});
    try {const pdf=await task.promise;const pages=Math.min(pdf.numPages,60);if(pdf.numPages>pages)partial=true;
      for(let i=1;i<=pages&&chars<MAX_TEXT;i++){const page=await pdf.getPage(i);const content=await page.getTextContent();let line='';for(const item of content.items){if(typeof item.str==='string'){line+=item.str+' ';if(item.hasEOL){add('Page '+i,line);line='';}}}add('Page '+i,line);page.cleanup();}
      if(chars>=MAX_TEXT)partial=true;note='Text extraction only. Images, charts and layout are not interpreted.';
    }finally{await task.destroy();worker.destroy();port.terminate();}
  }else if(extension==='docx'){
    validateZip(bytes,'word/document.xml');const result=await mammoth.extractRawText({arrayBuffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
    result.value.split(/\n\s*\n/).forEach((text,i)=>add('Paragraph '+(i+1),text));note='Document text only; formatting, images and embedded objects are not interpreted.';
    if(result.messages.length)note+=' The reader reported document-format warnings; verify against the original.';
  }else if(extension==='xlsx'){
    validateZip(bytes,'xl/workbook.xml');const sheets=await readExcelFile(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    for(const sheet of sheets){for(let i=0;i<sheet.data.length;i++){const row=sheet.data[i];if(row.some(cell=>cell!==null&&cell!==undefined))add('Sheet “'+sheet.sheet+'” · row '+(i+1),row.map((cell,index)=>cell===null||cell===undefined?'':column(index)+'='+ (cell instanceof Date?cell.toISOString().slice(0,10):String(cell))).filter(Boolean).join(' | '));if(chars>=MAX_TEXT||sections.length>=MAX_SECTIONS){partial=true;break;}}if(chars>=MAX_TEXT||sections.length>=MAX_SECTIONS)break;}
    note='Cell values only. Formulas are not recalculated; cached results may be outdated. Charts, macros and hidden-content visibility are not interpreted. No financial totals are inferred.';
  }else return {name,status:'unavailable',sections:[],note:/^(png|jpg|jpeg)$/.test(extension)?'Image OCR is not connected. No image content has been read.':'Legacy .doc and .xls readers are not connected. Save as .docx or .xlsx to read the content.'};
  if(!sections.length)return {name,status:'unavailable',sections:[],note:extension==='pdf'?'No extractable text found. This may be a scanned PDF; OCR is not connected.':'No readable text or cell values found.'};
  return {name,status:'read',sections,partial,note:note+(partial?' Only part of this file was extracted (60 PDF pages, 120,000 characters or 5,000 sections maximum).':'')};
}
function column(index){let text='';for(index++;index;index=Math.floor((index-1)/26))text=String.fromCharCode(65+(index-1)%26)+text;return text;}
self.onmessage=async event=>{try{self.postMessage(await readFile(event.data));}catch(error){const password=/password/i.test(error.name+' '+error.message);self.postMessage({name:event.data.name,status:'error',sections:[],note:password?'Password-protected files cannot be read here. Use an unlocked copy.':'Could not read this file. It may be damaged, encrypted or beyond the reader limits. '+(error.message?.includes('limits')?'Expanded-content limit exceeded.':'')});}};
