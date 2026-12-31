import fs from 'node:fs/promises'
import { desktopPathsOf, foldersBeside } from '/Users/viet.ngo/Workspace/Personal/Projects/afar/plugin/src/accounts/desktop/folders'
const kind=(s:any)=>s.isFile()?'file':s.isDirectory()?'dir':'other'
const $:any={fs:{exists:async(p:string)=>fs.stat(p).then(()=>true,()=>false),
 list:async(p:string)=>Promise.all((await fs.readdir(p)).map(async n=>{const s=await fs.lstat(p+'/'+n);return{name:n,kind:kind(s),isLink:s.isSymbolicLink()}}))}}
const real=process.env.CLAUDE_CODE_EXECPATH!
console.log('đường dẫn thật  =>', desktopPathsOf(real,false))
const usual=desktopPathsOf(real.replace('claude-code-fixed/a','claude-code/2.1.358'),false)!
console.log('đường dẫn thường =>', usual); console.log('hồ sơ cất cạnh  =>', await foldersBeside($,usual))
