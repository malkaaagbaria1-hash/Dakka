/* Firebase Hosting supplies its public web configuration at runtime.
   Local emulators never fetch the production configuration. */
const local = ['localhost', '127.0.0.1'].includes(location.hostname)
async function settings() {
  if (local) return {projectId:'demo-dakka', apiKey:'demo-key', authDomain:'localhost'}
  const response = await fetch('/__/firebase/init.json', {redirect:'error', cache:'no-store', credentials:'omit'})
  if (!response.ok) throw new Error('Firebase Hosting configuration unavailable')
  const config = await response.json()
  if (config.projectId !== 'rido-d38ec' || !config.apiKey || !config.appId) throw new Error('Unexpected Firebase Hosting project')
  return config
}
export const firebaseConfig = await settings()
export const vapidKey = firebaseConfig.vapidKey || ''
