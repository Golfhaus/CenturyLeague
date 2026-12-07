/** Interface modes are not security credentials. Backend authorization remains authoritative.
 * A legacy commissioner account retains its existing entitlement; no viewer gains access.
 */
export type WorkspaceMode='viewer'|'commissioner'|'technical';
export function workspaceModes(role:string|null):WorkspaceMode[]{
 return role==='commissioner'?['viewer','commissioner','technical']:['viewer'];
}
export function effectiveWorkspace(role:string|null,preferred:WorkspaceMode):WorkspaceMode{
 return workspaceModes(role).includes(preferred)?preferred:'viewer';
}
export function workspaceAllows(mode:WorkspaceMode,scope:'public'|'commissioner'|'technical'){
 return scope==='public'||scope===mode;
}
export type MatchSurface='commissioner'|'discipline'|'technical';
export function officialControls(surface:MatchSurface){
 return {sporting:surface==='commissioner',discipline:surface==='discipline',technical:surface==='technical'};
}
