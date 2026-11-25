const test=require('node:test'),assert=require('node:assert/strict'),inputs=require('../invoice-inputs.js');
test('natural dates normalise explicitly and ambiguous/impossible strings ask for clarification',()=>{
 for(const text of ['30 Nov 2026','November 30, 2026','30th November 2026','30-11-2026','2026-11-30'])assert.equal(inputs.date(text,'2026-11-25').value,'2026-11-30',text);
 assert.equal(inputs.date('tomorrow','2026-11-25').value,'2026-11-26');assert.equal(inputs.date('yesterday','2026-11-25').value,'2026-11-24');
 for(const text of ['03/04/2026','next Friday','31 February 2026','30 Novgarbage 2026',''])assert.ok(inputs.date(text,'2026-11-25').error,text);
});
test('INR amounts and number words normalise without accepting ambiguous grouping or invalid values',()=>{
 for(const [text,value] of [['₹1,250.50','1250.50'],['Rs. 1,250','1250'],['one thousand two hundred fifty','1250'],['one lakh twenty thousand','120000'],['90 rupees','90']])assert.equal(inputs.amount(text).value,value,text);
 for(const text of ['-100','zero','1,25','1.234','100 or 200','NaN','one one','twenty thirty','one thousand one lakh'])assert.ok(inputs.amount(text).error,text);
 assert.equal(inputs.field('lines.0.units','two','2026-11-25').value,'2');assert.ok(inputs.field('lines.0.units','2.5','2026-11-25').error);
});
