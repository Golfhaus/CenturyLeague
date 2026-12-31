import {connect} from './catalog.mjs';
import {align} from './check.mjs';
const db=await connect('native');
try {await align(db,'native')} finally {await db.end()}
