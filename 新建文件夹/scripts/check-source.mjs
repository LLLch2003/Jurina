import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=process.cwd();
const walk=folder=>fs.readdirSync(folder,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(path.join(folder,entry.name)):[path.join(folder,entry.name)]);
const files=walk(path.join(root,'extension'));
const manifest=JSON.parse(fs.readFileSync('extension/manifest.json','utf8'));
for(const file of files.filter(file=>/\.(?:js|mjs)$/.test(file))){const check=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(check.status!==0)throw new Error(check.stderr);}
for(const key of ['options_page'])if(!fs.existsSync(path.join('extension',manifest[key])))throw new Error('Missing '+key);
if(!fs.existsSync(path.join('extension',manifest.background.service_worker)))throw new Error('Missing service worker');
const source=files.filter(file=>!file.endsWith('.png')).map(file=>fs.readFileSync(file,'utf8')).join('\n');
if(/C:[\\/]|Lenovo|B0HJQ4JT9H|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/.test(source))throw new Error('Private path, original product or credential detected');
const {DEFAULT_URL}=await import('../extension/core.mjs');
if(DEFAULT_URL!=='')throw new Error('Public build must start with an empty URL');
console.log(`Source and privacy checks passed for ${files.length} extension files (${manifest.version})`);
