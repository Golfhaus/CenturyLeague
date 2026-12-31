// Frozen with 2.1.0-rc.2. Match-only tendencies, independent of tactical sliders.
type Lean = -2 | -1 | 0 | 1 | 2;
type Profile = { id: string; legacyTeam: string; name: string; lean: Lean };
const coaches: readonly Profile[] = [
  { id: 'CL-C01', legacyTeam: 'f765f392-75bf-4c73-a767-de926e3a6283', name: 'Malcolm Redd', lean: 0 },
  { id: 'CL-C02', legacyTeam: '549a4e60-e534-4e1d-a9c5-8d9266dee62c', name: 'Luis Serrano', lean: 0 },
  { id: 'CL-C03', legacyTeam: 'f48d401e-a651-4331-b899-356b6151b12e', name: 'Andre Lawson', lean: 0 },
  { id: 'CL-C04', legacyTeam: '3dced224-98e3-445b-9315-1e0bde76aafa', name: 'Russell Keene', lean: 0 },
  { id: 'CL-C05', legacyTeam: '848ac37a-b0e2-4df1-ab87-6f1571fcdffa', name: 'Graham Okafor', lean: -1 },
  { id: 'CL-C06', legacyTeam: '346d43bf-55c7-4448-b6dc-c76ecd5cab03', name: 'Nolan Whitaker', lean: -1 },
  { id: 'CL-C07', legacyTeam: '1379b09d-2b4d-488f-aa5d-d8bfd8a5610b', name: 'Renee Holloway', lean: -1 },
  { id: 'CL-C08', legacyTeam: '2a89573a-68d2-49c8-aee9-d654a602e4b8', name: 'Darius Bell', lean: -2 },
  { id: 'CL-C09', legacyTeam: 'de595326-5b13-4942-9b06-af34899f7c1c', name: 'Nadia Brooks', lean: 2 },
  { id: 'CL-C10', legacyTeam: 'c54f488c-4b46-45a1-8a65-2d8f2006a5d4', name: 'Tessa Vaughan', lean: 0 },
  { id: 'CL-C11', legacyTeam: 'aa930b5e-3e45-4b39-b827-fb32740548a1', name: 'Elena Mercado', lean: 1 },
  { id: 'CL-C12', legacyTeam: '9a9085d1-6608-4e63-a27c-b5ba37336d6b', name: 'Mara Ellison', lean: 0 },
  { id: 'CL-C13', legacyTeam: '88a84a80-9b6b-48f4-84a7-d066ddc0c53e', name: 'Owen Maddox', lean: 1 },
  { id: 'CL-C14', legacyTeam: 'c847186d-fe03-4746-9656-dc345baecdce', name: 'Simone Carter', lean: 1 },
  { id: 'CL-C15', legacyTeam: 'aa54d454-1c67-404d-b973-41e3f2041c45', name: 'Calvin Price', lean: 0 },
  { id: 'CL-C16', legacyTeam: 'e74bf48c-bf51-478c-820b-d37504e6e5c0', name: 'Julian Park', lean: 0 },
  { id: 'CL-C17', legacyTeam: 'e27bef74-7578-446d-935c-edecc014de96', name: 'Priya Desai', lean: 0 },
  { id: 'CL-C18', legacyTeam: '600a1e2e-a358-46b8-a407-e90e9f25be62', name: 'Bethany Sloane', lean: 1 },
];

// Legacy match inputs contain only name and team. Never grant a preference
// by team alone or override an unknown explicit ID with an old name match.
export function coachProfile(team: {id: string; coach: {name: string; sourceCoachId?: string}}) {
  const id = team.coach.sourceCoachId;
  const record = id === undefined
    ? coaches.find(c => c.legacyTeam === team.id && c.name === team.coach.name)
    : coaches.find(c => c.id === id);
  return { id: record?.id ?? null, lean: record?.lean ?? 0 };
}

export function allowance(own: number, opponent: number, bonuses: number, tiredStar: boolean,
                          lean: Lean, shortHanded: boolean): number {
  const gap = own - opponent;
  if (shortHanded || own < 92 || gap < 26) return 0;
  const adjusted = gap + Math.min(own - 94, 2) + 2 * lean + Number(tiredStar) - Math.min(4, bonuses);
  return adjusted >= 34 ? 3 : adjusted >= 31 ? 2 : adjusted >= 28 ? 1 : 0;
}

export const recallMargin = (lean: Lean) => 22 - lean;
export const requiredGain = (stint: number, onWay: number) =>
  0.90 + 0.45 * Math.min(1, Math.max(0, (240 - stint) / 150)) + 0.225 * onWay;
