async function providerError(response,stage){
 let data;try{data=await response.json();}catch{}
 const raw=data?.error?.code,code=typeof raw==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(raw)?raw:'unknown';
 const retry=response.headers?.get('retry-after'),wait=retry&&/^\d{1,5}$/.test(retry)?' Retry after '+retry+' seconds.':'';
 const reason=response.status===429?'Groq rate/token allowance reached':response.status===401||response.status===403?'Groq authentication/access failed':response.status===400?'Groq rejected the planner/tool request':response.status===413?'The request exceeds the provider size limit':'Groq service request failed';
 console.error(JSON.stringify({service:'groq',stage,status:response.status,code}));
 const error=Error(reason+' ('+stage+', HTTP '+response.status+', code '+code+').'+wait+' Your Sahay dashboard allowance is separate. No entry was posted.');error.status=response.status===429?429:502;return error;
}
module.exports={providerError};
