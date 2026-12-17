"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { fileQuery, workspaceRequest, WorkspaceError, type StoredFile } from "@/lib/workspace-api";

export type BufferTab = StoredFile & {path:string; draft:string; remote?:StoredFile|null; saving?:boolean; error?:string};
export const dirty = (tab:BufferTab) => tab.draft !== tab.content || tab.remote !== undefined;
export function useBuffers(room:string,userId:string,notify:(message:string)=>void) {
  const [tabs,setTabs] = useState<BufferTab[]>([]);
  const state = useRef<BufferTab[]>([]);
  const [selected,select] = useState("");
  const reads = useRef(new Map<string,number>());
  const alive = useRef(true);
  const update = useCallback((fn:(tabs:BufferTab[])=>BufferTab[]) => {
    if (!alive.current) return;
    state.current = fn(state.current);
    setTabs(state.current);
  },[]);
  const get = useCallback((path:string)=>workspaceRequest<StoredFile>(room,"file?"+fileQuery(userId,path)),[room,userId]);
  const refresh = useCallback(async (path:string) => {
    const original = state.current.find(t=>t.path===path);
    if (!original || original.saving) return;
    const serial = (reads.current.get(path) ?? 0)+1;
    reads.current.set(path,serial);
    let remote:StoredFile|null;
    try { remote = await get(path); }
    catch (e) { if (e instanceof WorkspaceError && e.status === 404) remote = null; else throw e; }
    if (reads.current.get(path)!==serial) return;
    update(list=>list.flatMap(tab=>{
      if(tab.path!==path || tab.saving || tab.version!==original.version || remote?.version===tab.version) return [tab];
      if(dirty(tab)) return [{...tab, remote}];
      return remote ? [{path,...remote,draft:remote.content}] : [];
    }));
  },[get,update]);
  const refreshAll = useCallback(async()=>{ await Promise.all(state.current.map(t=>refresh(t.path))); },[refresh]);
  const open = useCallback(async(path:string)=>{
    if (!state.current.some(t=>t.path===path)) {
      const file=await get(path);
      update(list=>list.some(t=>t.path===path)?list:[...list,{path,...file,draft:file.content}]);
    }
    if(alive.current) select(path);
  },[get,update]);
  const edit = (path:string,draft:string)=>update(list=>list.map(t=>t.path===path?{...t,draft,error:undefined}:t));
  const save = useCallback(async(path:string)=>{
    const tab=state.current.find(t=>t.path===path);
    if(!tab || tab.saving || tab.remote!==undefined || !dirty(tab)) return;
    const change=(fn:(t:BufferTab)=>BufferTab)=>update(list=>list.map(t=>t.path===path?fn(t):t));
    change(t=>({...t,saving:true,error:undefined}));
    try {
      const {version}=await workspaceRequest<{version:string}>(room,"file","PUT",{userId,path,content:tab.draft,version:tab.version});
      change(t=>({...t,version,content:tab.draft,saving:false}));
      await refresh(path);
    } catch(e) {
      const message = e instanceof Error ? e.message : "Save failed.";
      change(t=>({...t,saving:false,error:message}));
      if(e instanceof WorkspaceError && [409,404].includes(e.status)) await refresh(path);
      else notify(message);
    }
  },[room,userId,refresh,update,notify]);
  useEffect(()=>{
    alive.current=true;
    const before=(e:BeforeUnloadEvent)=>{if(state.current.some(t=>dirty(t)||t.saving)){e.preventDefault();e.returnValue="";}};
    window.addEventListener("beforeunload",before);
    return ()=>{alive.current=false;window.removeEventListener("beforeunload",before);};
  },[]);
  useEffect(()=>{
    const timer=setTimeout(()=>{for(const t of state.current) if(!t.error) void save(t.path).catch(e=>notify(String(e)));},900);
    return ()=>clearTimeout(timer);
  },[tabs,save,notify]);
  function close(path:string) {
    const tab=state.current.find(t=>t.path===path);
    if(tab?.saving || (tab && dirty(tab) && !confirm("Discard unsaved changes to "+path+"?"))) return;
    update(list=>list.filter(t=>t.path!==path));
  }
  function resolve(path:string,merge:boolean) {
    update(list=>list.flatMap(t=>{
      if(t.path!==path || t.remote===undefined) return [t];
      if(!t.remote) return [];
      return [{path,...t.remote,draft:merge?t.draft:t.remote.content}];
    }));
  }
  return {tabs,active:tabs.find(t=>t.path===selected) ?? tabs.at(-1),open,select,edit,save,close,resolve,refreshAll,
    canLeave:()=>!state.current.some(t=>t.saving) && (!state.current.some(dirty)||confirm("Discard unsaved changes in this workspace?"))};
}
