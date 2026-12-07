/** Interface modes are not security credentials. Backend authorization remains authoritative.
 * Elevated workspaces require explicit persisted grants and the legacy compatibility envelope.
 */
export type WorkspaceMode='viewer'|'commissioner'|'technical';
export function workspaceModes(role:string|null,grants:readonly string[]):WorkspaceMode[]{
 const modes:WorkspaceMode[]=['viewer'];
 if(role==='commissioner'&&grants.includes('commissioner'))modes.push('commissioner');
 if(role==='commissioner'&&grants.includes('technical'))modes.push('technical');
 return modes;
}
export function effectiveWorkspace(role:string|null,preferred:WorkspaceMode,grants:readonly string[]):WorkspaceMode{
 const available=workspaceModes(role,grants);
 return available.includes(preferred)?preferred:'viewer';
}
export function workspaceAllows(mode:WorkspaceMode,scope:'public'|'commissioner'|'technical'){
 return scope==='public'||scope===mode;
}
export type MatchSurface='commissioner'|'discipline'|'technical';
export function officialControls(surface:MatchSurface){
 return {sporting:surface==='commissioner',discipline:surface==='discipline',technical:surface==='technical'};
}

