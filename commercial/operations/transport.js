export async function connect(){
 const fragment=new URLSearchParams(location.hash.slice(1))
 if(fragment.get('room')){
  sessionStorage.room=fragment.get('room')
  history.replaceState(null,'',location.pathname)
 }
 return async(action,data={},signal)=>{
  const token=sessionStorage.presentationSession||''
  const response=await fetch('/api',{method:'POST',redirect:'error',signal,cache:'no-store',
   headers:{Authorization:token,'Content-Type':'application/json','X-Room':sessionStorage.room||'',...(action==='menuImage'||action==='deliver'&&(data.photo||data.signature)?{'X-Dakka-Proof':'1'}:{})},
   body:JSON.stringify({...data,action})})
  const result=await response.json()
  if(response.status===401&&token===sessionStorage.presentationSession)delete sessionStorage.presentationSession
  if(!response.ok)throw Error(result.error||'connection')
  if(result.token)sessionStorage.presentationSession=result.token
  if(action==='logout')delete sessionStorage.presentationSession
  return result
 }
}
