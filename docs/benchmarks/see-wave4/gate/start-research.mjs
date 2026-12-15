import {formalEntry} from './gate.mjs';
const result=formalEntry();
console.log(JSON.stringify(result));
process.exitCode=78;
