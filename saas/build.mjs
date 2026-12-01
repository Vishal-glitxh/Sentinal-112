import {build} from 'esbuild';
import {mkdir,writeFile} from 'node:fs/promises';
const result=await build({entryPoints:['workspace.jsx'],outdir:'dist',bundle:true,write:false,minify:true,loader:{'.m4a':'dataurl'}});
const asset=extension=>result.outputFiles.find(file=>file.path.endsWith(extension)).text;
await mkdir('dist',{recursive:true});
await writeFile('dist/index.html',`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sentinel112 · Operations workspace</title><style>${asset('.css')}</style><div id="root"></div><script>${asset('.js').replace(/<\/script/gi,'<\\/script')}</script></html>`);
