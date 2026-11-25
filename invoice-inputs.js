(function(root){
 function wordsAmount(text){
  const small={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
  let total=0,group=0,seen=false,previous=null,lastScale=Infinity;for(const token of text.split(/[\s-]+/)){if(token==='and'){if(!seen)return null;continue;}if(Object.hasOwn(small,token)){if(previous!==null&&previous<100&&!(previous>=20&&previous%10===0&&small[token]>0&&small[token]<10))return null;group+=small[token];seen=true;previous=small[token];}else if(token==='hundred'){if(!group||previous===100)return null;group*=100;previous=100;}else if(['thousand','lakh','lac','million','crore'].includes(token)){const scale={thousand:1000,lakh:100000,lac:100000,million:1000000,crore:10000000}[token];if(!group||scale>=lastScale)return null;total+=group*scale;group=0;previous=null;lastScale=scale;}else return null;}return seen?total+group:null;
 }
 function amount(value){
  let text=String(value).normalize('NFKC').trim().toLowerCase().replace(/^(?:₹|inr\s*|rs\.?\s*)/,'').replace(/\s*(?:rupees|rupee|inr|only)\s*$/,'').trim();
  let n;if(/^\d+(?:\.\d{1,2})?$/.test(text))n=text;else if(/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(text))n=text.replaceAll(',','');else{const words=wordsAmount(text);if(words!==null)n=String(words);}
  if(!n||!Number.isFinite(Number(n))||Number(n)<=0||Number(n)>10000000000)return {error:'Enter a positive INR amount, such as ₹1,250.50 or one thousand two hundred fifty.'};
  const [a,b='']=n.split('.');return {value:String(Number(a))+(b?'.'+b.padEnd(2,'0'):'')};
 }
 function date(value,today){
  const text=String(value).normalize('NFKC').trim().toLowerCase();let iso;
  if(['today','tomorrow','yesterday'].includes(text)&&!/^\d{4}-\d{2}-\d{2}$/.test(today))return {error:'A valid business date is needed to interpret this relative date.'};
  if(['today','tomorrow','yesterday'].includes(text))iso=new Date(Date.parse(today+'T00:00:00Z')+({today:0,tomorrow:1,yesterday:-1}[text])*86400000).toISOString().slice(0,10);
  else if(/^\d{4}-\d{2}-\d{2}$/.test(text))iso=text;
  else {let m=text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);if(m){if(+m[1]<=12&&+m[2]<=12&&m[1]!==m[2])return {error:'This date is ambiguous. Use 2026-11-30 or 30 November 2026.'};iso=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');}
   else {m=text.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)[, ]+\s*(\d{4})$/);if(!m){const reverse=text.match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(\d{4})$/);if(reverse)m=[null,reverse[2],reverse[1],reverse[3]];}const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];const full=['january','february','march','april','may','june','july','august','september','october','november','december'];const month=m&&(months.includes(m[2])||full.includes(m[2]))?months.indexOf(m[2].slice(0,3))+1:0;if(month)iso=m[3]+'-'+String(month).padStart(2,'0')+'-'+m[1].padStart(2,'0');}
  }
  if(!iso||!Number.isFinite(Date.parse(iso+'T00:00:00Z'))||new Date(iso+'T00:00:00Z').toISOString().slice(0,10)!==iso)return {error:'Enter a clear date with year, or today / tomorrow / yesterday. Ambiguous phrases need an exact date.'};return {value:iso};
 }
 function field(key,value,today){if(['due_date','document_date'].includes(key))return date(value,today);if(key==='currency')return /^(?:inr|rs\.?|rupees|₹)$/i.test(String(value).trim())?{value:'INR'}:{error:'Only INR is supported.'};if(key==='tax_inr')return /^(?:0(?:\.0{1,2})?|zero|no tax|tax[- ]free)$/i.test(String(value).trim())?{value:'0'}:{error:'Only explicitly confirmed zero tax is supported.'};if(/(?:price_inr|amount_inr)$/.test(key))return amount(value);if(/\.units$/.test(key)){const a=amount(value);return !a.error&&Number.isSafeInteger(Number(a.value))&&Number(a.value)<=1000000?{value:String(Number(a.value))}:{error:'Enter a positive whole quantity.'};}return {value:String(value).trim()};}
 const api={amount,date,field};if(typeof module!=='undefined')module.exports=api;root.sahayInvoiceInputs=api;
})(typeof globalThis!=='undefined'?globalThis:this);
