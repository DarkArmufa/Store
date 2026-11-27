import { mkdir,cp,rm } from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});
await mkdir('dist',{recursive:true});
for(const name of ['assets','js','style.css','sw.js']) await cp('public/'+name,'dist/'+name,{recursive:true});
console.log('Static assets ready; HTML, favicon and manifest served dynamically.');
