function sahayAttachmentFieldLabel(field){
 const labels={document_total_inr:'Printed final total',currency:'Currency',document_date:'Original document date',tax_inr:'Tax amount or tax-free confirmation',document_number:'Original document number',party_name:'Saved customer/supplier name',due_date:'Due date',payment_terms:'Credit, partial or full settlement',amount_inr:'Amount',account_name:'Payment/receiving account',category_name:'Expense category',document_reference:'Existing invoice/bill reference'};
 const line=/^lines\.(\d+)\.(item_name|units|price_inr|unit_label)$/.exec(field);
 return line?'Line '+(Number(line[1])+1)+' · '+({item_name:'saved item name',units:'whole quantity',price_inr:'unit price',unit_label:'unit label'}[line[2]]):labels[field]||field;
}
if(typeof module!=='undefined')module.exports={sahayAttachmentFieldLabel};
