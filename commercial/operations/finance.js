// Amounts in agorot. Recognize wage costs at shift close, even when not yet paid.
export function wageReport(orders,plans,inPeriod){
 const shifts=plans.filter(p=>p.state==='closed'&&p.extra>0&&inPeriod(p.end))
 const cost=shifts.reduce((sum,p)=>sum+p.extra,0)
 const due=shifts.reduce((sum,p)=>sum+(p.paid?0:p.extra),0)
 const margin=orders.reduce((sum,o)=>sum+o.price-o.pay-o.platform,0)
 return {shifts,cost,due,afterWages:margin-cost}
}
