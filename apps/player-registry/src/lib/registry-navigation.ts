// Session-local reference navigation; never apply a fixture or tab from a different competition.
export type CompetitionLocation={competition:string;tab:string;filter:string;division:string;match:string|null};
export type DirectoryFilter={query:string;scope:string};
export const emptyCompetitionLocation=(competition:string):CompetitionLocation=>({competition,tab:'standings',filter:'all',division:'',match:null});
export const competitionLocation=(location:CompetitionLocation,competition:string):CompetitionLocation=>location.competition===competition?location:emptyCompetitionLocation(competition);

export const matchSummaryLocation=(competition:string,match:string):CompetitionLocation=>({...emptyCompetitionLocation(competition),tab:'results',match});
