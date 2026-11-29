import {request} from './match-api';
export const pushSupported=()=>typeof Notification!=='undefined'&&'serviceWorker' in navigator&&'PushManager' in window;
export type PushConfig={enabled:boolean;publicKey?:string};
export const pushConfig=()=>request<PushConfig>({action:'official-commissioner-push-config'});
const scope=()=>new URL(import.meta.env.BASE_URL,window.location.origin).href;
export async function localPushSubscription(){if(!pushSupported())return null;const registration=await navigator.serviceWorker.getRegistration(scope());return registration?.pushManager.getSubscription()??null;}
export async function pushRegistered(){const subscription=await localPushSubscription();if(!subscription)return false;return (await request<{registered:boolean}>({action:'official-commissioner-push-status',endpoint:subscription.endpoint})).registered;}
const decode=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export async function enablePush(config:PushConfig){
 if(!pushSupported()||!config.enabled||!config.publicKey)throw Error('Background alerts are unavailable in this browser');
 if(await Notification.requestPermission()!=='granted')throw Error('Notification permission was not granted');
 await navigator.serviceWorker.register(new URL('commissioner-push-sw.js',scope()),{scope:scope()});
 const reg=await navigator.serviceWorker.ready;
 if(reg.scope!==scope())throw Error('Unexpected service worker scope');
 const subscription=await reg.pushManager.getSubscription()??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decode(config.publicKey)});
 await request({action:'official-commissioner-push-subscribe',subscription:subscription.toJSON()});return true;
}
export async function disablePush(){const subscription=await localPushSubscription();if(subscription){await request({action:'official-commissioner-push-unsubscribe',endpoint:subscription.endpoint});await subscription.unsubscribe();}return false;}

export async function testPush(){const subscription=await localPushSubscription();if(!subscription)throw Error('Enable background alerts first');return request<{queued:boolean;existing?:boolean}>({action:'official-commissioner-push-test',endpoint:subscription.endpoint});}
