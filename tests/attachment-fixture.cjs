module.exports=(today='2026-11-20')=>{
 const question='Prepare a credit purchase from this file, due 2099-11-30';
 const attachment={name:'supplier-invoice.pdf',sha256:'a'.repeat(64),partial:false,ocr:false,instructions:[],sections:[{reference:'Page 1',text:'Heera Stores\nInvoice H-100\nDate '+today+'\nCurrency INR\nTax 0\nCooking Oil | units 2 | rate 60.00 | amount 120.00\nTotal 120.00'}]};
 const args={document_count:1,action:'purchase',party_name:'Heera Stores',payment_terms:'credit',due_date:'2099-11-30',lines:[{item_name:'Cooking Oil',units:2,price_inr:'60'}],document_number:'H-100',document_date:today,document_total_inr:'120.00',currency:'INR',tax_inr:'0'};
 const values={party_name:'Heera Stores',payment_terms:'credit',due_date:'2099-11-30','lines.0.item_name':'Cooking Oil','lines.0.units':'2','lines.0.price_inr':'60.00',document_number:'H-100',document_date:today,document_total_inr:'Total 120.00',currency:'INR',tax_inr:'Tax 0'};
 args.evidence=Object.entries(values).map(([field,quote])=>({field,quote,origin:['payment_terms','due_date'].includes(field)?'user':'file',section:['payment_terms','due_date'].includes(field)?'user':'s1'}));
 const snapshot={parties:[{id:'supplier',name:'Heera Stores',kind:'supplier'},{id:'customer',name:'Meera Stores',kind:'customer'}],items:[{id:'oil',name:'Cooking Oil',units:10,value_paise:60000,sale_price:10000}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:100000},{id:'bank',name:'Main bank',kind:'bank',balance:100000}],expense_categories:[{id:'rent',name:'Rent'}],postings:[],bundles:[]};
 return {question,attachment,args,snapshot};
};
