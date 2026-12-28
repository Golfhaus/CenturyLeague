import {createContext,useCallback,useContext,useLayoutEffect,useRef,useState} from 'react';

// Store only an opaque key in browser history. Navigation and optional display
// preferences belong to this signed-in page, never to a URL or a new session.
type Preferences=Map<string,unknown>;
export const PagePreferences=createContext<Preferences|null>(null);

// Use for reversible display choices only, never for commands, drafts or API responses.
export function usePageState<T>(key:string,initial:T){
  const preferences=useContext(PagePreferences);
  const [value,setValue]=useState<T>(()=>preferences?.has(key)?preferences.get(key) as T:initial);
  useLayoutEffect(()=>{preferences?.set(key,value);},[preferences,key,value]);
  return [value,setValue] as const;
}

type Entry<T>={id:string;route:T;preferences:Preferences;y:number;parent?:string};
function createEntry<T>(route:T,parent?:string):Entry<T>{
  return {id:crypto.randomUUID(),route,preferences:new Map(),y:0,parent};
}

// A lazy screen or directory can still be shorter than the saved position.
// Retry as content arrives, but stop immediately on user input.
function restorePosition(y:number){
  const restore=()=>window.scrollTo(0,y);
  restore();
  if(y<=0)return;
  const observer=new ResizeObserver(restore);
  observer.observe(document.body);
  const events=['wheel','touchstart','pointerdown','keydown'];
  const stop=()=>{
    observer.disconnect();
    clearTimeout(timer);
    events.forEach(name=>window.removeEventListener(name,stop,true));
  };
  const timer=window.setTimeout(stop,5000);
  events.forEach(name=>window.addEventListener(name,stop,true));
  return stop;
}

export function useRegistryHistory<T extends object>(account:string|undefined,initial:T){
  const [entry,setEntry]=useState(()=>createEntry(initial));
  const current=useRef(entry);
  const entries=useRef(new Map<string,Entry<T>>());
  const owner=useRef<string|undefined>(undefined);

  useLayoutEffect(()=>{
    const cache=entries.current;
    if(owner.current!==account){
      owner.current=account;
      cache.clear();
      current.current=createEntry(initial);
      setEntry(current.current);
    }
    if(!account)return;
    const previousScrollMode=history.scrollRestoration;
    history.scrollRestoration='manual';
    cache.set(current.current.id,current.current);
    history.replaceState({...history.state,registryEntry:current.current.id},'');
    function traverse(event:PopStateEvent){
      // With manual restoration the outgoing DOM is still in place. Read it
      // synchronously, even if the last scroll event has yet to be delivered.
      current.current.y=window.scrollY;
      const saved=cache.get(event.state?.registryEntry);
      // An entry from a different sign-in or reload is not trusted.
      const next=saved??createEntry(initial);
      if(!saved){
        cache.set(next.id,next);
        history.replaceState({...event.state,registryEntry:next.id},'');
      }
      current.current=next;
      setEntry(next);
    }
    window.addEventListener('popstate',traverse);
    return ()=>{
      window.removeEventListener('popstate',traverse);
      history.scrollRestoration=previousScrollMode;
    };
  },[account,initial]);

  useLayoutEffect(()=>restorePosition(entry.y),[entry.id]);

  const update=useCallback((patch:Partial<T>,push=false)=>{
    const last=current.current;
    if(Object.entries(patch).every(([k,v])=>last.route[k as keyof T]===v))return;
    const route={...last.route,...patch};
    let next={...last,route};
    const cache=entries.current;
    if(push){
      last.y=window.scrollY;
      next=createEntry(route,last.id);
      history.pushState({registryEntry:next.id},'');
      // Discard the abandoned forward branch after a new choice.
      const siblings=[...cache.keys()];
      const index=siblings.indexOf(last.id);
      if(index>=0)for(const key of siblings.slice(index+1))cache.delete(key);
      if(cache.size>=200)cache.delete(cache.keys().next().value!);
    }
    current.current=next;
    cache.set(next.id,next);
    setEntry(next);
  },[]);
  const back=useCallback((fallback:Partial<T>)=>{
    const {id,parent}=current.current;
    if(parent&&entries.current.has(parent)&&history.state?.registryEntry===id)history.back();
    else update(fallback);
  },[update]);
  return {entry,update,back};
}
