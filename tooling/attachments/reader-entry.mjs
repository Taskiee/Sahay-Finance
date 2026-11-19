import {getDocument, GlobalWorkerOptions, PDFWorker} from 'pdfjs-dist/build/pdf.mjs';
import mammoth from 'mammoth/mammoth.browser.js';
import readExcelFile from 'read-excel-file/universal';
import {unzipSync} from 'fflate';
import {createWorker} from 'tesseract.js';
import {imageDimensions} from './ocr-helpers.mjs';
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
  let ocrWorker=null,ocrUsed=false,ocrPages=0,ocrLow=false;
  async function recognize(image,reference){
    self.postMessage({type:'progress',message:'Reading English text · '+reference});
    ocrWorker??=await createWorker('eng',1,{workerPath:new URL('ocr/worker.min.js',self.location.href).href,corePath:new URL('ocr/',self.location.href).href,langPath:new URL('ocr',self.location.href).href,workerBlobURL:false,cacheMethod:'none',gzip:true,errorHandler:()=>{},logger:event=>{if(event.status==='recognizing text')self.postMessage({type:'progress',message:reference+' · OCR '+Math.round(event.progress*100)+'%'});}});
    const {data}=await ocrWorker.recognize(image);ocrUsed=true;
    const confidence=Number.isFinite(data.confidence)?Math.max(0,Math.min(100,Math.round(data.confidence))):0;
    if(data.text.trim()){ocrLow ||= confidence<70;add(reference+' · OCR · engine confidence '+confidence+'/100'+(confidence<70?' (low)':''),data.text);}
  }
  function add(reference,text){text=String(text).replace(/\u0000/g,'').trim();if(!text)return;if(chars>=MAX_TEXT||sections.length>=MAX_SECTIONS){partial=true;return;}const remaining=MAX_TEXT-chars;if(text.length>remaining)partial=true;text=text.slice(0,remaining);chars+=text.length;sections.push({reference,text});}
  try {
  if(extension==='pdf'){
    if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw new Error('The selected file is not a readable PDF.');
    GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.js',self.location.href).href;
    const port=new Worker(GlobalWorkerOptions.workerSrc,{type:'module'}),worker=new PDFWorker({port});
    const task=getDocument({worker,data:bytes,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,stopAtErrors:true,useWorkerFetch:false,useWasm:false,verbosity:0,maxImageSize:12000000,disableWorkerRendering:true,CanvasFactory:WorkerCanvasFactory});
    try {const pdf=await task.promise;const pages=Math.min(pdf.numPages,60);if(pdf.numPages>pages)partial=true;
      for(let i=1;i<=pages&&chars<MAX_TEXT;i++){const page=await pdf.getPage(i);const before=chars;const content=await page.getTextContent();let line='';for(const item of content.items){if(typeof item.str==='string'){line+=item.str+' ';if(item.hasEOL){add('Page '+i,line);line='';}}}add('Page '+i,line);
        if(chars===before){
          if(ocrPages>=3)partial=true;
          else{ocrPages++;self.postMessage({type:'progress',message:'Rendering scanned page '+i+' for OCR'});const base=page.getViewport({scale:1});if(!Number.isFinite(base.width*base.height)||base.width<=0||base.height<=0)throw new Error('Invalid page dimensions.');const scale=Math.min(2.5,Math.sqrt(4000000/(base.width*base.height)),3000/Math.max(base.width,base.height));const viewport=page.getViewport({scale});const canvas=new OffscreenCanvas(Math.max(1,Math.floor(viewport.width)),Math.max(1,Math.floor(viewport.height)));try{await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'white'}).promise;await recognize(canvas,'Page '+i);}finally{canvas.width=canvas.height=1;}}
        }
        page.cleanup();}
      if(chars>=MAX_TEXT)partial=true;note='PDF text extraction. English OCR is attempted on up to 3 pages without extractable text. Pages with existing text are not OCR-scanned for additional image text. Charts and layout are not interpreted.';
    }finally{await task.destroy();worker.destroy();port.terminate();}
  }else if(['png','jpg','jpeg'].includes(extension)){
    imageDimensions(bytes,extension);const bitmap=await createImageBitmap(new Blob([bytes],{type:extension==='png'?'image/png':'image/jpeg'}));
    try{if(bitmap.width*bitmap.height>12000000)throw new Error('Image pixel limit exceeded.');const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));try{const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);await recognize(canvas,'Image');}finally{canvas.width=canvas.height=1;}}finally{bitmap.close();}
    note='English printed-text OCR only. Handwriting, other languages, tables and image meaning are not reliably interpreted.';
  }else if(extension==='docx'){
    validateZip(bytes,'word/document.xml');const result=await mammoth.extractRawText({arrayBuffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
    result.value.split(/\n\s*\n/).forEach((text,i)=>add('Paragraph '+(i+1),text));note='Document text only; formatting, images and embedded objects are not interpreted.';
    if(result.messages.length)note+=' The reader reported document-format warnings; verify against the original.';
  }else if(extension==='xlsx'){
    validateZip(bytes,'xl/workbook.xml');const sheets=await readExcelFile(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    for(const sheet of sheets){for(let i=0;i<sheet.data.length;i++){const row=sheet.data[i];if(row.some(cell=>cell!==null&&cell!==undefined))add('Sheet “'+sheet.sheet+'” · row '+(i+1),row.map((cell,index)=>cell===null||cell===undefined?'':column(index)+'='+ (cell instanceof Date?cell.toISOString().slice(0,10):String(cell))).filter(Boolean).join(' | '));if(chars>=MAX_TEXT||sections.length>=MAX_SECTIONS){partial=true;break;}}if(chars>=MAX_TEXT||sections.length>=MAX_SECTIONS)break;}
    note='Cell values only. Formulas are not recalculated; cached results may be outdated. Charts, macros and hidden-content visibility are not interpreted. No financial totals are inferred.';
  }else return {name,status:'unavailable',sections:[],note:/^(png|jpg|jpeg)$/.test(extension)?'Image OCR is not connected. No image content has been read.':'Legacy .doc and .xls readers are not connected. Save as .docx or .xlsx to read the content.'};
  if(!sections.length)return {name,status:'unavailable',sections:[],note:ocrUsed?'No readable English text was detected by OCR. Try a sharper, upright image; no content was inferred.':'No readable text or cell values found.'};
  if(ocrUsed)note+=' OCR can misread names, dates and amounts. Engine confidence is a recognition estimate, not a guarantee of accuracy.'+(ocrLow?' Low-confidence text needs careful review.':'');
  return {name,status:'read',sections,partial,ocr:ocrUsed,note:note+(partial?' Only part of this file was extracted (60 text PDF pages, 3 OCR pages, 120,000 characters or 5,000 sections maximum).':'')};
  }finally{if(ocrWorker)await ocrWorker.terminate();}
}
class WorkerCanvasFactory {getNoAlphaContext(canvas){return canvas.getContext('2d',{alpha:false});}create(width,height){const canvas=new OffscreenCanvas(width,height);return {canvas,context:canvas.getContext('2d')};}reset(target,width,height){target.canvas.width=width;target.canvas.height=height;}destroy(target){target.canvas.width=target.canvas.height=1;target.canvas=null;target.context=null;}}
function column(index){let text='';for(index++;index;index=Math.floor((index-1)/26))text=String.fromCharCode(65+(index-1)%26)+text;return text;}
self.onmessage=async event=>{try{self.postMessage(await readFile(event.data));}catch(error){const password=/password/i.test(error.name+' '+error.message);self.postMessage({name:event.data.name,status:'error',sections:[],note:password?'Password-protected files cannot be read here. Use an unlocked copy.':'Could not read this file. It may be damaged, encrypted or beyond the reader limits. '+(error.message?.includes('limit')?'Content or image-size limit exceeded.':'')});}};
