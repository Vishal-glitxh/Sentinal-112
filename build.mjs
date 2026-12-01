import {build} from 'esbuild';
import {mkdir,writeFile} from 'node:fs/promises';
const result = await build({entryPoints:['app.jsx'],outdir:'dist',bundle:true,minify:true,write:false,loader:{'.m4a':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}});
const javascript = result.outputFiles.find(file => file.path.endsWith('.js')).text.replace(/<\/script/gi,'<\\/script');
const css = result.outputFiles.find(file => file.path.endsWith('.css')).text;
await mkdir('dist',{recursive:true});
await writeFile('dist/index.html',`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Sentinel112 emergency call assessment simulation by Team ImpactX"><title>Sentinel112 | Team ImpactX</title><style>${css}</style></head><body><div id="root"></div><script>${javascript}</script></body></html>`);
