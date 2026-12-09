import fs from 'node:fs';
import path from 'node:path';
const encoder=new TextEncoder();
const table=Uint32Array.from({length:256},(_,n)=>{let x=n;for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xedb88320:0);return x>>>0;});
function crc(bytes){let x=0xffffffff;for(const byte of bytes)x=(x>>>8)^table[(x^byte)&255];return(x^0xffffffff)>>>0;}
const header=size=>{const bytes=Buffer.alloc(size);return bytes;};
const ext=fs.readdirSync('extension').filter(name=>fs.statSync(path.join('extension',name)).isFile());
const filenames=[...ext.map(name=>'extension/'+name),'README.md','LICENSE','PRIVACY.md'];
const local=[],central=[];let offset=0;
for(const filename of filenames){
 const name=Buffer.from(encoder.encode(filename)),bytes=fs.readFileSync(filename),sum=crc(bytes);
 const h=header(30);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);h.writeUInt16LE(33,12);h.writeUInt32LE(sum,14);h.writeUInt32LE(bytes.length,18);h.writeUInt32LE(bytes.length,22);h.writeUInt16LE(name.length,26);
 const c=header(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(33,14);c.writeUInt32LE(sum,16);c.writeUInt32LE(bytes.length,20);c.writeUInt32LE(bytes.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
 local.push(h,name,bytes);central.push(c,name);offset+=h.length+name.length+bytes.length;
}
const directory=Buffer.concat(central),end=header(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(filenames.length,8);end.writeUInt16LE(filenames.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
const manifest=JSON.parse(fs.readFileSync('extension/manifest.json','utf8'));
fs.mkdirSync('dist',{recursive:true});const out=`dist/amazon-product-monitor-v${manifest.version}.zip`;fs.writeFileSync(out,Buffer.concat([...local,directory,end]));console.log(out);
