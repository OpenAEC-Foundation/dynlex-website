// Compile semantic colors for the exact source files offered by the inspector.
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [requestPath,outputPath,compilerPath,pathsPath]=process.argv.slice(2);
if (!requestPath || !outputPath || !compilerPath || !pathsPath)
  throw new Error('Usage: source_tokens.mjs <source snapshot> <project snapshot> <compiler directory> <inspector file catalog>');
const files=JSON.parse(await readFile(requestPath,'utf8'));
const paths=JSON.parse(await readFile(pathsPath,'utf8'));
const directory=path.resolve(compilerPath);
const factory=(await import(pathToFileURL(path.join(directory,'dynlex_web.js')))).default;
const compiler=await factory({locateFile:name=>path.join(directory,name)});
const exchange=message=>JSON.parse(compiler.ccall('dynlex_web_lsp_exchange_json','string',
  ['string'],[JSON.stringify({jsonrpc:'2.0',...message})]));
const result=(messages,id)=>{
  const message=messages.find(item=>item.id===id && !item.method);
  if (!message || message.error) throw new Error('The compiler rejected source color generation: '+JSON.stringify(message));
  return message.result;
};
const highlights={};
for (const filename of paths) {
  const started=performance.now();
  compiler.ccall('dynlex_web_init');
  if (compiler.ccall('dynlex_web_set_import_sources','number',['string'],[JSON.stringify(files)])!==0)
    throw new Error('The compiler rejected the inspection project');
  const initialized=result(exchange({id:1,method:'initialize',params:{processId:null,rootUri:'file:///workspace',
    capabilities:{},initializationOptions:{dynlex:{analysisProfiles:[{target:'cpu'}]}}}}),1);
  exchange({method:'initialized',params:{}});
  const uri='file:///workspace/'+filename;
  exchange({method:'textDocument/didOpen',params:{textDocument:{uri,languageId:'dynlex',version:1,text:files[filename]}}});
  const tokens=result(exchange({id:2,method:'textDocument/semanticTokens/full',params:{textDocument:{uri}}}),2);
  const legend=initialized.capabilities.semanticTokensProvider.legend;
  if (!tokens.data.length) throw new Error('No semantic colors were generated for '+filename);
  highlights[filename]={tokens,types:legend.tokenTypes,modifiers:legend.tokenModifiers};
  console.log(`Prepared source colors for ${filename} (${Math.round(performance.now()-started)} ms)`);
}
await writeFile(outputPath,JSON.stringify({files,highlights})+'\n');
