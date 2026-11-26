/** Pure venue identity and fixture pin helpers; no live Registry access. */
import {digest} from './conditions.mjs';
const ensure=(x,m)=>{if(!x)throw new Error(m);};
export function validateVenueCatalog(catalog,foundingNames){
 ensure(catalog?.schema==='century-venue-catalog-v1'&&Array.isArray(catalog.venues)&&catalog.venues.length===18,'Invalid founding venue catalog');
 const names=new Set(),ids=new Set();
 for(const v of catalog.venues){
  ensure(typeof v.id==='string'&&/^[a-z0-9-]+$/.test(v.id)&&Number.isSafeInteger(v.version)&&v.version>=1&&!ids.has(v.id)&&typeof v.club==='string'&&!names.has(v.club)&&v.category==='men','Duplicate or invalid founding club/venue identity');
  ensure(v.name&&v.city&&v.district&&v.referenceArea&&v.referenceAddress&&Array.isArray(v.sources)&&v.sources.length>0,'Missing venue provenance');
  ensure(Number.isFinite(v.latitude)&&Math.abs(v.latitude)<=90&&Number.isFinite(v.longitude)&&Math.abs(v.longitude)<=180&&Number.isFinite(v.pitchBearingDegrees)&&v.pitchBearingDegrees>=0&&v.pitchBearingDegrees<180,'Invalid venue geometry');
  ensure(v.timeZone==='America/New_York'&&v.pitchLengthM===150&&v.pitchWidthM===95,'Founding venue timezone or standard pitch dimensions changed');
  names.add(v.club);ids.add(v.id);
 }
 if(foundingNames)ensure(foundingNames.length===18&&foundingNames.every(n=>names.has(n)),'Catalog does not cover canonical 18 clubs');
 return {venues:catalog.venues.length,sha256:digest(catalog)};
}
export function venueSnapshot(v){
 ensure(v&&v.id&&Number.isInteger(v.version)&&v.version>0&&v.name&&Number.isFinite(v.latitude)&&Number.isFinite(v.longitude)&&Number.isFinite(v.pitchBearingDegrees)&&v.timeZone,'Incomplete versioned venue');
 return {id:v.id,version:v.version,name:v.name,latitude:v.latitude,longitude:v.longitude,pitchBearingDegrees:v.pitchBearingDegrees,timeZone:v.timeZone};
}
export function foundingHomeVenue(catalog,club){const matches=catalog.venues.filter(v=>v.club===club.name&&club.category==='men');ensure(matches.length===1,'Unknown or non-founding club; explicit venue assignment required');return venueSnapshot(matches[0]);}
export function applyHomeVenue(fixture,host,catalog){ensure(host&&fixture.homeTeamId===host.id&&fixture.teamIds.includes(host.id),'Fixture host mismatch');ensure(!fixture.venue,'Fixture already has a venue pin');return {...fixture,venue:foundingHomeVenue(catalog,host)};}
