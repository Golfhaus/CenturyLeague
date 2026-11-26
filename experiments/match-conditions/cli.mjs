/** Local/isolated rehearsal CLI, no Registry writes or match execution. */
import fs from 'node:fs/promises';
import {prepareWeather,pinConditions} from './persistence.mjs';
import {readHistoricalDay} from './conditions.mjs';
import {extractBundle} from './archive.mjs';
const [command,requestFile,directory]=process.argv.slice(2);
if(!command||!requestFile)throw new Error('Usage: node cli.mjs weather|pin|archive-day request.json output-directory');
const request=JSON.parse(await fs.readFile(requestFile,'utf8'));
if(command==='weather'){
 if(!directory)throw new Error('Output directory required');
 const historicalRows=request.historicalArchiveDirectory?await extractBundle(request.historicalArchiveDirectory,request.fixture.venue):request.historicalRows;
 const result=await prepareWeather(directory,request.fixture,{historicalRows,manualWeather:request.manualWeather});
 console.log(JSON.stringify({weatherSHA256:result.sha256,weather:result.payload.weather},null,2));
}else if(command==='pin'){
 if(!directory)throw new Error('Output directory required');
 const result=await pinConditions(directory,request);console.log(JSON.stringify({conditionSHA256:result.sha256,fixture:result.payload.fixture.id},null,2));
}else if(command==='archive-day'){
 console.log(JSON.stringify(await readHistoricalDay(request.fixture,request.day),null,2));
}else throw new Error('Unknown command');
