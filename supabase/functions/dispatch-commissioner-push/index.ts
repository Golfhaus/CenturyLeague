import {createClient} from 'npm:@supabase/supabase-js@2.118.0';
import webpush from 'npm:web-push@3.6.7';
import {createPushHandler} from './handler.ts';
export default {fetch:createPushHandler(()=>{
 const encoded=Deno.env.get('SUPABASE_SECRET_KEYS'),secret=encoded?JSON.parse(encoded).default:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!secret)throw Error('Unavailable');
 return createClient(Deno.env.get('SUPABASE_URL')!,secret,{auth:{persistSession:false,autoRefreshToken:false}});
},(subscription,payload,options)=>webpush.generateRequestDetails(subscription,payload,options))};
